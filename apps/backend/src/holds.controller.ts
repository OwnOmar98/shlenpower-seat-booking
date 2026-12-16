import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { DatabaseError, Pool, PoolClient } from 'pg';
import { withTransaction } from './db/transaction';
import { UUID, eventNotFound } from './events.controller';
import { ApiError } from './http/api-error';
import { UserId } from './http/user-id.guard';

const SEAT_ID = /^[A-E]-(10|[1-9])-(10|[1-9])$/;
const MAX_SEATS = 6;

@Controller()
export class HoldsController {
  constructor(@Inject(Pool) private readonly pool: Pool) {}

  // Pipeline: PLAN.md §4.1. The X-User-Id guard has already run.
  @Post('events/:eventId/holds')
  @HttpCode(201)
  async create(
    @Param('eventId') eventId: string,
    @Body() body: { seatIds?: unknown },
    @UserId() userId: string,
  ) {
    // Step 5: idempotency lookup (§4.6), then the rate limiter (§4.7), go here.
    if (!UUID.test(eventId)) throw eventNotFound();
    const seatIds = parseSeatIds(body?.seatIds);
    await this.checkSeatsExist(eventId, seatIds);
    // Every 400/404 is decided above, outside the transaction: none is stored under a key.
    return withTransaction(this.pool, (client) => {
      // Step 5: [key] claim the idempotency row and SAVEPOINT biz here (§4.6).
      return createHold(client, eventId, userId, seatIds);
    });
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
    throw new ApiError(409, 'SEAT_UNAVAILABLE', notFreeMessage(unavailable), { unavailable });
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

function notFreeMessage(ids: string[]) {
  if (ids.length === 1) return `Seat ${ids[0]} is not free`;
  return `Seats ${ids.slice(0, -1).join(', ')} and ${ids.at(-1)} are not free`;
}

function invalid(message: string) {
  return new ApiError(400, 'INVALID_REQUEST', message);
}

function activeHoldExists() {
  return new ApiError(409, 'ACTIVE_HOLD_EXISTS', 'You already have an active hold for this event');
}
