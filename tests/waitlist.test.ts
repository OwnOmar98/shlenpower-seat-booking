import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { RUN, api, createEvent, db } from './helpers';

let eventId: string;

beforeAll(async () => {
  eventId = await createEvent('Waitlist test');
});

afterAll(() => db.end());

const join = (userId: string, body: unknown, event = eventId) =>
  api(`/events/${event}/waitlist`, {
    method: 'POST',
    userId,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const leave = (entryId: string, userId: string) =>
  api(`/waitlist/${entryId}`, { method: 'DELETE', userId });

async function joined(userId: string, section: string, count: number, event = eventId) {
  const res = await join(userId, { section, count }, event);
  expect(res.status).toBe(201);
  return res.json();
}

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect((await res.json()).error.code).toBe(code);
}

async function entryRow(entryId: string) {
  const { rows } = await db.query(
    `SELECT user_id, section, requested_seat_count, status, offered_at, cancelled_at
       FROM waitlist_entries WHERE id = $1`,
    [entryId],
  );
  return rows[0];
}

const positionsOf = async (userIds: string[]) =>
  Promise.all(
    userIds.map(async (userId) => {
      const me = await api('/me', { userId }).then((r) => r.json());
      return me.waitlist.map((e: { position: number | null }) => e.position);
    }),
  );

describe('join', () => {
  test('201: entry with position 1 in an empty section; stored as waiting', async () => {
    const user = `joiner-${RUN}`;
    const body = await joined(user, 'A', 3);
    expect(body).toEqual({
      entryId: expect.any(String),
      section: 'A',
      count: 3,
      status: 'waiting',
      position: 1,
    });
    expect(await entryRow(body.entryId)).toMatchObject({
      user_id: user,
      section: 'A',
      requested_seat_count: 3,
      status: 'waiting',
    });
  });

  test('positions follow join order per section; a cancel moves later entries up', async () => {
    const users = [1, 2, 3].map((i) => `queue${i}-${RUN}`);
    const positions = [];
    for (const user of users) positions.push((await joined(user, 'B', 2)).position);
    expect(positions).toEqual([1, 2, 3]);
    // Another section has its own queue.
    expect((await joined(users[2], 'C', 1)).position).toBe(1);

    const second = (await api('/me', { userId: users[1] }).then((r) => r.json())).waitlist[0];
    expect((await leave(second.entryId, users[1])).status).toBe(204);
    // queue3 is now 2nd in B (and still 1st in C); a newcomer joins B as 3rd.
    expect((await joined(`queue4-${RUN}`, 'B', 1)).position).toBe(3);
    expect(await positionsOf(users)).toEqual([[1], [null], [2, 1]]);
  });

  // Joins to one section are serialized by the section's advisory lock, so each one counts every
  // earlier join (section E: no other test in this file uses it). Half send the event id in
  // capitals: the lock key must be built from the parsed uuid, not the raw path text.
  test('20 concurrent joins to one section, half with the id in capitals, get exactly positions 1..20, as GET /me shows', async () => {
    const users = Array.from({ length: 20 }, (_, i) => `rush${i}-${RUN}`);
    const bodies = await Promise.all(
      users.map((user, i) => joined(user, 'E', 1, i % 2 ? eventId.toUpperCase() : eventId)),
    );
    const positions = bodies.map((b) => b.position);
    console.log(`concurrent joins: positions in response order ${positions.join(',')}`);
    expect([...positions].sort((a, b) => a - b)).toEqual(users.map((_, i) => i + 1));
    expect((await positionsOf(users)).map(([p]) => p)).toEqual(positions);
  });

  // A27: matching runs only on release, so free seats and a waiting entry can coexist.
  test('joining does not trigger matching: the entry stays waiting with no offer', async () => {
    const { entryId } = await joined(`patient-${RUN}`, 'D', 2);
    await new Promise((r) => setTimeout(r, 1500)); // three worker poll intervals
    expect((await entryRow(entryId)).status).toBe('waiting');
    const { rows } = await db.query('SELECT 1 FROM holds WHERE waitlist_entry_id = $1', [entryId]);
    expect(rows).toEqual([]);
  });

  test('409 ALREADY_ON_WAITLIST: a second waiting entry in the same section', async () => {
    const user = `eager-${RUN}`;
    await joined(user, 'C', 2);
    await expectError(await join(user, { section: 'C', count: 4 }), 409, 'ALREADY_ON_WAITLIST');
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM waitlist_entries
        WHERE event_id = $1 AND user_id = $2 AND section = 'C'`,
      [eventId, user],
    );
    expect(rows[0].n).toBe(1);
    // Another section is fine.
    await joined(user, 'D', 2);
  });

  test('after a cancel the user can join the same section again', async () => {
    const user = `returner-${RUN}`;
    const first = await joined(user, 'A', 1);
    expect((await leave(first.entryId, user)).status).toBe(204);
    const second = await joined(user, 'A', 1);
    expect(second.entryId).not.toBe(first.entryId);
  });

  test.each([
    ['no body', undefined],
    ['section missing', { count: 2 }],
    ['count missing', { section: 'A' }],
    ['unknown section', { section: 'F', count: 2 }],
    ['lower-case section', { section: 'a', count: 2 }],
    ['section not a string', { section: 1, count: 2 }],
    ['count 0', { section: 'A', count: 0 }],
    ['count 7', { section: 'A', count: 7 }],
    ['count not whole', { section: 'A', count: 2.5 }],
    ['count as a string', { section: 'A', count: '2' }],
  ])('400 INVALID_REQUEST: %s; nothing stored', async (_, body) => {
    const user = `sloppy-${RUN}`;
    await expectError(await join(user, body), 400, 'INVALID_REQUEST');
    const { rows } = await db.query('SELECT 1 FROM waitlist_entries WHERE user_id = $1', [user]);
    expect(rows).toEqual([]);
  });

  test.each([
    ['event id not a uuid', 'nope'],
    ['unknown event', randomUUID()],
  ])('404 EVENT_NOT_FOUND: %s', async (_, event) => {
    await expectError(
      await join(`lost-${RUN}`, { section: 'A', count: 1 }, event),
      404,
      'EVENT_NOT_FOUND',
    );
  });
});

describe('cancel', () => {
  test('204: entry cancelled', async () => {
    const user = `leaver-${RUN}`;
    const { entryId } = await joined(user, 'A', 2);
    const res = await leave(entryId, user);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(await entryRow(entryId)).toMatchObject({
      status: 'cancelled',
      cancelled_at: expect.any(Date),
    });
  });

  test('204 again when already cancelled; cancelled_at unchanged', async () => {
    const user = `twice-${RUN}`;
    const { entryId } = await joined(user, 'B', 1);
    expect((await leave(entryId, user)).status).toBe(204);
    const first = (await entryRow(entryId)).cancelled_at;
    expect((await leave(entryId, user)).status).toBe(204);
    expect((await entryRow(entryId)).cancelled_at).toEqual(first);
  });

  // Setup by SQL for now: the real offer comes from the worker's release (step 6, part 2).
  test('409 WAITLIST_ENTRY_OFFERED: an offered entry stays offered', async () => {
    const user = `offered-${RUN}`;
    const { entryId } = await joined(user, 'D', 2);
    await db.query(
      `UPDATE waitlist_entries SET status = 'offered', offered_at = clock_timestamp() WHERE id = $1`,
      [entryId],
    );
    await expectError(await leave(entryId, user), 409, 'WAITLIST_ENTRY_OFFERED');
    expect(await entryRow(entryId)).toMatchObject({ status: 'offered', cancelled_at: null });
  });

  test("404 WAITLIST_ENTRY_NOT_FOUND: someone else's entry; it stays waiting", async () => {
    const { entryId } = await joined(`owner-${RUN}`, 'C', 1);
    await expectError(await leave(entryId, `vandal-${RUN}`), 404, 'WAITLIST_ENTRY_NOT_FOUND');
    expect((await entryRow(entryId)).status).toBe('waiting');
  });

  test.each([
    ['unknown entry id', randomUUID()],
    ['entry id not a uuid', 'nope'],
  ])('404 WAITLIST_ENTRY_NOT_FOUND: %s', async (_, entryId) => {
    await expectError(await leave(entryId, `nobody-${RUN}`), 404, 'WAITLIST_ENTRY_NOT_FOUND');
  });
});
