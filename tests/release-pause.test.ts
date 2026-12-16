import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { ReleaseService } from '../apps/backend/src/worker/release.service';
import {
  RUN,
  api,
  cancelHold,
  createEvent,
  db,
  fillSection,
  holdSeats,
  joinWaitlist,
  retryIfWorkerFirst,
  setExpiry,
  sleep,
  waitFor,
} from './helpers';

// The same code the compose workers run, called in this process (PLAN.md §1). The release is
// paused inside its transaction by the afterFirstOffer hook, so each scenario has a waiting entry
// that fits: the hook runs after that offer's writes, with the hold row and the entry locked.
// The release runs on its own one-connection pool (never closed while idle), so the test knows its
// backend pid and can ask Postgres which sessions are waiting on it.
const releasePool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  idleTimeoutMillis: 0,
});
const release = new ReleaseService(releasePool);
let releasePid: number;
const PAUSE_MS = 1000;

beforeAll(async () => {
  releasePid = (await releasePool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
});

afterAll(async () => {
  await releasePool.end();
  await db.end();
});

// An API statement starting with queryStart is waiting on a lock held by the release's session.
const blockedOn = (queryStart: string) =>
  waitFor(async () => {
    const { rowCount } = await db.query(
      `SELECT 1 FROM pg_stat_activity
        WHERE $1 = ANY(pg_blocking_pids(pid)) AND query LIKE $2 || '%'`,
      [releasePid, queryStart],
    );
    return rowCount ? true : undefined;
  }, PAUSE_MS / 2);

async function timed(request: Promise<Response>) {
  const sent = Date.now();
  const res = await request;
  return { status: res.status, body: await res.json(), ms: Date.now() - sent };
}

// R5, the order T2's timing runs never showed: the release locks the hold first.
test('R5: a confirm arriving while the release holds an expired hold waits, then gets 409 HOLD_EXPIRED', async () => {
  const run = await retryIfWorkerFirst('R5 paused release', async (attempt) => {
    const eventId = await createEvent(`R5 paused release ${attempt}`);
    const user = `r5-${attempt}-${RUN}`;
    const holdId = await holdSeats(eventId, user, ['B-1-1']);
    await joinWaitlist(eventId, `r5-waiter-${attempt}-${RUN}`, 'B', 1);
    await setExpiry(holdId, -1000);
    let confirm: ReturnType<typeof timed> | undefined;
    let blocked = false;
    const releasedHere = await release.releaseHold(holdId, {
      afterFirstOffer: async () => {
        confirm = timed(api(`/holds/${holdId}/confirm`, { method: 'POST', userId: user }));
        const paused = sleep(PAUSE_MS);
        blocked = (await blockedOn('SELECT event_id, user_id, status FROM holds')).value;
        await paused;
      },
    });
    if (!confirm) return undefined; // a compose worker released it first
    expect(releasedHere).toBe(true);
    return { holdId, blocked, ...(await confirm) };
  });
  console.log(
    `R5: confirm was waiting on the hold row lock during the pause: ${run.blocked}; ` +
      `answered ${run.status} ${run.body.error?.code} after ${run.ms} ms (release paused ${PAUSE_MS} ms)`,
  );
  expect(run.blocked).toBe(true);
  expect(run.status).toBe(409);
  expect(run.body.error.code).toBe('HOLD_EXPIRED');
  expect(run.ms).toBeGreaterThanOrEqual(PAUSE_MS);
  // The release won: expired, released, no booking, the seat went to the waiter's offer.
  const { rows } = await db.query(
    `SELECT h.status, h.released_at IS NOT NULL AS released,
            (SELECT count(*)::int FROM bookings WHERE hold_id = h.id) AS bookings,
            (SELECT o.waitlist_entry_id IS NOT NULL FROM seats s JOIN holds o ON o.id = s.current_hold_id
              WHERE s.event_id = h.event_id AND s.seat_id = 'B-1-1') AS seat_on_offer
       FROM holds h WHERE h.id = $1`,
    [run.holdId],
  );
  expect(rows[0]).toEqual({ status: 'expired', released: true, bookings: 0, seat_on_offer: true });
});

test('cancel vs offer: a waitlist cancel arriving while the release offers the entry waits, then gets 409 WAITLIST_ENTRY_OFFERED', async () => {
  const run = await retryIfWorkerFirst('cancel vs offer', async (attempt) => {
    const eventId = await createEvent(`Cancel vs offer ${attempt}`);
    const holder = `cvo-holder-${attempt}-${RUN}`;
    const waiter = `cvo-waiter-${attempt}-${RUN}`;
    const holdId = await holdSeats(eventId, holder, ['B-1-1']);
    const entryId = await joinWaitlist(eventId, waiter, 'B', 1);
    expect((await cancelHold(holdId, holder)).status).toBe(204);
    let leave: ReturnType<typeof timed> | undefined;
    let blocked = false;
    await release.releaseHold(holdId, {
      afterFirstOffer: async () => {
        leave = timed(api(`/waitlist/${entryId}`, { method: 'DELETE', userId: waiter }));
        const paused = sleep(PAUSE_MS);
        blocked = (await blockedOn('UPDATE waitlist_entries')).value;
        await paused;
      },
    });
    if (!leave) return undefined; // a compose worker released it first
    return { entryId, blocked, ...(await leave) };
  });
  console.log(
    `cancel vs offer: DELETE was waiting on the entry lock during the pause: ${run.blocked}; ` +
      `answered ${run.status} ${run.body.error?.code} after ${run.ms} ms (release paused ${PAUSE_MS} ms)`,
  );
  expect(run.blocked).toBe(true);
  expect(run.status).toBe(409);
  expect(run.body.error.code).toBe('WAITLIST_ENTRY_OFFERED');
  expect(run.ms).toBeGreaterThanOrEqual(PAUSE_MS);
  const { rows } = await db.query(
    `SELECT w.status, w.cancelled_at, h.status AS offer_status
       FROM waitlist_entries w JOIN holds h ON h.waitlist_entry_id = w.id WHERE w.id = $1`,
    [run.entryId],
  );
  expect(rows).toEqual([{ status: 'offered', cancelled_at: null, offer_status: 'active' }]);
});

// The cycle PLAN.md §3 used to miss: U's create-hold locks U's own old hold row (lazy expiry),
// then waits on a seat the release has locked; the release then INSERTs U's offer, and the
// one-active-hold index makes that INSERT wait for U's create-hold. The release must skip U
// (A6) without waiting: no deadlock, U's entry stays waiting, and create-hold answers normally.
test("no deadlock: a release reaching user U while U's create-hold waits on its seats skips U", async () => {
  const run = await retryIfWorkerFirst('offer vs create-hold', async (attempt) => {
    const eventId = await createEvent(`Offer vs create-hold ${attempt}`);
    await fillSection(eventId, 'B', ['B-1-1', 'B-2-1']);
    const holder = `ovc-holder-${attempt}-${RUN}`;
    const u = `ovc-u-${attempt}-${RUN}`;
    const holdId = await holdSeats(eventId, holder, ['B-1-1']);
    await joinWaitlist(eventId, `ovc-w-${attempt}-${RUN}`, 'B', 1); // offered B-1-1, then the pause
    const uEntry = await joinWaitlist(eventId, u, 'B', 1); // reached after the pause; B-2-1 fits
    const uOldHold = await holdSeats(eventId, u, ['A-1-1']);
    await setExpiry(holdId, -1000);

    let create: ReturnType<typeof timed> | undefined;
    let intended = false;
    const outcome = await release
      .releaseHold(holdId, {
        afterFirstOffer: async () => {
          // U's old hold is now past expiry and unreleased; U asks for B-2-1, which the release
          // holds. create-hold's lazy expiry locks the old hold row, then it waits on the seat.
          await setExpiry(uOldHold, -1000);
          create = timed(
            api(`/events/${eventId}/holds`, {
              method: 'POST',
              userId: u,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ seatIds: ['B-2-1'] }),
            }),
          );
          await blockedOn('SELECT seat_id');
          // Still active and unreleased as committed: no compose worker released it first, so
          // the waiting create-hold is the one holding its row.
          const { rows } = await db.query('SELECT status, released_at FROM holds WHERE id = $1', [
            uOldHold,
          ]);
          intended = rows[0].status === 'active' && rows[0].released_at === null;
        },
      })
      .then(
        (released) => ({ released, error: undefined }),
        (err: Error) => ({ released: false, error: err.message }),
      );
    if (!create) return undefined; // a compose worker released the holder's hold first
    const answer = await create;
    if (!intended) return undefined; // a compose worker released U's old hold first
    return { eventId, uEntry, outcome, answer };
  });
  console.log(
    `offer vs create-hold: release ${run.outcome.error ? `failed: ${run.outcome.error}` : 'committed'}; ` +
      `U's create-hold answered ${run.answer.status} ${run.answer.body.error?.message ?? ''} after ${run.answer.ms} ms`,
  );
  expect(run.outcome).toEqual({ released: true, error: undefined });
  expect(run.answer.status).toBe(201);
  expect(run.answer.body.seatIds).toEqual(['B-2-1']);
  // U was skipped: still waiting, no offer. The other entry got B-1-1.
  const { rows } = await db.query(
    `SELECT w.user_id LIKE 'ovc-u-%' AS is_u, w.status,
            (SELECT array_agg(hs.seat_id) FROM holds h JOIN hold_seats hs ON hs.hold_id = h.id
              WHERE h.waitlist_entry_id = w.id) AS offer
       FROM waitlist_entries w WHERE w.event_id = $1 ORDER BY w.seq`,
    [run.eventId],
  );
  expect(rows).toEqual([
    { is_u: false, status: 'offered', offer: ['B-1-1'] },
    { is_u: true, status: 'waiting', offer: null },
  ]);
});
