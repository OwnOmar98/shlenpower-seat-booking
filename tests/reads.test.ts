import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  RUN,
  api,
  bindSeat,
  bookSeat,
  createEvent,
  db,
  deadHoldLocker,
  insertHold,
} from './helpers';

const owner = `owner-${RUN}`;
const other = `other-${RUN}`;
const late = `late-${RUN}`;
const quitter = `quitter-${RUN}`;
// The page sends UTF-8 bytes as a latin1 string; the guard decodes them back.
const arabic = 'م'.repeat(42) + RUN; // 50 code points, 92 bytes
const asHeader = (name: string) => Buffer.from(name, 'utf8').toString('latin1');
const latin1 = `Jos\u00e9-${RUN}`; // é sent as the single byte 0xE9: not UTF-8, kept as is
let eventId: string;

const locker = deadHoldLocker();

beforeAll(async () => {
  await locker.open();
  eventId = await createEvent('Reads test');
  // A-1-1: owner's live hold. A-1-2: other's booking.
  await bindSeat(eventId, 'A-1-1', await insertHold(eventId, owner));
  await bookSeat(eventId, other, 'A-1-2');
  // A-1-3: late's hold, past expiry. A-1-4: quitter's cancelled hold. Neither released yet.
  await locker.deadHold(eventId, late, 'A-1-3', 11, 'active');
  await locker.deadHold(eventId, quitter, 'A-1-4', 0, 'cancelled');
  // A-1-5, A-1-6: live holds of the Arabic and the latin1 user.
  await bindSeat(eventId, 'A-1-5', await insertHold(eventId, arabic));
  await bindSeat(eventId, 'A-1-6', await insertHold(eventId, latin1));
});

afterAll(async () => {
  try {
    await locker.close();
  } finally {
    await db.end();
  }
});

async function seatStatuses(userId: string) {
  const res = await api(`/events/${eventId}/seats`, { userId });
  expect(res.status).toBe(200);
  const seats: { seatId: string; section: string; row: number; number: number; status: string }[] =
    await res.json();
  return seats;
}

describe('GET /events', () => {
  test('lists the events, including this one', async () => {
    const res = await api('/events', { userId: owner });
    expect(res.status).toBe(200);
    const events = await res.json();
    expect(events).toContainEqual({
      id: eventId,
      name: 'Reads test',
      startsAt: '2027-06-20T17:00:00.000Z',
      timezone: 'Asia/Amman',
      sections: ['A', 'B', 'C', 'D', 'E'],
    });
  });
});

describe('GET /events/:id', () => {
  test('returns the event', async () => {
    const res = await api(`/events/${eventId}`, { userId: owner });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: eventId,
      name: 'Reads test',
      startsAt: '2027-06-20T17:00:00.000Z',
      timezone: 'Asia/Amman',
      sections: ['A', 'B', 'C', 'D', 'E'],
    });
  });

  test.each([
    ['unknown', '00000000-0000-4000-8000-0000000000ff'],
    ['malformed', 'not-a-uuid'],
  ])('%s id -> 404 EVENT_NOT_FOUND, also for /seats', async (_, id) => {
    for (const path of [`/events/${id}`, `/events/${id}/seats`]) {
      const res = await api(path, { userId: owner });
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({
        error: { code: 'EVENT_NOT_FOUND', message: 'Event not found' },
      });
    }
  });
});

describe('GET /events/:id/seats', () => {
  test('500 seats in (section, row, number) order', async () => {
    const seats = await seatStatuses(other);
    expect(seats).toHaveLength(500);
    const sorted = [...seats].sort(
      (a, b) => a.section.localeCompare(b.section) || a.row - b.row || a.number - b.number,
    );
    expect(seats.map((s) => s.seatId)).toEqual(sorted.map((s) => s.seatId));
    expect(seats[0]).toEqual({ seatId: 'A-1-1', section: 'A', row: 1, number: 1, status: 'held' });
    expect(seats.at(-1)?.seatId).toBe('E-10-10');
  });

  test('status depends on who asks; dead holds are "held" to everyone, the owner included', async () => {
    const pick = (seats: { seatId: string; status: string }[]) =>
      Object.fromEntries(seats.slice(0, 7).map((s) => [s.seatId, s.status]));
    const base = {
      'A-1-1': 'held',
      'A-1-2': 'booked',
      'A-1-3': 'held',
      'A-1-4': 'held',
      'A-1-5': 'held',
      'A-1-6': 'held',
      'A-1-7': 'free',
    };
    expect(pick(await seatStatuses(other))).toEqual(base);
    expect(pick(await seatStatuses(owner))).toEqual({ ...base, 'A-1-1': 'mine' });
    expect(pick(await seatStatuses(late))).toEqual(base);
    expect(pick(await seatStatuses(quitter))).toEqual(base);
    expect(pick(await seatStatuses(asHeader(arabic)))).toEqual({ ...base, 'A-1-5': 'mine' });
    expect(pick(await seatStatuses(latin1))).toEqual({ ...base, 'A-1-6': 'mine' });
  });
});

describe('errors', () => {
  const invalidUser = {
    error: { code: 'INVALID_REQUEST', message: 'X-User-Id header must be 1 to 50 characters' },
  };

  test('missing or empty X-User-Id -> 400', async () => {
    for (const userId of [undefined, '']) {
      const res = await api('/events', { userId });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual(invalidUser);
    }
  });

  test('X-User-Id: 50 characters pass, 51 are rejected', async () => {
    expect((await api('/events', { userId: 'a'.repeat(50) })).status).toBe(200);
    const res = await api('/events', { userId: 'a'.repeat(51) });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(invalidUser);
  });

  test('X-User-Id is counted in code points after UTF-8 decoding: 50 Arabic letters pass, 51 are rejected', async () => {
    expect((await api('/events', { userId: asHeader('ع'.repeat(50)) })).status).toBe(200);
    // a leading BOM is kept, not stripped: a BOM alone is one code point
    expect((await api('/events', { userId: asHeader('\uFEFF') })).status).toBe(200);
    const res = await api('/events', { userId: asHeader('ع'.repeat(51)) });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(invalidUser);
  });

  test('malformed JSON body -> 400 INVALID_REQUEST in our format', async () => {
    const res = await api(`/events/${eventId}/holds`, {
      method: 'POST',
      userId: owner,
      headers: { 'Content-Type': 'application/json' },
      body: '{"seatIds": [',
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('INVALID_REQUEST');
  });

  test('unknown route -> 404 NOT_FOUND in our format', async () => {
    const res = await api('/nope', { userId: owner });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Cannot GET /nope' } });
  });

  test('/health needs no X-User-Id', async () => {
    expect((await api('/health')).status).toBe(200);
  });
});
