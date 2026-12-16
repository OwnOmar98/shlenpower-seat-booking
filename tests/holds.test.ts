import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { RUN, api, bookSeat, createEvent, db, deadHoldLocker, setExpiry } from './helpers';

let eventId: string;
const locker = deadHoldLocker();

beforeAll(async () => {
  await locker.open();
  eventId = await createEvent('Holds test event');
  // One seat this event doesn't have, for the "not a seat of this event" case.
  await db.query(`DELETE FROM seats WHERE event_id = $1 AND seat_id = 'E-10-10'`, [eventId]);
  // D-5-1: a hold past expiry, D-5-2: a cancelled hold, neither released. D-5-3: booked.
  await locker.deadHold(eventId, `late-${RUN}`, 'D-5-1', 11, 'active');
  await locker.deadHold(eventId, `quitter-${RUN}`, 'D-5-2', 0, 'cancelled');
  await bookSeat(eventId, `booker-${RUN}`, 'D-5-3');
});

afterAll(async () => {
  try {
    await locker.close();
  } finally {
    await db.end();
  }
});

function postHold(userId: string, body: unknown, event = eventId) {
  return api(`/events/${event}/holds`, {
    method: 'POST',
    userId,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function hold(userId: string, seatIds: string[]) {
  const res = await postHold(userId, { seatIds });
  expect(res.status).toBe(201);
  return (await res.json()).holdId as string;
}

async function seatHolds(seatIds: string[]) {
  const { rows } = await db.query(
    `SELECT seat_id, current_hold_id FROM seats WHERE event_id = $1 AND seat_id = ANY($2) ORDER BY seat_id`,
    [eventId, seatIds],
  );
  return Object.fromEntries(rows.map((r) => [r.seat_id, r.current_hold_id]));
}

async function holdsOf(userId: string) {
  const { rows } = await db.query(
    `SELECT id, status FROM holds WHERE event_id = $1 AND user_id = $2 ORDER BY created_at`,
    [eventId, userId],
  );
  return rows;
}

test('T1: 200 users hold the same seat at once; exactly one wins', async () => {
  const seat = 'C-5-5';
  const responses = await Promise.all(
    Array.from({ length: 200 }, (_, i) => postHold(`t1-${i}-${RUN}`, { seatIds: [seat] })),
  );
  const bodies = await Promise.all(responses.map((r) => r.json()));
  const statuses = responses.map((r) => r.status);
  const instances = new Set(responses.map((r) => r.headers.get('x-instance')));
  const created = statuses.filter((s) => s === 201).length;
  const conflicts = bodies.filter((b) => b.error?.code === 'SEAT_UNAVAILABLE');
  console.log(
    `T1: ${created} x 201, ${conflicts.length} x 409 SEAT_UNAVAILABLE, instances: ${[...instances].sort().join(', ')}`,
  );

  expect(created).toBe(1);
  expect(statuses.filter((s) => s === 409)).toHaveLength(199);
  for (const b of conflicts) expect(b.error.unavailable).toEqual([seat]);
  expect(conflicts).toHaveLength(199);
  expect([...instances].sort()).toEqual(['api1', 'api2']);

  const winner = bodies[statuses.indexOf(201)];
  const { rows: holds } = await db.query(
    `SELECT h.id FROM holds h JOIN hold_seats hs ON hs.hold_id = h.id
      WHERE hs.event_id = $1 AND hs.seat_id = $2`,
    [eventId, seat],
  );
  expect(holds).toEqual([{ id: winner.holdId }]);
  expect(await seatHolds([seat])).toEqual({ [seat]: winner.holdId });
  const { rows: holdSeats } = await db.query(
    `SELECT seat_id FROM hold_seats WHERE event_id = $1 AND seat_id = $2`,
    [eventId, seat],
  );
  expect(holdSeats).toHaveLength(1);
});

test('201 response: hold id, seat ids in request order, active, expiry 10 min after creation', async () => {
  const seatIds = ['A-1-3', 'A-1-1', 'A-10-2'];
  const res = await postHold(`shape-${RUN}`, { seatIds });
  expect(res.status).toBe(201);
  const body = await res.json();
  expect(Object.keys(body).sort()).toEqual(['expiresAt', 'holdId', 'seatIds', 'status']);
  expect(body).toMatchObject({ seatIds, status: 'active' });

  const { rows } = await db.query(
    `SELECT user_id, status, expires_at, expires_at - created_at = interval '10 minutes' AS ten_min
       FROM holds WHERE id = $1`,
    [body.holdId],
  );
  expect(rows[0]).toMatchObject({ user_id: `shape-${RUN}`, status: 'active', ten_min: true });
  expect(body.expiresAt).toBe(rows[0].expires_at.toISOString());
  expect(await seatHolds(seatIds)).toEqual({
    'A-1-1': body.holdId,
    'A-1-3': body.holdId,
    'A-10-2': body.holdId,
  });
  const { rows: holdSeats } = await db.query(
    `SELECT seat_id FROM hold_seats WHERE hold_id = $1 ORDER BY seat_id`,
    [body.holdId],
  );
  expect(holdSeats.map((r) => r.seat_id)).toEqual(['A-1-1', 'A-1-3', 'A-10-2']);
});

describe('all or nothing', () => {
  test('one of three seats taken: 409 lists only it, nothing is held', async () => {
    await hold(`taker-${RUN}`, ['B-1-2']);
    const user = `aon-${RUN}`;
    const res = await postHold(user, { seatIds: ['B-1-1', 'B-1-2', 'B-1-3'] });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: {
        code: 'SEAT_UNAVAILABLE',
        message: 'Seat B-1-2 is not free',
        unavailable: ['B-1-2'],
      },
    });
    expect(await holdsOf(user)).toEqual([]);
    const seats = await seatHolds(['B-1-1', 'B-1-3']);
    expect(seats).toEqual({ 'B-1-1': null, 'B-1-3': null });
  });

  test('every taken seat is listed, in request order', async () => {
    await hold(`taker2-${RUN}`, ['B-2-1']);
    await hold(`taker3-${RUN}`, ['B-2-9']);
    const res = await postHold(`aon2-${RUN}`, { seatIds: ['B-2-9', 'B-2-5', 'B-2-1'] });
    expect(res.status).toBe(409);
    const { error } = await res.json();
    expect(error.unavailable).toEqual(['B-2-9', 'B-2-1']);
    expect(error.message).toBe('Seats B-2-9 and B-2-1 are not free');
  });
});

// A3: a seat bound to a dead hold the worker hasn't released yet goes to the waitlist first.
test.each([
  ['bound to a hold past expiry, not released', 'D-5-1'],
  ['bound to a cancelled hold, not released', 'D-5-2'],
  ['booked', 'D-5-3'],
])('409 SEAT_UNAVAILABLE: a seat %s', async (_, seat) => {
  const user = `want-${seat}-${RUN}`;
  const res = await postHold(user, { seatIds: ['D-5-9', seat] });
  expect(res.status).toBe(409);
  const { error } = await res.json();
  expect(error).toMatchObject({ code: 'SEAT_UNAVAILABLE', unavailable: [seat] });
  expect(await holdsOf(user)).toEqual([]);
  expect(await seatHolds(['D-5-9'])).toEqual({ 'D-5-9': null });
});

describe('400 INVALID_REQUEST', () => {
  const user = `invalid-${RUN}`;
  test.each([
    ['no body field', {}],
    ['no seats', { seatIds: [] }],
    ['not an array', { seatIds: 'D-1-1' }],
    ['more than 6', { seatIds: ['D-1-1', 'D-1-2', 'D-1-3', 'D-1-4', 'D-1-5', 'D-1-6', 'D-1-7'] }],
    ['duplicates', { seatIds: ['D-1-1', 'D-1-1'] }],
    ['malformed id', { seatIds: ['D-1-1', 'F-1-1'] }],
    ['row out of range', { seatIds: ['D-11-1'] }],
    ['not a string', { seatIds: [7] }],
    ['not a seat of this event', { seatIds: ['D-1-1', 'E-10-10'] }],
  ])('%s', async (_, body) => {
    const res = await postHold(user, body);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('INVALID_REQUEST');
  });

  test('nothing was held by any of them', async () => {
    expect(await holdsOf(user)).toEqual([]);
    expect(await seatHolds(['D-1-1'])).toEqual({ 'D-1-1': null });
  });
});

test.each([
  ['unknown event', randomUUID()],
  ['event id not a uuid', 'nope'],
])('404 EVENT_NOT_FOUND: %s', async (_, event) => {
  const res = await postHold(`nf-${RUN}`, { seatIds: ['A-1-1'] }, event);
  expect(res.status).toBe(404);
  expect((await res.json()).error.code).toBe('EVENT_NOT_FOUND');
});

describe('ACTIVE_HOLD_EXISTS', () => {
  test('a second hold by the same user is refused and changes nothing', async () => {
    const user = `twice-${RUN}`;
    const first = await hold(user, ['E-1-1']);
    const res = await postHold(user, { seatIds: ['E-1-2'] });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('ACTIVE_HOLD_EXISTS');
    expect(await holdsOf(user)).toEqual([{ id: first, status: 'active' }]);
    expect(await seatHolds(['E-1-2'])).toEqual({ 'E-1-2': null });
  });

  // Concurrent requests pass the step-2 check together; the partial unique index stops all but
  // one at INSERT. Which path refused each request can't be seen from outside; an unmapped
  // unique violation would show up here as a 500.
  test('10 concurrent requests by one user, different seats: one hold', async () => {
    const user = `burst-${RUN}`;
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, i) => postHold(user, { seatIds: [`E-2-${i + 1}`] })),
    );
    const codes = await Promise.all(
      responses.map(async (r) => (r.status === 201 ? 201 : (await r.json()).error.code)),
    );
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 'ACTIVE_HOLD_EXISTS')).toHaveLength(9);
    const holds = await holdsOf(user);
    expect(holds).toHaveLength(1);
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM seats WHERE event_id = $1 AND current_hold_id = $2`,
      [eventId, holds[0].id],
    );
    expect(rows[0].n).toBe(1);
  });
});

test("a user whose own hold is past expiry can hold again; the old hold becomes 'expired'", async () => {
  const user = `again-${RUN}`;
  const old = await hold(user, ['E-3-1']);
  await setExpiry(old, -1000);
  const fresh = await hold(user, ['E-3-2']);
  expect(await holdsOf(user)).toEqual([
    { id: old, status: 'expired' },
    { id: fresh, status: 'active' },
  ]);
  // The request only marks the old hold expired; releasing its seat is the worker's job, and a
  // compose worker may already have done it. One statement, so both values come from one snapshot.
  const { rows } = await db.query(
    `SELECT h.released_at, s.current_hold_id FROM holds h, seats s
      WHERE h.id = $1 AND s.event_id = $2 AND s.seat_id = 'E-3-1'`,
    [old, eventId],
  );
  expect(rows[0].current_hold_id).toBe(rows[0].released_at === null ? old : null);
  expect(await seatHolds(['E-3-2'])).toEqual({ 'E-3-2': fresh });
});
