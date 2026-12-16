import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { RUN, api, createEvent, db, setExpiry, waitFor } from './helpers';

let eventId: string;

beforeAll(async () => {
  eventId = await createEvent('Confirm and cancel test');
});

afterAll(() => db.end());

async function hold(userId: string, seatIds: string[]) {
  const res = await api(`/events/${eventId}/holds`, {
    method: 'POST',
    userId,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seatIds }),
  });
  expect(res.status).toBe(201);
  return (await res.json()).holdId as string;
}

const confirm = (holdId: string, userId: string) =>
  api(`/holds/${holdId}/confirm`, { method: 'POST', userId });
const cancel = (holdId: string, userId: string) =>
  api(`/holds/${holdId}`, { method: 'DELETE', userId });

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect((await res.json()).error.code).toBe(code);
}

async function holdRow(holdId: string) {
  const { rows } = await db.query(`SELECT status, released_at FROM holds WHERE id = $1`, [holdId]);
  return rows[0];
}

async function seatsOf(seatIds: string[]) {
  const { rows } = await db.query(
    `SELECT seat_id, current_hold_id, current_booking_id FROM seats
      WHERE event_id = $1 AND seat_id = ANY($2) ORDER BY section, row_number, seat_number`,
    [eventId, seatIds],
  );
  return rows;
}

async function bookingsOf(holdId: string) {
  const { rows } = await db.query(`SELECT id, user_id FROM bookings WHERE hold_id = $1`, [holdId]);
  return rows;
}

describe('confirm', () => {
  test('200: booking created, seats move from the hold to the booking', async () => {
    const user = `buyer-${RUN}`;
    const seatIds = ['A-2-3', 'A-10-1', 'A-2-1'];
    const holdId = await hold(user, seatIds);
    const res = await confirm(holdId, user);
    expect(res.status).toBe(200);
    const body = await res.json();
    // seatIds in seat order (section, row, number)
    expect(body).toEqual({ bookingId: expect.any(String), seatIds: ['A-2-1', 'A-2-3', 'A-10-1'] });

    expect((await holdRow(holdId)).status).toBe('confirmed');
    expect(await bookingsOf(holdId)).toEqual([{ id: body.bookingId, user_id: user }]);
    for (const seat of await seatsOf(seatIds)) {
      expect(seat).toMatchObject({ current_hold_id: null, current_booking_id: body.bookingId });
    }
    const seats = await api(`/events/${eventId}/seats`, { userId: user }).then((r) => r.json());
    const booked = seats.filter((s: { seatId: string }) => seatIds.includes(s.seatId));
    expect(booked.map((s: { status: string }) => s.status)).toEqual(['booked', 'booked', 'booked']);
  });

  test("404 HOLD_NOT_FOUND: someone else's hold; the hold stays active", async () => {
    const holdId = await hold(`owner-${RUN}`, ['A-3-1']);
    await expectError(await confirm(holdId, `thief-${RUN}`), 404, 'HOLD_NOT_FOUND');
    expect((await holdRow(holdId)).status).toBe('active');
    expect(await bookingsOf(holdId)).toEqual([]);
  });

  test.each([
    ['unknown hold id', randomUUID()],
    ['hold id not a uuid', 'nope'],
  ])('404 HOLD_NOT_FOUND: %s', async (_, holdId) => {
    await expectError(await confirm(holdId, `nobody-${RUN}`), 404, 'HOLD_NOT_FOUND');
  });

  // Whether a compose worker has already marked it expired or it is still 'active' past expiry,
  // the answer is the same; T2 races the two.
  test('409 HOLD_EXPIRED: hold past its expiry; no booking', async () => {
    const user = `slow-${RUN}`;
    const holdId = await hold(user, ['A-4-1']);
    await setExpiry(holdId, -1000);
    await expectError(await confirm(holdId, user), 409, 'HOLD_EXPIRED');
    expect(await bookingsOf(holdId)).toEqual([]);
  });

  test('409 HOLD_NOT_ACTIVE: already confirmed; still one booking', async () => {
    const user = `again-${RUN}`;
    const holdId = await hold(user, ['A-5-1']);
    expect((await confirm(holdId, user)).status).toBe(200);
    await expectError(await confirm(holdId, user), 409, 'HOLD_NOT_ACTIVE');
    expect(await bookingsOf(holdId)).toHaveLength(1);
  });

  test('409 HOLD_NOT_ACTIVE: cancelled; no booking', async () => {
    const user = `undecided-${RUN}`;
    const holdId = await hold(user, ['A-6-1']);
    expect((await cancel(holdId, user)).status).toBe(204);
    await expectError(await confirm(holdId, user), 409, 'HOLD_NOT_ACTIVE');
    expect(await bookingsOf(holdId)).toEqual([]);
  });
});

