import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Config } from '../apps/backend/src/config/config.module';
import { IdempotencyService } from '../apps/backend/src/idempotency/idempotency.service';
import { ReleaseService } from '../apps/backend/src/worker/release.service';
import { SweeperService } from '../apps/backend/src/worker/sweeper.service';
import { RUN, createEvent, db, sleep, waitFor } from './helpers';

// A25: a hold whose release keeps failing is skipped after 3 attempts per worker process.
//
// The failure is real, from broken data: a waiting entry that already has an (old) offer hold.
// Any release in its section tries to offer it a seat, and UNIQUE(holds.waitlist_entry_id)
// rejects the INSERT; that is not the one-active-hold 23505, so the whole release fails and
// rolls back. The poison hold is expired long ago, so it is the first expired hold in claim order:
// without the skip path a sweeper would claim it again on every poll.
//
// A SweeperService runs in this process (the class the workers run, no fault hook); a wrapper
// around releaseSteps only counts its calls. The compose workers hit the same failure and skip
// the hold after their own 3 attempts.
let eventId: string;
let poisonId: string;
let entryId: string;

beforeAll(async () => {
  eventId = await createEvent('Poison hold test');
  const client = await db.connect();
  try {
    // One transaction: no worker may see the poison hold before its broken entry exists.
    await client.query('BEGIN');
    const waiter = `poison-waiter-${RUN}`;
    entryId = (
      await client.query(
        `INSERT INTO waitlist_entries (event_id, user_id, section, requested_seat_count)
         VALUES ($1, $2, 'A', 1) RETURNING id`,
        [eventId, waiter],
      )
    ).rows[0].id;
    // The old offer, already expired and released, while the entry still says waiting.
    await client.query(
      `INSERT INTO holds (event_id, user_id, status, waitlist_entry_id, created_at, expires_at, released_at)
       SELECT $1, $2, 'expired', $3, t, t + interval '10 minutes', clock_timestamp()
         FROM (SELECT clock_timestamp() - interval '20 minutes' AS t) c`,
      [eventId, waiter, entryId],
    );
    poisonId = (
      await client.query(
        `INSERT INTO holds (event_id, user_id, status, created_at, expires_at)
         SELECT $1, $2, 'expired', t, t + interval '10 minutes'
           FROM (SELECT clock_timestamp() - interval '1 day' AS t) c
         RETURNING id`,
        [eventId, `poison-holder-${RUN}`],
      )
    ).rows[0].id;
    await client.query(
      `INSERT INTO hold_seats (hold_id, event_id, seat_id) VALUES ($1, $2, 'A-1-1')`,
      [poisonId, eventId],
    );
    await client.query(
      `UPDATE seats SET current_hold_id = $1, updated_at = clock_timestamp()
        WHERE event_id = $2 AND seat_id = 'A-1-1'`,
      [poisonId, eventId],
    );
    await client.query('COMMIT');
  } finally {
    client.release();
  }
});

// Defuse it, so restarted workers don't spend 3 attempts each on it again.
afterAll(async () => {
  await db.query(
    `WITH h AS (UPDATE holds SET released_at = clock_timestamp() WHERE id = $1),
          s AS (UPDATE seats SET current_hold_id = NULL, updated_at = clock_timestamp()
                 WHERE current_hold_id = $1)
     UPDATE waitlist_entries SET status = 'cancelled', cancelled_at = clock_timestamp() WHERE id = $2`,
    [poisonId, entryId],
  );
  await db.end();
});

test('A25: a hold whose release always fails is tried 3 times, then skipped by that worker', async () => {
  const release = new ReleaseService(db);
  const attempts: string[] = [];
  const releaseSteps = release.releaseSteps.bind(release);
  release.releaseSteps = (client, holdId, hooks) => {
    attempts.push(holdId);
    return releaseSteps(client, holdId, hooks);
  };
  const config = { instanceId: 'test-sweeper' } as Config;
  const sweeper = new SweeperService(config, release, new IdempotencyService(db), db);
  const count = () => attempts.filter((id) => id === poisonId).length;

  sweeper.start();
  try {
    const { ms } = await waitFor(async () => (count() >= 3 ? true : undefined), 8000);
    await sleep(2000); // four more poll intervals
    console.log(
      `A25: 3 failed attempts within ${ms} ms; after 2 s more, attempts on the poison hold: ` +
        `${count()}; other holds this sweeper claimed meanwhile: ${attempts.length - count()}`,
    );
  } finally {
    await sweeper.beforeApplicationShutdown();
  }
  expect(count()).toBe(3);

  // Every attempt rolled back: the hold is still expired and unreleased, its seat still on it,
  // the entry still waiting with only its old offer.
  const { rows } = await db.query(
    `SELECT h.status, h.released_at,
            (SELECT current_hold_id FROM seats WHERE event_id = h.event_id AND seat_id = 'A-1-1') AS seat_hold,
            (SELECT status FROM waitlist_entries WHERE id = $2) AS entry_status,
            (SELECT count(*)::int FROM holds WHERE waitlist_entry_id = $2) AS offers
       FROM holds h WHERE h.id = $1`,
    [poisonId, entryId],
  );
  expect(rows[0]).toEqual({
    status: 'expired',
    released_at: null,
    seat_hold: poisonId,
    entry_status: 'waiting',
    offers: 1,
  });
});
