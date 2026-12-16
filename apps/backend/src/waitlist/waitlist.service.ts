import { Inject, Injectable } from '@nestjs/common';
import { DatabaseError, Pool } from 'pg';
import { invalid } from '../common/api-error';
import { UUID } from '../common/uuid';
import { withTransaction } from '../db/transaction';
import { eventNotFound } from '../events/events.errors';
import { alreadyOnWaitlist, entryNotFound, entryOffered } from './waitlist.errors';

const SECTIONS = ['A', 'B', 'C', 'D', 'E'];
const MAX_SEATS = 6;

@Injectable()
export class WaitlistService {
  constructor(@Inject(Pool) private readonly pool: Pool) {}

  // PLAN.md §4.8 join. Joining never triggers matching (A27): offers are made only on release.
  // Order as for holds (A40): event id not a uuid -> 404, body -> 400, event missing -> 404.
  async join(eventId: string, section: unknown, count: unknown, userId: string) {
    if (!UUID.test(eventId)) throw eventNotFound();
    if (typeof section !== 'string' || !SECTIONS.includes(section)) {
      throw invalid('section must be one of A, B, C, D, E');
    }
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > MAX_SEATS) {
      throw invalid(`count must be a whole number from 1 to ${MAX_SEATS}`);
    }
    // Position (A17): waiting entries in the section that joined before this one, plus itself.
    // The section's advisory lock (the worker's key, PLAN.md §4.5 step 3) serializes joins to the
    // section, so the count sees every earlier join and seq follows commit order. ::uuid::text
    // gives the stored lowercase form, so an id sent in capitals takes the same lock. The CTE's
    // row is invisible to the outer query, hence the + 1.
    const rows = await withTransaction(this.pool, async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1::uuid::text || ':' || $2))`, [
        eventId,
        section,
      ]);
      const res = await client.query<{ entryId: string; position: string }>(
        `WITH e AS (
           INSERT INTO waitlist_entries (event_id, user_id, section, requested_seat_count)
           VALUES ($1, $2, $3, $4)
           RETURNING id, seq
         )
         SELECT e.id AS "entryId",
                1 + (SELECT count(*) FROM waitlist_entries w
                      WHERE w.event_id = $1 AND w.section = $3 AND w.status = 'waiting'
                        AND w.seq < e.seq) AS position
           FROM e`,
        [eventId, userId, section, count],
      );
      return res.rows;
    }).catch((err) => {
      if (err instanceof DatabaseError && err.code === '23505') throw alreadyOnWaitlist();
      if (err instanceof DatabaseError && err.code === '23503') throw eventNotFound();
      throw err;
    });
    const [{ entryId, position }] = rows;
    return { entryId, section, count, status: 'waiting', position: Number(position) };
  }

  // PLAN.md §4.8 cancel: only a waiting entry. The UPDATE waits on the worker's entry lock and
  // rechecks the status after it, so an entry offered meanwhile is not cancelled.
  // Already cancelled -> 204; offered -> 409 (A7); someone else's or missing -> 404 (A12, A47).
  async cancel(entryId: string, userId: string) {
    if (!UUID.test(entryId)) throw entryNotFound();
    const { rowCount } = await this.pool.query(
      `UPDATE waitlist_entries SET status = 'cancelled', cancelled_at = clock_timestamp()
        WHERE id = $1 AND user_id = $2 AND status = 'waiting'`,
      [entryId, userId],
    );
    if (rowCount === 1) return;
    // Not waiting any more; an entry never goes back to waiting, so this status is final.
    const { rows } = await this.pool.query<{ status: string }>(
      'SELECT status FROM waitlist_entries WHERE id = $1 AND user_id = $2',
      [entryId, userId],
    );
    if (rows.length === 0) throw entryNotFound();
    if (rows[0].status === 'offered') throw entryOffered();
  }
}
