import { afterAll, beforeAll, expect, test } from 'vitest';
import { RUN, api, createEvent, db, setExpiry } from './helpers';

let eventId: string;

beforeAll(async () => {
  eventId = await createEvent('GET /me test');
});

afterAll(() => db.end());

// Holds stay in section E and waitlist entries in A-D, so a worker releasing one of these holds
// never makes an offer to one of these entries.
async function hold(userId: string, seatIds: string[]) {
  const res = await api(`/events/${eventId}/holds`, {
    method: 'POST',
    userId,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seatIds }),
  });
  expect(res.status).toBe(201);
  return res.json();
}

async function joined(userId: string, section: string, count: number) {
  const res = await api(`/events/${eventId}/waitlist`, {
    method: 'POST',
    userId,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ section, count }),
  });
  expect(res.status).toBe(201);
  return (await res.json()).entryId as string;
}

async function me(userId: string) {
  const res = await api('/me', { userId });
  expect(res.status).toBe(200);
  return res.json();
}

test('a new user: no hold, no bookings, no entries', async () => {
  expect(await me(`newcomer-${RUN}`)).toEqual({ activeHold: null, bookings: [], waitlist: [] });
});

test('active hold, then its booking, then a hold past expiry', async () => {
  const user = `regular-${RUN}`;
  const created = await hold(user, ['E-2-3', 'E-1-1']);
  expect((await me(user)).activeHold).toEqual({
    holdId: created.holdId,
    seatIds: ['E-1-1', 'E-2-3'], // seat order (A42)
    expiresAt: created.expiresAt,
    fromWaitlist: false,
  });

  const booking = await api(`/holds/${created.holdId}/confirm`, { method: 'POST', userId: user });
  expect(booking.status).toBe(200);
  const { bookingId } = await booking.json();
  const { rows } = await db.query('SELECT created_at FROM bookings WHERE id = $1', [bookingId]);
  const bookings = [
    { bookingId, seatIds: ['E-1-1', 'E-2-3'], createdAt: rows[0].created_at.toISOString() },
  ];
  expect(await me(user)).toEqual({ activeHold: null, bookings, waitlist: [] });

  // A hold past its expiry is not active, whether or not a worker has released it yet.
  const late = await hold(user, ['E-3-1']);
  await setExpiry(late.holdId, -1000);
  expect(await me(user)).toEqual({ activeHold: null, bookings, waitlist: [] });
});

test('waitlist entries: position for waiting ones, null for offered and cancelled', async () => {
  const user = `listed-${RUN}`;
  await joined(`ahead-${RUN}`, 'A', 1);
  const waiting = await joined(user, 'A', 2);
  const offered = await joined(user, 'B', 3);
  const cancelled = await joined(user, 'C', 4);
  // Setup only: an offer is made by the worker on release (step 6, part 2); here the status alone
  // is set, to check that position goes null.
  await db.query(
    `UPDATE waitlist_entries SET status = 'offered', offered_at = clock_timestamp() WHERE id = $1`,
    [offered],
  );
  expect((await api(`/waitlist/${cancelled}`, { method: 'DELETE', userId: user })).status).toBe(
    204,
  );

  expect((await me(user)).waitlist).toEqual([
    { entryId: waiting, section: 'A', count: 2, status: 'waiting', position: 2 },
    { entryId: offered, section: 'B', count: 3, status: 'offered', position: null },
    { entryId: cancelled, section: 'C', count: 4, status: 'cancelled', position: null },
  ]);
});
