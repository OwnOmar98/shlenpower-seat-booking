import { Inject, Injectable } from '@nestjs/common';
import { DatabaseError, Pool, PoolClient } from 'pg';
import { withTransaction } from '../db/transaction';

// Test-only fault points (T3, the R5 and cancel-race tests, the worker's fault mode). The
// sweeper never passes any.
export interface ReleaseHooks {
  // Runs once per release, after the first offer's writes and before COMMIT. It may throw (the
  // whole release rolls back), never return (SIGKILL), or pause (an async hook is awaited).
  afterFirstOffer?: () => void | Promise<void>;
}

interface Seat {
  seat_id: string;
  section: string;
  row_number: number;
  seat_number: number;
}

// PLAN.md §4.5: release a dead hold's seats and offer them to the waitlist, in one transaction.
@Injectable()
export class ReleaseService {
  constructor(@Inject(Pool) private readonly pool: Pool) {}

  // Used by T2, T3 and the worker's fault mode: claims the hold by id with a blocking lock, not
  // SKIP LOCKED. Returns true if this call released it.
  releaseHold(holdId: string, hooks: ReleaseHooks = {}) {
    return withTransaction(this.pool, async (client) => {
      const { rowCount } = await client.query(
        'SELECT 1 FROM holds WHERE id = $1 FOR NO KEY UPDATE',
        [holdId],
      );
      return rowCount === 1 && this.releaseSteps(client, holdId, hooks);
    });
  }

  // Sweeper claim: the next due hold another worker hasn't locked. Cancelled holds first, so
  // they don't queue behind overdue expiries.
  async claimNext(client: PoolClient, skip: string[]): Promise<string | undefined> {
    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM holds
        WHERE ((status = 'active' AND expires_at <= clock_timestamp())
            OR (status IN ('expired', 'cancelled') AND released_at IS NULL))
          AND id <> ALL($1::uuid[])
        ORDER BY (status <> 'cancelled'), expires_at
        LIMIT 1
          FOR NO KEY UPDATE SKIP LOCKED`,
      [skip],
    );
    return rows[0]?.id;
  }

  // §4.5 releaseSteps, run with the hold row already locked. Returns false (a no-op) if the hold
  // isn't due, is confirmed, or was already released: released_at makes a second run harmless.
  // Lock order §3: hold row, section advisory locks, seats (one sorted SELECT), entries, then
  // the offer hold INSERTs.
  async releaseSteps(client: PoolClient, holdId: string, hooks: ReleaseHooks = {}) {
    // 1. The expiry decision, made after the lock is held (R5).
    await client.query(
      `UPDATE holds SET status = 'expired'
        WHERE id = $1 AND status = 'active' AND expires_at <= clock_timestamp()`,
      [holdId],
    );
    const {
      rows: [hold],
    } = await client.query<{ event_id: string; status: string; released_at: Date | null }>(
      'SELECT event_id, status, released_at FROM holds WHERE id = $1',
      [holdId],
    );
    if (!['expired', 'cancelled'].includes(hold.status) || hold.released_at) return false;
    const eventId = hold.event_id;

    // 2.
    const { rows: sectionRows } = await client.query<{ section: string }>(
      `SELECT DISTINCT s.section FROM hold_seats hs
         JOIN seats s ON s.event_id = hs.event_id AND s.seat_id = hs.seat_id
        WHERE hs.hold_id = $1
        ORDER BY 1`,
      [holdId],
    );
    const sections = sectionRows.map((r) => r.section);
    // 3. The same key as waitlist join (§4.8), so a release sees every committed join and earlier
    // release in the section.
    for (const section of sections) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1::uuid::text || ':' || $2))`, [
        eventId,
        section,
      ]);
    }
    // 4. One sorted lock over the released seats and the free seats, before any seat write.
    const { rows: locked } = await client.query<Seat>(
      `SELECT seat_id, section, row_number, seat_number FROM seats
        WHERE event_id = $1 AND section = ANY($2)
          AND (current_hold_id = $3 OR (current_hold_id IS NULL AND current_booking_id IS NULL))
        ORDER BY section, row_number, seat_number
          FOR NO KEY UPDATE`,
      [eventId, sections, holdId],
    );
    // 5.
    await client.query(
      `UPDATE seats SET current_hold_id = NULL, updated_at = clock_timestamp()
        WHERE event_id = $1 AND current_hold_id = $2`,
      [eventId, holdId],
    );
    // 6. Offers, section by section. Every locked seat is free now, in lock order.
    let offered = false;
    for (const section of sections) {
      let free = locked.filter((s) => s.section === section);
      // Read and lock the waiting entries in one statement: a cancel that commits first is not
      // seen, and one that comes later waits for this transaction and then finds the entry offered.
      const { rows: entries } = await client.query<{
        id: string;
        user_id: string;
        requested_seat_count: number;
      }>(
        `SELECT id, user_id, requested_seat_count FROM waitlist_entries
          WHERE event_id = $1 AND section = $2 AND status = 'waiting'
          ORDER BY seq
            FOR NO KEY UPDATE`,
        [eventId, section],
      );
      for (const entry of entries) {
        if (free.length === 0) break;
        // A4: an entry that doesn't fit is skipped; a later, smaller one may still fit.
        if (entry.requested_seat_count > free.length) continue;
        const seats = pickSeats(free, entry.requested_seat_count);
        if (!(await offer(client, eventId, entry, seats))) continue;
        free = free.filter((s) => !seats.includes(s));
        if (!offered) {
          offered = true;
          await hooks.afterFirstOffer?.();
        }
      }
    }
    // 7. Last: the guard that makes a second run a no-op. Seats still free are back on sale.
    await client.query('UPDATE holds SET released_at = clock_timestamp() WHERE id = $1', [holdId]);
    return true;
  }
}

