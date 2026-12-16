import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, expect, test } from 'vitest';
import { ReleaseService } from '../apps/backend/src/worker/release.service';
import {
  RUN,
  cancelHold,
  createEvent,
  db,
  fillSection,
  holdSeats,
  joinWaitlist,
  retryIfWorkerFirst,
  waitFor,
} from './helpers';

// The same code the compose workers run, called in this process (PLAN.md §1).
const release = new ReleaseService(db);
const BACKEND = fileURLToPath(new URL('../apps/backend/', import.meta.url));
const HELD = ['B-5-3', 'B-5-4', 'B-5-5', 'B-5-6'];

afterAll(() => db.end());

// PLAN.md §5 T3 setup, on a fresh event per attempt: section B full except a user hold on 4
// seats; entries w1(2), w2(2), w3(3); then the hold is cancelled. The release frees 4 seats:
// w1 and w2 fit, w3 doesn't.
async function setup(tag: string) {
  const eventId = await createEvent(`T3 ${tag}`);
  await fillSection(eventId, 'B', HELD);
  const holder = `t3-holder-${tag}-${RUN}`;
  const holdId = await holdSeats(eventId, holder, HELD);
  const entries = {
    w1: await joinWaitlist(eventId, `t3-w1-${tag}-${RUN}`, 'B', 2),
    w2: await joinWaitlist(eventId, `t3-w2-${tag}-${RUN}`, 'B', 2),
    w3: await joinWaitlist(eventId, `t3-w3-${tag}-${RUN}`, 'B', 3),
  };
  expect((await cancelHold(holdId, holder)).status).toBe(204);
  return { eventId, holdId, entries };
}

const released = (holdId: string) =>
  db
    .query('SELECT released_at FROM holds WHERE id = $1', [holdId])
    .then((r) => (r.rows[0].released_at === null ? undefined : true));

async function checkInvariants({ eventId, holdId, entries }: Awaited<ReturnType<typeof setup>>) {
  // Each seat is in at most one active hold.
  const doubleSeats = await db.query(
    `SELECT hs.seat_id FROM hold_seats hs JOIN holds h ON h.id = hs.hold_id
      WHERE h.event_id = $1 AND h.status = 'active'
      GROUP BY hs.seat_id HAVING count(*) > 1`,
    [eventId],
  );
  expect(doubleSeats.rows).toEqual([]);
  // Every entry has at most one offer hold.
  const doubleOffers = await db.query(
    `SELECT waitlist_entry_id FROM holds WHERE event_id = $1 AND waitlist_entry_id IS NOT NULL
      GROUP BY waitlist_entry_id HAVING count(*) > 1`,
    [eventId],
  );
  expect(doubleOffers.rows).toEqual([]);
  // w1 and w2 offered (consecutive seats, lowest numbers first), w3 still waiting with no offer.
  const { rows } = await db.query(
    `SELECT w.id, w.status, h.status AS hold_status,
            ARRAY(SELECT seat_id FROM hold_seats WHERE hold_id = h.id ORDER BY seat_id) AS seats
       FROM waitlist_entries w LEFT JOIN holds h ON h.waitlist_entry_id = w.id
      WHERE w.id = ANY($1)`,
    [Object.values(entries)],
  );
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  expect(byId[entries.w1]).toMatchObject({
    status: 'offered',
    hold_status: 'active',
    seats: ['B-5-3', 'B-5-4'],
  });
  expect(byId[entries.w2]).toMatchObject({
    status: 'offered',
    hold_status: 'active',
    seats: ['B-5-5', 'B-5-6'],
  });
  expect(byId[entries.w3]).toMatchObject({ status: 'waiting', hold_status: null });
  // Seats agree with hold_seats, both ways: a seat on a hold is one of that active hold's seats,
  // and every seat of an active hold points at it.
  const strays = await db.query(
    `SELECT s.seat_id FROM seats s
      WHERE s.event_id = $1 AND s.current_hold_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM hold_seats hs JOIN holds h ON h.id = hs.hold_id
                         WHERE hs.hold_id = s.current_hold_id AND hs.seat_id = s.seat_id
                           AND h.status = 'active')
     UNION ALL
     SELECT hs.seat_id FROM hold_seats hs JOIN holds h ON h.id = hs.hold_id
       JOIN seats s ON s.event_id = hs.event_id AND s.seat_id = hs.seat_id
      WHERE h.event_id = $1 AND h.status = 'active' AND s.current_hold_id IS DISTINCT FROM h.id`,
    [eventId],
  );
  expect(strays.rows).toEqual([]);
  // The cancelled hold is released.
  expect(await released(holdId)).toBe(true);
}

