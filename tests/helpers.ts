import { randomUUID } from 'node:crypto';
import pg from 'pg';

export const API_URL = process.env.API_URL ?? 'http://nginx';

// Appended to every user id so reruns never collide (rate limit window, idempotency keys).
export const RUN = randomUUID().slice(0, 8);

export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 20 });

// Each test file gets its own event with the 500 seats (A-E, rows 1-10, seats 1-10).
export async function createEvent(name = 'Test event'): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO events (id, name, starts_at, timezone)
     VALUES ($1, $2, TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman', 'Asia/Amman')`,
    [id, name],
  );
  await db.query(
    `INSERT INTO seats (event_id, section, row_number, seat_number)
     SELECT $1, s, r, n
     FROM unnest(ARRAY['A','B','C','D','E']) s, generate_series(1, 10) r, generate_series(1, 10) n`,
    [id],
  );
  return id;
}

export function api(path: string, init: RequestInit & { userId?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.userId !== undefined) headers.set('X-User-Id', init.userId);
  return fetch(`${API_URL}${path}`, { ...init, headers });
}

// Inserts a hold the same way the API does: both timestamps from one clock_timestamp().
export async function insertHold(
  eventId: string,
  userId: string,
  ageMinutes = 0,
  status = 'active',
) {
  const { rows } = await db.query(
    `INSERT INTO holds (event_id, user_id, status, created_at, expires_at)
     SELECT $1, $2, $3, t, t + interval '10 minutes'
       FROM (SELECT clock_timestamp() - make_interval(mins => $4) AS t) c
     RETURNING id`,
    [eventId, userId, status, ageMinutes],
  );
  return rows[0].id as string;
}

// Binds a seat to a hold the way the API does: a hold_seats row, and the seat pointing at the
// hold, or at bookingId when given (a confirmed hold's booking).
export async function bindSeat(
  eventId: string,
  seatId: string,
  holdId: string,
  bookingId?: string,
) {
  await db.query(`INSERT INTO hold_seats (hold_id, event_id, seat_id) VALUES ($1, $2, $3)`, [
    holdId,
    eventId,
    seatId,
  ]);
  await db.query(
    `UPDATE seats
        SET current_hold_id = CASE WHEN $4::uuid IS NULL THEN $3::uuid END,
            current_booking_id = $4::uuid, updated_at = clock_timestamp()
      WHERE event_id = $1 AND seat_id = $2`,
    [eventId, seatId, holdId, bookingId ?? null],
  );
}

// A seat booked by userId: a confirmed hold, its booking, and the seat pointing at the booking.
export async function bookSeat(eventId: string, userId: string, seatId: string) {
  const holdId = await insertHold(eventId, userId, 0, 'confirmed');
  const { rows } = await db.query(
    `INSERT INTO bookings (event_id, hold_id, user_id) VALUES ($1, $2, $3) RETURNING id`,
    [eventId, holdId, userId],
  );
  await bindSeat(eventId, seatId, holdId, rows[0].id);
}

// Keeps the row locks on dead holds for a whole test file: the sweeper claims with SKIP LOCKED,
// so it can't release them while the tests run. open() in beforeAll, close() in afterAll.
export function deadHoldLocker() {
  const lock = new pg.Client({ connectionString: process.env.DATABASE_URL });
  let open = false;
  let error: Error | undefined;
  // A dropped connection (e.g. past Postgres's 30 s idle-in-transaction timeout) emits 'error';
  // unhandled, it would crash the file. Record it and fail in close() with the cause.
  lock.on('error', (err) => (error = err));
  return {
    async open() {
      await lock.connect();
      await lock.query('BEGIN');
      open = true;
    },
    // A hold the worker would release, locked before it can, with seatId bound to it. A worker
    // can still claim it between the INSERT's commit and our lock; then it is already released
    // and we try a new one.
    async deadHold(
      eventId: string,
      userId: string,
      seatId: string,
      ageMinutes: number,
      status: string,
    ) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const id = await insertHold(eventId, userId, ageMinutes, status);
        const { rows } = await lock.query(
          'SELECT released_at FROM holds WHERE id = $1 FOR NO KEY UPDATE',
          [id],
        );
        if (rows[0].released_at === null) return bindSeat(eventId, seatId, id);
      }
      throw new Error(`a worker released every hold for ${seatId} before the test could lock it`);
    },
    async close() {
      if (open && !error) await lock.query('ROLLBACK');
      await lock.end();
      if (error)
        throw new Error(`lock connection dropped, dead holds were unprotected: ${error.message}`);
    },
  };
}

// Moves a hold's expiry to now + offsetMs (negative: already past). Both timestamps in one
// UPDATE, or the 10-minute CHECK rejects it (PLAN.md §2 note 2). Returns the new expires_at.
export async function setExpiry(holdId: string, offsetMs: number) {
  const { rows } = await db.query<{ expires_at: Date }>(
    `UPDATE holds SET created_at = t - interval '10 minutes', expires_at = t
       FROM (SELECT clock_timestamp() + make_interval(secs => $2::float8 / 1000) AS t) c
      WHERE id = $1
      RETURNING expires_at`,
    [holdId, offsetMs],
  );
  return rows[0].expires_at;
}

// Polls check() every 25 ms until it returns a value other than undefined, or timeoutMs passes.
export async function waitFor<T>(check: () => Promise<T | undefined>, timeoutMs: number) {
  const start = Date.now();
  for (;;) {
    const value = await check();
    if (value !== undefined) return { value, ms: Date.now() - start };
    if (Date.now() - start > timeoutMs) throw new Error(`condition not met within ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
