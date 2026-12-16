import { afterAll, expect, test } from 'vitest';
import {
  RUN,
  api,
  cancelHold,
  createEvent,
  db,
  fillSection,
  holdSeats,
  joinWaitlist,
  waitFor,
} from './helpers';

afterAll(() => db.end());

// Offers made by the compose workers (PLAN.md §4.5), each scenario on a fresh event: section B is
// booked except `free`; a user holds `held` (a subset of `free`); the given users join B's
// waitlist in order. release() cancels the hold and waits for a worker to release it.
async function scenario(tag: string, free: string[], held: string[], joins: [string, number][]) {
  const eventId = await createEvent(`Offers ${tag}`);
  await fillSection(eventId, 'B', free);
  const holder = `holder-${tag}-${RUN}`;
  const holdId = await holdSeats(eventId, holder, held);
  const users: Record<string, string> = {};
  const entries: Record<string, string> = {};
  for (const [name, count] of joins) {
    users[name] = `${name}-${tag}-${RUN}`;
    entries[name] = await joinWaitlist(eventId, users[name], 'B', count);
  }
  const release = async () => {
    expect((await cancelHold(holdId, holder)).status).toBe(204);
    await waitFor(async () => {
      const { rows } = await db.query('SELECT released_at FROM holds WHERE id = $1', [holdId]);
      return rows[0].released_at === null ? undefined : true;
    }, 3000);
  };
  return { eventId, users, entries, release };
}

// Each entry's status and its offer's seats in seat order (null without an offer).
async function offers(entries: Record<string, string>) {
  const { rows } = await db.query(
    `SELECT w.id, w.status,
            CASE WHEN h.id IS NOT NULL THEN ARRAY(
              SELECT s.seat_id FROM hold_seats hs
                JOIN seats s ON s.event_id = hs.event_id AND s.seat_id = hs.seat_id
               WHERE hs.hold_id = h.id ORDER BY s.section, s.row_number, s.seat_number) END AS seats
       FROM waitlist_entries w LEFT JOIN holds h ON h.waitlist_entry_id = w.id
      WHERE w.id = ANY($1)`,
    [Object.values(entries)],
  );
  const byId = Object.fromEntries(rows.map((r) => [r.id, { status: r.status, seats: r.seats }]));
  return Object.fromEntries(Object.entries(entries).map(([name, id]) => [name, byId[id]]));
}

test('picker: consecutive seats preferred, in the lowest row that has them', async () => {
  // Row 3 has two free seats but not side by side; rows 6 and 8 have pairs.
  const s = await scenario(
    'pair',
    ['B-3-1', 'B-3-5', 'B-6-4', 'B-6-5', 'B-8-2', 'B-8-3'],
    ['B-3-1'],
    [['pair', 2]],
  );
  await s.release();
  expect(await offers(s.entries)).toEqual({
    pair: { status: 'offered', seats: ['B-6-4', 'B-6-5'] },
  });
});

test('picker: no row has enough consecutive seats, so the first free seats in seat order', async () => {
  const s = await scenario(
    'scatter',
    ['B-2-1', 'B-2-3', 'B-5-7', 'B-9-9'],
    ['B-2-1'],
    [['trio', 3]],
  );
  await s.release();
  expect(await offers(s.entries)).toEqual({
    trio: { status: 'offered', seats: ['B-2-1', 'B-2-3', 'B-5-7'] },
  });
});

test('an entry that does not fit is skipped and stays waiting; a later, smaller one is offered', async () => {
  const s = await scenario(
    'fit',
    ['B-4-1', 'B-4-2'],
    ['B-4-1', 'B-4-2'],
    [
      ['big', 3],
      ['small', 2],
    ],
  );
  await s.release();
  expect(await offers(s.entries)).toEqual({
    big: { status: 'waiting', seats: null },
    small: { status: 'offered', seats: ['B-4-1', 'B-4-2'] },
  });
});

test('a user who already has an active hold is skipped and stays waiting (A6)', async () => {
  const s = await scenario(
    'busy',
    ['B-7-7'],
    ['B-7-7'],
    [
      ['busy', 1],
      ['next', 1],
    ],
  );
  await holdSeats(s.eventId, s.users.busy, ['A-1-1']);
  await s.release();
  expect(await offers(s.entries)).toEqual({
    busy: { status: 'waiting', seats: null },
    next: { status: 'offered', seats: ['B-7-7'] },
  });
});

test('a cancelled entry is never offered', async () => {
  const s = await scenario(
    'gone',
    ['B-1-1'],
    ['B-1-1'],
    [
      ['gone', 1],
      ['stays', 1],
    ],
  );
  const res = await api(`/waitlist/${s.entries.gone}`, { method: 'DELETE', userId: s.users.gone });
  expect(res.status).toBe(204);
  await s.release();
  expect(await offers(s.entries)).toEqual({
    gone: { status: 'cancelled', seats: null },
    stays: { status: 'offered', seats: ['B-1-1'] },
  });
});

test('the offer shows in GET /me as an active hold from the waitlist, and the user can confirm it', async () => {
  const s = await scenario('lucky', ['B-2-2', 'B-2-3'], ['B-2-2', 'B-2-3'], [['lucky', 2]]);
  await s.release();
  const user = s.users.lucky;
  const me = await api('/me', { userId: user }).then((r) => r.json());
  expect(me).toEqual({
    activeHold: {
      holdId: expect.any(String),
      seatIds: ['B-2-2', 'B-2-3'],
      expiresAt: expect.any(String),
      fromWaitlist: true,
    },
    bookings: [],
    waitlist: [
      { entryId: s.entries.lucky, section: 'B', count: 2, status: 'offered', position: null },
    ],
  });
  // A fresh 10-minute hold of its own (R4: same CHECK as any hold).
  const { rows } = await db.query(
    `SELECT expires_at - created_at = interval '10 minutes' AS ten, expires_at > clock_timestamp() AS live
       FROM holds WHERE id = $1`,
    [me.activeHold.holdId],
  );
  expect(rows[0]).toEqual({ ten: true, live: true });

  const confirm = await api(`/holds/${me.activeHold.holdId}/confirm`, {
    method: 'POST',
    userId: user,
  });
  expect(confirm.status).toBe(200);
  const { bookingId } = await confirm.json();
  const after = await api('/me', { userId: user }).then((r) => r.json());
  expect(after.activeHold).toBeNull();
  expect(after.bookings).toEqual([
    { bookingId, seatIds: ['B-2-2', 'B-2-3'], createdAt: expect.any(String) },
  ]);
  const seats = await db.query(
    `SELECT count(*)::int AS n FROM seats WHERE event_id = $1 AND current_booking_id = $2`,
    [s.eventId, bookingId],
  );
  expect(seats.rows[0].n).toBe(2);
});
