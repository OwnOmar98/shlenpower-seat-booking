import { Inject, Injectable } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { withTransaction } from '../db/transaction';

// PLAN.md §4.5. Waitlist offers (sections, advisory locks, free-seat locks) arrive in build step 6.
@Injectable()
export class ReleaseService {
  constructor(@Inject(Pool) private readonly pool: Pool) {}

  // Used by T2 (and T3 later): claims the hold by id with a blocking lock, not SKIP LOCKED.
  // Returns true if this call released it.
  releaseHold(holdId: string) {
    return withTransaction(this.pool, async (client) => {
      const { rowCount } = await client.query(
        'SELECT 1 FROM holds WHERE id = $1 FOR NO KEY UPDATE',
        [holdId],
      );
      return rowCount === 1 && this.releaseSteps(client, holdId);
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

  // Runs with the hold row already locked. Returns false (a no-op) if the hold isn't due,
  // is confirmed, or was already released: released_at makes a second run harmless.
  async releaseSteps(client: PoolClient, holdId: string) {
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
    // Lock order §3: hold row, then the seats in one sorted SELECT, before any seat write.
    await client.query(
      `SELECT 1 FROM seats WHERE event_id = $1 AND current_hold_id = $2
        ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`,
      [hold.event_id, holdId],
    );
    await client.query(
      `UPDATE seats SET current_hold_id = NULL, updated_at = clock_timestamp()
        WHERE event_id = $1 AND current_hold_id = $2`,
      [hold.event_id, holdId],
    );
    await client.query('UPDATE holds SET released_at = clock_timestamp() WHERE id = $1', [holdId]);
    return true;
  }
}