describe('cancel', () => {
  test('204: hold cancelled at once; a worker releases the seats within 3 s', async () => {
    const user = `quitter-${RUN}`;
    const seatIds = ['B-1-1', 'B-1-2'];
    const holdId = await hold(user, seatIds);
    const res = await cancel(holdId, user);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect((await holdRow(holdId)).status).toBe('cancelled');

    const { ms } = await waitFor(async () => {
      const row = await holdRow(holdId);
      return row.released_at === null ? undefined : row;
    }, 3000);
    console.log(`cancel: seats released by a worker ${ms} ms after the 204`);
    // 3 s, not 1.5: poison.test.ts stalls both compose workers for about 1-1.5 s in parallel.
    expect(ms).toBeLessThan(3000);
    for (const seat of await seatsOf(seatIds)) {
      expect(seat).toMatchObject({ current_hold_id: null, current_booking_id: null });
    }
    // Back on sale: someone else can hold them.
    await hold(`next-${RUN}`, seatIds);
  });

  test("404 HOLD_NOT_FOUND: someone else's hold; the hold stays active", async () => {
    const holdId = await hold(`keeper-${RUN}`, ['B-2-1']);
    await expectError(await cancel(holdId, `vandal-${RUN}`), 404, 'HOLD_NOT_FOUND');
    expect((await holdRow(holdId)).status).toBe('active');
  });

  test.each([
    ['unknown hold id', randomUUID()],
    ['hold id not a uuid', 'nope'],
  ])('404 HOLD_NOT_FOUND: %s', async (_, holdId) => {
    await expectError(await cancel(holdId, `nobody-${RUN}`), 404, 'HOLD_NOT_FOUND');
  });

  test('409 HOLD_NOT_ACTIVE: confirmed; the booking stays', async () => {
    const user = `booked-${RUN}`;
    const holdId = await hold(user, ['B-3-1']);
    expect((await confirm(holdId, user)).status).toBe(200);
    await expectError(await cancel(holdId, user), 409, 'HOLD_NOT_ACTIVE');
    expect((await holdRow(holdId)).status).toBe('confirmed');
    expect(await bookingsOf(holdId)).toHaveLength(1);
  });

  test('409 HOLD_NOT_ACTIVE: already cancelled', async () => {
    const user = `twice-${RUN}`;
    const holdId = await hold(user, ['B-4-1']);
    expect((await cancel(holdId, user)).status).toBe(204);
    await expectError(await cancel(holdId, user), 409, 'HOLD_NOT_ACTIVE');
  });

  // A19: past expiry, whether or not a worker has processed it yet.
  test('409 HOLD_NOT_ACTIVE: past expiry; it ends expired, not cancelled', async () => {
    const user = `late-${RUN}`;
    const holdId = await hold(user, ['B-5-1']);
    await setExpiry(holdId, -1000);
    await expectError(await cancel(holdId, user), 409, 'HOLD_NOT_ACTIVE');
    const { value } = await waitFor(async () => {
      const row = await holdRow(holdId);
      return row.released_at === null ? undefined : row;
    }, 3000);
    expect(value.status).toBe('expired');
  });
});
