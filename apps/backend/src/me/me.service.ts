import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { withTransaction } from '../db/transaction';

@Injectable()
export class MeService {
  constructor(@Inject(Pool) private readonly pool: Pool) {}

  // PLAN.md §4.8 GET /me, across all events (A46). The three reads share one snapshot, so a
  // confirm committing between them can't show the same seats as both held and booked.
  // Seat ids are in seat order (section, row, number); hold_seats keeps no request order (A42).
  me(userId: string) {
    return withTransaction(this.pool, async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const { rows: holds } = await client.query(
        `SELECT h.id AS "holdId",
                ARRAY(SELECT s.seat_id FROM hold_seats hs
                        JOIN seats s ON s.event_id = hs.event_id AND s.seat_id = hs.seat_id
                       WHERE hs.hold_id = h.id
                       ORDER BY s.section, s.row_number, s.seat_number) AS "seatIds",
                h.expires_at AS "expiresAt", h.waitlist_entry_id IS NOT NULL AS "fromWaitlist"
           FROM holds h
          WHERE h.user_id = $1 AND h.status = 'active' AND h.expires_at > clock_timestamp()
          ORDER BY h.created_at DESC
          LIMIT 1`,
        [userId],
      );
      const { rows: bookings } = await client.query(
        `SELECT b.id AS "bookingId",
                ARRAY(SELECT s.seat_id FROM hold_seats hs
                        JOIN seats s ON s.event_id = hs.event_id AND s.seat_id = hs.seat_id
                       WHERE hs.hold_id = b.hold_id
                       ORDER BY s.section, s.row_number, s.seat_number) AS "seatIds",
                b.created_at AS "createdAt"
           FROM bookings b
          WHERE b.user_id = $1
          ORDER BY b.created_at, b.id`,
        [userId],
      );
      // position (A17): 1-based among the section's waiting entries by join order; null otherwise.
      const { rows: waitlist } = await client.query(
        `SELECT w.id AS "entryId", w.section, w.requested_seat_count AS count, w.status,
                CASE WHEN w.status = 'waiting' THEN
                  (SELECT count(*)::int FROM waitlist_entries o
                    WHERE o.event_id = w.event_id AND o.section = w.section
                      AND o.status = 'waiting' AND o.seq <= w.seq)
                END AS position
           FROM waitlist_entries w
          WHERE w.user_id = $1
          ORDER BY w.seq`,
        [userId],
      );
      return { activeHold: holds[0] ?? null, bookings, waitlist };
    });
  }
}