// Straight after the fault, in one query (one snapshot, so a compose worker mid-release can't
// make it flaky): if the hold is not released yet, nothing of the faulted release survived. No
// offer holds, w1 still waiting, the 4 seats still on the cancelled hold. Returns which it saw.
async function checkRolledBack({ eventId, holdId, entries }: Awaited<ReturnType<typeof setup>>) {
  const { rows } = await db.query(
    `SELECT h.released_at IS NOT NULL AS released,
            (SELECT count(*)::int FROM holds
              WHERE event_id = $1 AND waitlist_entry_id IS NOT NULL) AS offers,
            (SELECT status FROM waitlist_entries WHERE id = $3) AS w1,
            ARRAY(SELECT seat_id FROM seats WHERE event_id = $1 AND current_hold_id = $2
                   ORDER BY section, row_number, seat_number) AS seats
       FROM holds h WHERE h.id = $2`,
    [eventId, holdId, entries.w1],
  );
  if (rows[0].released) return 'already released again by a compose worker';
  expect(rows[0]).toEqual({ released: false, offers: 0, w1: 'waiting', seats: HELD });
  return 'rolled back: no offers, w1 waiting, B-5-3..6 still on the cancelled hold';
}

test('T3 throw variant: the release throws after its first offer, then runs again', async () => {
  const { s, completedBy } = await retryIfWorkerFirst('T3 throw', async (attempt) => {
    const s = await setup(`throw${attempt}`);
    let fired = false;
    const error = await release
      .releaseHold(s.holdId, {
        afterFirstOffer: () => {
          fired = true;
          throw new Error('T3 fault after the first offer');
        },
      })
      .then(
        () => undefined,
        (err: Error) => err,
      );
    if (!fired) return undefined; // a compose worker released it first: releaseHold was a no-op
    expect(error?.message).toBe('T3 fault after the first offer');
    // The restart. A compose worker may finish the release first; then this is a no-op.
    console.log(`T3 throw: right after the throw: ${await checkRolledBack(s)}`);
    const restarted = await release.releaseHold(s.holdId);
    return { s, completedBy: restarted ? "the test's restart" : 'a compose worker' };
  });
  console.log(
    `T3 throw: the hook threw after the first offer; release completed by ${completedBy}`,
  );
  await checkInvariants(s);
});

// The child needs about 600 ms to boot, longer than the compose workers' 500 ms poll, so without
// a gate they always release the cancelled hold first. The gate: right after the cancel this test
// takes FOR SHARE on the hold row (the workers claim with SKIP LOCKED, so they pass it by), spawns
// the child, waits until the child's blocking lock is queued behind the gate, and lets go. The
// child, first in the queue, gets the row.
test('T3 SIGKILL variant: a worker process dies after its first offer write', async () => {
  const { s, ms } = await retryIfWorkerFirst('T3 SIGKILL', async (attempt) => {
    const s = await setup(`kill${attempt}`);
    const gate = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await gate.connect();
    let gatePid: number | undefined;
    try {
      await gate.query('BEGIN');
      const { rows } = await gate.query(
        'SELECT released_at, pg_backend_pid() AS pid FROM holds WHERE id = $1 FOR SHARE',
        [s.holdId],
      );
      if (rows[0].released_at === null) gatePid = rows[0].pid;
    } finally {
      // Closing the connection ends its transaction.
      if (gatePid === undefined) await gate.end();
    }
    if (gatePid === undefined) return undefined; // released between the cancel and the gate
    const started = Date.now();
    const child = spawn(process.execPath, ['dist/worker.main.js'], {
      cwd: BACKEND,
      env: {
        ...process.env,
        INSTANCE_ID: 't3-fault',
        PG_POOL_SIZE: '2',
        FAULT_KILL_HOLD_ID: s.holdId,
      },
      stdio: 'inherit',
    });
    const exited = new Promise<{ code: number | null; signal: string | null }>((resolve) =>
      child.on('exit', (code, signal) => resolve({ code, signal })),
    );
    try {
      const { ms: queuedMs } = await waitFor(async () => {
        const { rowCount } = await db.query(
          'SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))',
          [gatePid],
        );
        return rowCount ? true : undefined;
      }, 5000);
      console.log(
        `T3 SIGKILL attempt ${attempt}: child queued on the hold row after ${queuedMs} ms`,
      );
    } finally {
      await gate.query('ROLLBACK');
      await gate.end();
    }
    const exit = await exited;
    console.log(
      `T3 SIGKILL attempt ${attempt}: child exited after ${Date.now() - started} ms with ` +
        `code ${exit.code}, signal ${exit.signal}`,
    );
    if (exit.code === 0) return undefined; // the hold was already released
    expect(exit).toEqual({ code: null, signal: 'SIGKILL' });
    console.log(`T3 SIGKILL: right after the child exited: ${await checkRolledBack(s)}`);
    // The compose workers pick the hold up again once the dead connection's transaction is gone.
    const { ms } = await waitFor(() => released(s.holdId), 5000);
    return { s, ms };
  });
  console.log(`T3 SIGKILL: the compose workers completed the release ${ms} ms after the kill`);
  await checkInvariants(s);
});
