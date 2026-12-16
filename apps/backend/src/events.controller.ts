import { Controller, Get, Inject, Param } from '@nestjs/common';
import { Pool } from 'pg';
import { ApiError } from './http/api-error';
import { UserId } from './http/user-id.guard';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EVENT_COLUMNS = `
  e.id, e.name, e.starts_at AS "startsAt", e.timezone,
  ARRAY(SELECT DISTINCT section::text FROM seats WHERE event_id = e.id ORDER BY 1) AS sections`;

@Controller('events')
export class EventsController {
  constructor(@Inject(Pool) private readonly pool: Pool) {}

  @Get()
  async list() {
    const { rows } = await this.pool.query(
      `SELECT ${EVENT_COLUMNS} FROM events e ORDER BY e.starts_at, e.id`,
    );
    return rows;
  }

  @Get(':eventId')
  async get(@Param('eventId') eventId: string) {
    return this.findEvent(eventId);
  }

  // Status rules: PLAN.md §4.8. A hold past its expiry shows as "held" even to its owner.
  // statement_timestamp(), not clock_timestamp(): one time for every row, so a hold expiring
  // mid-scan can't show as "mine" on some seats and "held" on others.
  @Get(':eventId/seats')
  async seats(@Param('eventId') eventId: string, @UserId() userId: string) {
    if (!UUID.test(eventId)) throw eventNotFound();
    const { rows } = await this.pool.query(
      `SELECT s.seat_id AS "seatId", s.section, s.row_number AS "row", s.seat_number AS "number",
              CASE
                WHEN s.current_booking_id IS NOT NULL THEN 'booked'
                WHEN h.user_id = $2 AND h.status = 'active' AND h.expires_at > statement_timestamp() THEN 'mine'
                WHEN s.current_hold_id IS NOT NULL THEN 'held'
                ELSE 'free'
              END AS status
         FROM seats s
         LEFT JOIN holds h ON h.id = s.current_hold_id
        WHERE s.event_id = $1
        ORDER BY s.section, s.row_number, s.seat_number`,
      [eventId, userId],
    );
    // An event always has seats, so only an empty result needs the existence check.
    if (rows.length === 0) await this.findEvent(eventId);
    return rows;
  }

  private async findEvent(eventId: string) {
    if (!UUID.test(eventId)) throw eventNotFound();
    const { rows } = await this.pool.query(
      `SELECT ${EVENT_COLUMNS} FROM events e WHERE e.id = $1`,
      [eventId],
    );
    if (rows.length === 0) throw eventNotFound();
    return rows[0];
  }
}

export function eventNotFound() {
  return new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found');
}
