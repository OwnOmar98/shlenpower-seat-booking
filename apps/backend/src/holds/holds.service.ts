import { Inject, Injectable } from '@nestjs/common';
import { DatabaseError, Pool, PoolClient } from 'pg';
import { invalid } from '../common/api-error';
import { UUID } from '../common/uuid';
import { withTransaction } from '../db/transaction';
import { eventNotFound } from '../events/events.errors';
import {
  IdempotentRequest,
  checkKey,
  withIdempotentTransaction,
} from '../idempotency/idempotency.service';
import {
  activeHoldExists,
  holdExpired,
  holdNotActive,
  holdNotFound,
  seatUnavailable,
} from './holds.errors';

const SEAT_ID = /^[A-E]-(10|[1-9])-(10|[1-9])$/;
const MAX_SEATS = 6;

@Injectable()
export class HoldsService {
  constructor(@Inject(Pool) private readonly pool: Pool) {}

  // Validation order: PLAN.md §4.1 step 4.
  async create(eventId: string, rawSeatIds: unknown, userId: string, req?: IdempotentRequest) {
    if (!UUID.test(eventId)) throw eventNotFound();
    const seatIds = parseSeatIds(rawSeatIds);
    await this.checkSeatsExist(eventId, seatIds);
    checkKey(req);
    // Every 400/404 is decided above, outside the transaction: none is stored under a key (A40).
    return this.transaction((client) => createHold(client, eventId, userId, seatIds), req);
  }

  async confirm(holdId: string, userId: string, req?: IdempotentRequest) {
    if (!UUID.test(holdId)) throw holdNotFound();
    checkKey(req);
    return this.transaction((client) => confirmHold(client, holdId, userId), req);
  }

  // PLAN.md §4.4.
  async cancel(holdId: string, userId: string) {
    if (!UUID.test(holdId)) throw holdNotFound();
    await withTransaction(this.pool, async (client) => {
      await lockOwnHold(client, holdId, userId);
      const { rowCount } = await client.query(
        `UPDATE holds SET status = 'cancelled'
          WHERE id = $1 AND status = 'active' AND expires_at > clock_timestamp()`,
        [holdId],
      );
      if (rowCount === 0) throw holdNotActive(); // A19: past expiry counts as not active
    });
  }

  // With an Idempotency-Key, the transaction also claims the key and stores the response (§4.6).
  private transaction<T>(fn: (client: PoolClient) => Promise<T>, req?: IdempotentRequest) {
    return req ? withIdempotentTransaction(this.pool, fn, req) : withTransaction(this.pool, fn);
  }

  private async checkSeatsExist(eventId: string, seatIds: string[]) {
    const { rows } = await this.pool.query<{ known: string[] }>(
      `SELECT ARRAY(SELECT seat_id FROM seats WHERE event_id = e.id AND seat_id = ANY($2)) AS known
         FROM events e WHERE e.id = $1`,
      [eventId, seatIds],
    );
    if (rows.length === 0) throw eventNotFound();
    const unknown = seatIds.filter((id) => !rows[0].known.includes(id));
    if (unknown.length > 0) {
      throw invalid(`Not seats of this event: ${unknown.join(', ')}`);
    }
  }
}

// PLAN.md §4.2, lock order §3: own hold row, then the sorted seat rows, then the hold INSERT.
async function createHold(client: PoolClient, eventId: string, userId: string, seatIds: string[]) {
  // 1. Lazy expiry of the caller's own dead hold; locks that row before any seat.
  await client.query(
    `UPDATE holds SET status = 'expired'
      WHERE event_id = $1 AND user_id = $2 AND status = 'active' AND expires_at <= clock_timestamp()`,
    [eventId, userId],
  );
  // 2.
  const active = await client.query(
    `SELECT 1 FROM holds WHERE event_id = $1 AND user_id = $2 AND status = 'active'`,
    [eventId, userId],
  );
  if (active.rowCount) throw activeHoldExists();
  // 3. A seat bound to any hold, even a dead unreleased one, is not free (A3).
  const { rows } = await client.query<{ seat_id: string; taken: boolean }>(
    `SELECT seat_id, (current_hold_id IS NOT NULL OR current_booking_id IS NOT NULL) AS taken
       FROM seats WHERE event_id = $1 AND seat_id = ANY($2)
      ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`,
    [eventId, seatIds],
  );
  const taken = new Set(rows.filter((r) => r.taken).map((r) => r.seat_id));
  if (taken.size > 0) {
    const unavailable = seatIds.filter((id) => taken.has(id));
    throw seatUnavailable(unavailable);
  }
  // 4. Both timestamps from one clock_timestamp() (R4, and the CHECK on holds).
  const hold = await client
    .query<{ id: string; expires_at: Date }>(
      `INSERT INTO holds (event_id, user_id, created_at, expires_at)
       SELECT $1, $2, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
       RETURNING id, expires_at`,
      [eventId, userId],
    )
    .then(
      (res) => res.rows[0],
      (err) => {
        // Another request of this user got past step 2 at the same time and inserted first.
        if (err instanceof DatabaseError && err.constraint === 'holds_one_active_per_user') {
          throw activeHoldExists();
        }
        throw err;
      },
    );
  // 5.
  await client.query(
    `INSERT INTO hold_seats (hold_id, event_id, seat_id) SELECT $1, $2, unnest($3::text[])`,
    [hold.id, eventId, seatIds],
  );
  // 6.
  const updated = await client.query(
    `UPDATE seats SET current_hold_id = $3, updated_at = clock_timestamp()
      WHERE event_id = $1 AND seat_id = ANY($2)`,
    [eventId, seatIds, hold.id],
  );
  if (updated.rowCount !== seatIds.length) {
    throw new Error(
      `hold ${hold.id}: updated ${updated.rowCount} seats, expected ${seatIds.length}`,
    );
  }
  return { holdId: hold.id, seatIds, status: 'active', expiresAt: hold.expires_at };
}