// A24: the lowest row with `count` consecutive seat numbers (lowest numbers first), otherwise the
// first `count` free seats. `free` is in lock order (row, number) within one section, so the
// first consecutive window found is the answer.
export function pickSeats(free: Seat[], count: number) {
  for (let i = 0; i + count <= free.length; i++) {
    const run = free.slice(i, i + count);
    const first = run[0];
    if (
      run.every(
        (s, k) => s.row_number === first.row_number && s.seat_number === first.seat_number + k,
      )
    ) {
      return run;
    }
  }
  return free.slice(0, count);
}

// One offer under SAVEPOINT offer. false: the user has an active hold (A6), so the entry is
// skipped and stays waiting. Any other error fails the whole release.
async function offer(
  client: PoolClient,
  eventId: string,
  entry: { id: string; user_id: string },
  seats: Seat[],
) {
  const seatIds = seats.map((s) => s.seat_id);
  await client.query('SAVEPOINT offer');
  let holdId: string | undefined;
  try {
    // A6 before the INSERT, and NOWAIT: the user's own create-hold may have that row locked (lazy
    // expiry) while it waits on seats this release holds; the INSERT would then wait for it via
    // the one-active-hold index, a deadlock (PLAN.md §3). A locked row is a skip, never a wait.
    const active = await client.query(
      `SELECT 1 FROM holds WHERE event_id = $1 AND user_id = $2 AND status = 'active'
          FOR NO KEY UPDATE NOWAIT`,
      [eventId, entry.user_id],
    );
    if (active.rowCount === 0) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO holds (event_id, user_id, waitlist_entry_id, created_at, expires_at)
         SELECT $1, $2, $3, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
         RETURNING id`,
        [eventId, entry.user_id, entry.id],
      );
      holdId = rows[0].id;
    }
  } catch (err) {
    // 55P03: the active hold row is locked. 23505: an active hold committed after the check.
    const skip =
      err instanceof DatabaseError &&
      (err.code === '55P03' || err.constraint === 'holds_one_active_per_user');
    if (!skip) throw err;
  }
  if (holdId === undefined) {
    await client.query('ROLLBACK TO SAVEPOINT offer');
    return false;
  }
  await client.query(
    `INSERT INTO hold_seats (hold_id, event_id, seat_id) SELECT $1, $2, unnest($3::text[])`,
    [holdId, eventId, seatIds],
  );
  const updated = await client.query(
    `UPDATE seats SET current_hold_id = $3, updated_at = clock_timestamp()
      WHERE event_id = $1 AND seat_id = ANY($2) AND current_hold_id IS NULL
        AND current_booking_id IS NULL`,
    [eventId, seatIds, holdId],
  );
  // The seats were locked free and only this transaction writes them; anything else is a bug.
  if (updated.rowCount !== seatIds.length) {
    throw new Error(
      `offer ${holdId}: updated ${updated.rowCount} seats, expected ${seatIds.length}`,
    );
  }
  await client.query(
    `UPDATE waitlist_entries SET status = 'offered', offered_at = clock_timestamp() WHERE id = $1`,
    [entry.id],
  );
  await client.query('RELEASE SAVEPOINT offer');
  return true;
}
