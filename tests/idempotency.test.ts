import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { RUN, api, createEvent, db, waitFor } from './helpers';

let eventId: string;
const redis = new Redis(process.env.REDIS_URL!);

beforeAll(async () => {
  eventId = await createEvent('Idempotency test');
});

afterAll(async () => {
  redis.disconnect();
  await db.end();
});

// body: an object to serialize, or raw JSON text sent as is.
async function post(path: string, userId: string, body?: unknown, key?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key !== undefined) headers['Idempotency-Key'] = key;
  const res = await api(path, {
    method: 'POST',
    userId,
    headers,
    body: body === undefined || typeof body === 'string' ? body : JSON.stringify(body),
  });
  return {
    status: res.status,
    text: await res.text(),
    type: res.headers.get('content-type'),
    instance: res.headers.get('x-instance'),
  };
}

const holdPath = () => `/events/${eventId}/holds`;
const postHold = (userId: string, seatIds: unknown, key?: string) =>
  post(holdPath(), userId, { seatIds }, key);
const confirm = (holdId: string, userId: string, key?: string) =>
  post(`/holds/${holdId}/confirm`, userId, undefined, key);
const cancel = (holdId: string, userId: string) =>
  api(`/holds/${holdId}`, { method: 'DELETE', userId });

async function holdsOf(userId: string) {
  const { rows } = await db.query(
    `SELECT id, status FROM holds WHERE event_id = $1 AND user_id = $2 ORDER BY created_at`,
    [eventId, userId],
  );
  return rows;
}

async function keyRow(userId: string, key: string) {
  const { rows } = await db.query(
    `SELECT response_status, response_body AS body, created_at FROM idempotency_keys
      WHERE user_id = $1 AND key = $2`,
    [userId, key],
  );
  return rows[0];
}

type Sent = Awaited<ReturnType<typeof post>>;
function expectIdentical(a: Sent, b: Sent) {
  expect(b.status).toBe(a.status);
  expect(b.text).toBe(a.text);
  expect(b.type).toBe(a.type);
}