// 1. Lock the hold row first (§3); someone else's hold is reported as missing (A12).
async function lockOwnHold(client: PoolClient, holdId: string, userId: string) {
  const { rows } = await client.query<{ event_id: string; user_id: string; status: string }>(
    'SELECT event_id, user_id, status FROM holds WHERE id = $1 FOR NO KEY UPDATE',
    [holdId],
  );
  if (rows.length === 0 || rows[0].user_id !== userId) throw holdNotFound();
  return rows[0];
}

// PLAN.md §4.3, lock order §3: the hold row, then its seats sorted, then the seat write.
async function confirmHold(client: PoolClient, holdId: string, userId: string) {
  const hold = await lockOwnHold(client, holdId, userId);
  if (hold.status === 'expired') throw holdExpired();
  if (hold.status !== 'active') throw holdNotActive();
  // 2. The expiry decision, in its own statement after the lock wait (R5).
  const confirmed = await client.query(
    `UPDATE holds SET status = 'confirmed'
      WHERE id = $1 AND status = 'active' AND expires_at > clock_timestamp()`,
    [holdId],
  );
  if (confirmed.rowCount === 0) throw holdExpired();
  // 3.
  const {
    rows: [booking],
  } = await client.query<{ id: string }>(
    'INSERT INTO bookings (event_id, hold_id, user_id) VALUES ($1, $2, $3) RETURNING id',
    [hold.event_id, holdId, userId],
  );
  // 4. Lock the hold's seats in the one sorted SELECT (§3) before writing them: without it this
  // UPDATE and a create-hold on the same seats can deadlock.
  const { rows: seats } = await client.query<{ seat_id: string; current_hold_id: string | null }>(
    `SELECT s.seat_id, s.current_hold_id FROM seats s
       JOIN hold_seats hs ON hs.event_id = s.event_id AND hs.seat_id = s.seat_id
      WHERE hs.hold_id = $1
      ORDER BY s.section, s.row_number, s.seat_number FOR NO KEY UPDATE OF s`,
    [holdId],
  );
  const updated = await client.query(
    `UPDATE seats SET current_booking_id = $3, current_hold_id = NULL, updated_at = clock_timestamp()
      WHERE event_id = $1 AND current_hold_id = $2`,
    [hold.event_id, holdId, booking.id],
  );
  // Every seat of an active hold points at it (PLAN.md §2 note 7); anything else is a bug: 500.
  if (updated.rowCount !== seats.length || seats.some((s) => s.current_hold_id !== holdId)) {
    throw new Error(
      `hold ${holdId}: updated ${updated.rowCount} seats, hold_seats has ${seats.length}`,
    );
  }
  return { bookingId: booking.id, seatIds: seats.map((s) => s.seat_id) };
}

function parseSeatIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw invalid('seatIds must be a non-empty array of seat ids');
  }
  if (value.length > MAX_SEATS) throw invalid(`At most ${MAX_SEATS} seats per hold`);
  const bad = value.filter((id) => typeof id !== 'string' || !SEAT_ID.test(id));
  if (bad.length > 0) throw invalid(`Invalid seat ids: ${bad.map(String).join(', ')}`);
  if (new Set(value).size !== value.length) throw invalid('seatIds contains duplicates');
  return value;
}
