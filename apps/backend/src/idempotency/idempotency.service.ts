import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { ApiError, errorBody } from '../common/api-error';
import { Replay } from '../common/replay';
import { withTransaction } from '../db/transaction';
import { idempotencyKeyReused, invalidIdempotencyKey } from './idempotency.errors';

const MAX_KEY_LENGTH = 255;

// One request sent with an Idempotency-Key. successStatus is the status its success response
// gets (201 for a hold, 200 for a confirm), which is stored with the body.
export interface IdempotentRequest {
  userId: string;
  key: string;
  hash: string;
  successStatus: number;
}

// undefined when the request has no Idempotency-Key header. PLAN.md §4.6: the fingerprint is
// sha256 of the method, the path with its ids, and the canonical JSON body (a missing body is {}).
export function idempotentRequest(
  userId: string,
  key: string | undefined,
  methodAndPath: string,
  body: unknown,
  successStatus: number,
): IdempotentRequest | undefined {
  if (key === undefined) return undefined;
  const hash = createHash('sha256')
    .update(`${methodAndPath}\n${canonicalJson(body ?? {})}`)
    .digest('hex');
  return { userId, key, hash, successStatus };
}

// Object keys sorted at every level; arrays keep their order, so seat order matters.
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

// PLAN.md §4.1 step 4, the last validation step. An invalid key is never stored, so the lookup
// simply doesn't find it.
export function checkKey(req: IdempotentRequest | undefined) {
  if (req && (req.key.length < 1 || req.key.length > MAX_KEY_LENGTH)) {
    throw invalidIdempotencyKey();
  }
}

// PLAN.md §4.6 lookup, read-only, outside any transaction. Throws the stored response as a Replay
// (same fingerprint) or 422 (different fingerprint); returns when the key is unused. Keys older
// than 24 h count as unused.
export async function replayIfSeen(pool: Pool, req: IdempotentRequest) {
  const { rows } = await pool.query<{
    request_hash: string;
    response_status: number | null;
    body: string | null;
  }>(
    `SELECT request_hash, response_status, response_body AS body FROM idempotency_keys
      WHERE user_id = $1 AND key = $2 AND created_at > clock_timestamp() - interval '24 hours'`,
    [req.userId, req.key],
  );
  if (rows.length === 0) return;
  const [row] = rows;
  if (row.request_hash !== req.hash) throw idempotencyKeyReused();
  // A committed row always has its response: it is stored in the transaction that claimed it.
  if (row.response_status === null || row.body === null) {
    throw new Error(`idempotency key of user ${req.userId}: committed without a response`);
  }
  throw new Replay(row.response_status, row.body);
}

// PLAN.md §4.6 claim, the first statement of the business transaction. false: a concurrent request
// with the same key committed first (this INSERT waited on its row).
async function claimKey(client: PoolClient, req: IdempotentRequest) {
  const { rowCount } = await client.query(
    `INSERT INTO idempotency_keys (user_id, key, request_hash, created_at)
     VALUES ($1, $2, $3, clock_timestamp())
     ON CONFLICT (user_id, key) DO UPDATE
       SET request_hash = EXCLUDED.request_hash, response_status = NULL, response_body = NULL,
           created_at = EXCLUDED.created_at
       WHERE idempotency_keys.created_at <= clock_timestamp() - interval '24 hours'
     RETURNING 1`,
    [req.userId, req.key, req.hash],
  );
  return rowCount === 1;
}

// Stores the response as its serialized JSON text, so the replay is byte-identical (migration 002).
async function storeResponse(
  client: PoolClient,
  req: IdempotentRequest,
  status: number,
  body: unknown,
) {
  const { rowCount } = await client.query(
    `UPDATE idempotency_keys SET response_status = $3, response_body = $4
      WHERE user_id = $1 AND key = $2`,
    [req.userId, req.key, status, JSON.stringify(body)],
  );
  if (rowCount !== 1) throw new Error(`idempotency key of user ${req.userId}: claim row missing`);
}

type Outcome<T> = { result: T } | { error: ApiError } | 'lost-claim';

// withTransaction for a request with an Idempotency-Key (PLAN.md §4.6): the key is claimed first,
// fn runs under SAVEPOINT biz, and its result or its domain error (an ApiError, 4xx) is stored and
// committed with it. Any other error rolls everything back, so nothing is stored and a retry runs
// again.
export async function withIdempotentTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
  req: IdempotentRequest,
): Promise<T> {
  const outcome = await withTransaction(pool, (client) => claimAndRun(client, fn, req));
  if (outcome === 'lost-claim') {
    // A concurrent request with the same key committed first: answer with its stored response
    // (a Replay) or 422.
    await replayIfSeen(pool, req);
    throw new Error(`idempotency key of user ${req.userId}: claim lost, but no row found`);
  }
  if ('error' in outcome) throw outcome.error;
  return outcome.result;
}

// A lost claim wrote nothing, so its transaction simply commits.
async function claimAndRun<T>(
  client: PoolClient,
  fn: (client: PoolClient) => Promise<T>,
  req: IdempotentRequest,
): Promise<Outcome<T>> {
  if (!(await claimKey(client, req))) return 'lost-claim';
  await client.query('SAVEPOINT biz');
  try {
    const result = await fn(client);
    await storeResponse(client, req, req.successStatus, result);
    return { result };
  } catch (err) {
    if (!(err instanceof ApiError) || err.getStatus() >= 500) throw err;
    await client.query('ROLLBACK TO SAVEPOINT biz');
    await storeResponse(
      client,
      req,
      err.getStatus(),
      errorBody(err.code, err.message, err.details),
    );
    return { error: err };
  }
}

@Injectable()
export class IdempotencyService {
  constructor(@Inject(Pool) private readonly pool: Pool) {}

  replayIfSeen(req: IdempotentRequest) {
    return replayIfSeen(this.pool, req);
  }

  // PLAN.md §4.5 other worker duty. The lookup already ignores these rows; this only reclaims space.
  async deleteExpired() {
    const { rowCount } = await this.pool.query(
      `DELETE FROM idempotency_keys WHERE created_at < clock_timestamp() - interval '24 hours'`,
    );
    return rowCount ?? 0;
  }
}