describe('T5: the same hold request twice with one Idempotency-Key', () => {
  test('sequential: one hold, identical responses', async () => {
    const user = `t5s-${RUN}`;
    const key = `k-t5s-${RUN}`;
    const first = await postHold(user, ['A-1-1', 'A-1-2'], key);
    const second = await postHold(user, ['A-1-1', 'A-1-2'], key);
    console.log(
      `T5 sequential: ${first.status} (${first.instance}) then ${second.status} (${second.instance}); ` +
        `bodies identical: ${first.text === second.text}\n  ${first.text}`,
    );
    expect(first.status).toBe(201);
    expectIdentical(first, second);
    const holds = await holdsOf(user);
    expect(holds).toEqual([{ id: JSON.parse(first.text).holdId, status: 'active' }]);
    const row = await keyRow(user, key);
    expect(row).toMatchObject({ response_status: 201, body: first.text });
  });

  test('concurrent: one hold, identical responses (5 pairs)', async () => {
    let claimRaces = 0;
    for (let i = 0; i < 5; i++) {
      const user = `t5c-${i}-${RUN}`;
      const key = `k-t5c-${i}-${RUN}`;
      const seats = [`A-2-${i + 1}`];
      const [a, b] = await Promise.all([postHold(user, seats, key), postHold(user, seats, key)]);
      // 2 limiter entries: both requests passed the lookup, so the claim INSERT decided.
      // 1: the second request was answered by the lookup (a replay never counts).
      const passedLookup = await redis.zcard(`rl:hold:${user}`);
      if (passedLookup === 2) claimRaces++;
      console.log(
        `T5 concurrent pair ${i}: ${a.status} (${a.instance}) + ${b.status} (${b.instance}), ` +
          `identical: ${a.text === b.text}, ` +
          `${passedLookup === 2 ? 'both passed the lookup, the claim decided' : 'second replayed from the lookup'}`,
      );
      expect(a.status).toBe(201);
      expectIdentical(a, b);
      expect(await holdsOf(user)).toHaveLength(1);
      const { rows } = await db.query(
        `SELECT count(*)::int AS n FROM hold_seats hs JOIN holds h ON h.id = hs.hold_id
          WHERE h.event_id = $1 AND h.user_id = $2`,
        [eventId, user],
      );
      expect(rows[0].n).toBe(1);
    }
    console.log(`T5 concurrent: ${claimRaces} of 5 pairs were decided by the claim INSERT`);
    // Otherwise every pair was settled by the lookup and the claim path went untested.
    expect(claimRaces).toBeGreaterThan(0);
  });

  test('concurrent, same key, different bodies: one 201, one 422, one hold', async () => {
    const user = `t5d-${RUN}`;
    const key = `k-t5d-${RUN}`;
    const seats = [['A-3-1'], ['A-3-2']];
    const responses = await Promise.all(seats.map((s) => postHold(user, s, key)));
    const statuses = responses.map((r) => r.status);
    console.log(`T5 different bodies: ${statuses.join(' + ')}`);
    expect([...statuses].sort()).toEqual([201, 422]);
    const winner = statuses.indexOf(201);
    const loser = responses[1 - winner];
    expect(JSON.parse(loser.text).error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const holdId = JSON.parse(responses[winner].text).holdId;
    expect(await holdsOf(user)).toEqual([{ id: holdId, status: 'active' }]);
    const { rows } = await db.query(
      `SELECT seat_id FROM seats WHERE event_id = $1 AND current_hold_id = $2`,
      [eventId, holdId],
    );
    expect(rows.map((r) => r.seat_id)).toEqual(seats[winner]);
  });
});

test('confirm with a key: replayed, one booking', async () => {
  const user = `conf-${RUN}`;
  const hold = await postHold(user, ['B-1-1']);
  const holdId = JSON.parse(hold.text).holdId;
  const key = `k-conf-${RUN}`;
  const first = await confirm(holdId, user, key);
  const second = await confirm(holdId, user, key);
  expect(first.status).toBe(200);
  expectIdentical(first, second);
  const { rows } = await db.query(`SELECT id FROM bookings WHERE hold_id = $1`, [holdId]);
  expect(rows).toEqual([{ id: JSON.parse(first.text).bookingId }]);
});

test('a stored 409 replays as the same 409, even after the state changed', async () => {
  const user = `s409-${RUN}`;
  const first = JSON.parse((await postHold(user, ['B-2-1'])).text).holdId;
  const key = `k-s409-${RUN}`;
  const refused = await postHold(user, ['B-2-2'], key);
  expect(refused.status).toBe(409);
  expect(JSON.parse(refused.text).error.code).toBe('ACTIVE_HOLD_EXISTS');
  // Running the request again now would succeed: the user has no active hold any more.
  expect((await cancel(first, user)).status).toBe(204);
  const replay = await postHold(user, ['B-2-2'], key);
  expectIdentical(refused, replay);
  expect(await holdsOf(user)).toEqual([{ id: first, status: 'cancelled' }]);
});

test('a stored SEAT_UNAVAILABLE keeps its "unavailable" list byte for byte', async () => {
  await postHold(`taker-${RUN}`, ['B-3-2']);
  const user = `s409b-${RUN}`;
  const key = `k-s409b-${RUN}`;
  const first = await postHold(user, ['B-3-1', 'B-3-2'], key);
  const second = await postHold(user, ['B-3-1', 'B-3-2'], key);
  expect(first.status).toBe(409);
  expect(JSON.parse(first.text).error.unavailable).toEqual(['B-3-2']);
  expectIdentical(first, second);
});

test('422 for the same key with a different body; body key order and id case do not matter', async () => {
  const user = `reuse-${RUN}`;
  const key = `k-reuse-${RUN}`;
  const path = holdPath();
  const first = await post(path, user, '{"seatIds":["C-1-1"],"note":"a"}', key);
  expect(first.status).toBe(201);
  // Same request, object keys in another order: canonical JSON makes it the same fingerprint.
  expectIdentical(first, await post(path, user, '{"note":"a","seatIds":["C-1-1"]}', key));
  // The same event id in capitals is the same request too.
  const upper = `/events/${eventId.toUpperCase()}/holds`;
  expectIdentical(first, await post(upper, user, '{"seatIds":["C-1-1"],"note":"a"}', key));
  const other = await post(path, user, '{"seatIds":["C-1-2"],"note":"a"}', key);
  expect(other.status).toBe(422);
  expect(JSON.parse(other.text).error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  // The same key on another path is a different request too.
  const holdId = JSON.parse(first.text).holdId;
  const onConfirm = await confirm(holdId, user, key);
  expect(onConfirm.status).toBe(422);
  expect(await holdsOf(user)).toEqual([{ id: holdId, status: 'active' }]);
  const { rows } = await db.query(
    `SELECT current_hold_id FROM seats WHERE event_id = $1 AND seat_id = 'C-1-2'`,
    [eventId],
  );
  expect(rows[0].current_hold_id).toBeNull();
});

test('a replay is not rate-limited', async () => {
  const user = `rl-${RUN}`;
  const key = `k-rl-${RUN}`;
  const first = await postHold(user, ['D-1-1'], key);
  expect(first.status).toBe(201);
  // 9 more fill the window (10).
  await Promise.all(Array.from({ length: 9 }, () => postHold(user, [])));
  expect((await postHold(user, ['D-1-2'])).status).toBe(429);
  const replay = await postHold(user, ['D-1-1'], key);
  expectIdentical(first, replay);
  expect(await redis.zcard(`rl:hold:${user}`)).toBe(10);
});

test('a key older than 24 h counts as unused: the request runs again', async () => {
  const user = `old-${RUN}`;
  const key = `k-old-${RUN}`;
  const first = await postHold(user, ['D-2-1'], key);
  expect(first.status).toBe(201);
  const firstId = JSON.parse(first.text).holdId;
  expect((await cancel(firstId, user)).status).toBe(204);
  await db.query(
    `UPDATE idempotency_keys SET created_at = clock_timestamp() - interval '24 hours 1 second'
      WHERE user_id = $1 AND key = $2`,
    [user, key],
  );
  // The worker releases the cancelled hold's seat (A1).
  await waitFor(async () => {
    const { rows } = await db.query(
      `SELECT current_hold_id FROM seats WHERE event_id = $1 AND seat_id = 'D-2-1'`,
      [eventId],
    );
    return rows[0].current_hold_id === null ? true : undefined;
  }, 5000);
  const again = await postHold(user, ['D-2-1'], key);
  expect(again.status).toBe(201);
  const againId = JSON.parse(again.text).holdId;
  expect(againId).not.toBe(firstId);
  expect(await holdsOf(user)).toEqual([
    { id: firstId, status: 'cancelled' },
    { id: againId, status: 'active' },
  ]);
  // The row was claimed afresh: new response, new 24 h window.
  const row = await keyRow(user, key);
  expect(row.body).toBe(again.text);
  expect(Date.now() - row.created_at.getTime()).toBeLessThan(60_000);
});

test('a 500 stores nothing: a retry with the same key runs again', async () => {
  const user = `err-${RUN}`;
  const hold = await postHold(user, ['E-1-1', 'E-1-2']);
  const holdId = JSON.parse(hold.text).holdId;
  // Break the invariant confirm asserts (every seat of the hold points at it) so it throws a 500.
  const point = (to: string | null) =>
    db.query(
      `UPDATE seats SET current_hold_id = $2, updated_at = clock_timestamp()
        WHERE event_id = $1 AND seat_id = 'E-1-2'`,
      [eventId, to],
    );
  await point(null);
  const key = `k-err-${RUN}`;
  const failed = await confirm(holdId, user, key);
  expect(failed.status).toBe(500);
  expect(JSON.parse(failed.text).error.code).toBe('INTERNAL_ERROR');
  expect(await keyRow(user, key)).toBeUndefined();
  expect(await holdsOf(user)).toEqual([{ id: holdId, status: 'active' }]);

  await point(holdId);
  const retried = await confirm(holdId, user, key);
  expect(retried.status).toBe(200);
  expect((await keyRow(user, key)).response_status).toBe(200);
});

test.each([
  ['empty', ''],
  ['256 characters', 'k'.repeat(256)],
])('400 for an Idempotency-Key that is %s; nothing held or stored', async (_, key) => {
  const user = `badkey-${key.length}-${RUN}`;
  const res = await postHold(user, ['E-2-1'], key);
  expect(res.status).toBe(400);
  expect(JSON.parse(res.text).error.code).toBe('INVALID_REQUEST');
  expect(await holdsOf(user)).toEqual([]);
  const { rows } = await db.query(`SELECT 1 FROM idempotency_keys WHERE user_id = $1`, [user]);
  expect(rows).toEqual([]);
});
