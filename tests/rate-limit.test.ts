import Redis from 'ioredis';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { RUN, api, createEvent, db } from './helpers';

let eventId: string;
const redis = new Redis(process.env.REDIS_URL!);

beforeAll(async () => {
  eventId = await createEvent('Rate limit test');
});

afterAll(async () => {
  redis.disconnect();
  await db.end();
});

function postHold(userId: string, seatIds: unknown) {
  return api(`/events/${eventId}/holds`, {
    method: 'POST',
    userId,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seatIds }),
  });
}

async function outcome(res: Response) {
  const body = await res.json();
  return {
    status: res.status,
    code: res.status === 201 ? 201 : body.error.code,
    retryAfter: res.headers.get('retry-after'),
    instance: res.headers.get('x-instance'),
  };
}

test('T4: 15 hold requests from one user within a minute; exactly 10 get through', async () => {
  const user = `t4-${RUN}`;
  // Different seats, so the non-429s are 1 hold + 9 ACTIVE_HOLD_EXISTS (R2), never SEAT_UNAVAILABLE.
  const seat = (i: number) => `A-${Math.floor(i / 10) + 1}-${(i % 10) + 1}`;
  const results = await Promise.all(
    Array.from({ length: 15 }, (_, i) => postHold(user, [seat(i)]).then(outcome)),
  );
  const count = (code: unknown) => results.filter((r) => r.code === code).length;
  const limited = results.filter((r) => r.status === 429);
  const instances = [...new Set(results.map((r) => r.instance))].sort();
  console.log(
    `T4: ${count(201)} x 201, ${count('ACTIVE_HOLD_EXISTS')} x 409 ACTIVE_HOLD_EXISTS, ` +
      `${limited.length} x 429 RATE_LIMITED, Retry-After: [${limited.map((r) => r.retryAfter).join(', ')}], ` +
      `instances: ${instances.join(', ')}`,
  );

  expect(results.filter((r) => r.status !== 429)).toHaveLength(10);
  expect(limited).toHaveLength(5);
  expect(count(201)).toBe(1);
  expect(count('ACTIVE_HOLD_EXISTS')).toBe(9);
  for (const r of limited) {
    expect(r.code).toBe('RATE_LIMITED');
    expect(r.retryAfter).toMatch(/^\d+$/);
    expect(Number(r.retryAfter)).toBeGreaterThanOrEqual(1);
    expect(Number(r.retryAfter)).toBeLessThanOrEqual(60);
  }
  expect(instances).toEqual(['api1', 'api2']);

  // One hold in the DB (R2 held under the burst).
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM holds WHERE event_id = $1 AND user_id = $2`,
    [eventId, user],
  );
  expect(rows[0].n).toBe(1);

  // Redis: exactly the 10 admitted requests, each a unique "{ms}:{uuid}" member scored with its
  // ms; the 429s were not added. The key expires within the window.
  const key = `rl:hold:${user}`;
  const entries = await redis.zrange(key, 0, -1, 'WITHSCORES');
  const members = entries.filter((_, i) => i % 2 === 0);
  const scores = entries.filter((_, i) => i % 2 === 1);
  console.log(`T4: ${key} has ${members.length} members, PTTL ${await redis.pttl(key)} ms`);
  expect(members).toHaveLength(10);
  members.forEach((m, i) => {
    expect(m).toMatch(/^\d+:[0-9a-f-]{36}$/);
    expect(m.split(':')[0]).toBe(scores[i]);
  });
  const pttl = await redis.pttl(key);
  expect(pttl).toBeGreaterThan(0);
  expect(pttl).toBeLessThanOrEqual(60_000);
});

test('another user is not affected by a limited user', async () => {
  const limited = `full-${RUN}`;
  await Promise.all(Array.from({ length: 10 }, () => postHold(limited, [])));
  expect((await postHold(limited, ['B-1-1'])).status).toBe(429);
  const other = `other-${RUN}`;
  const res = await postHold(other, ['B-1-2']);
  expect(res.status).toBe(201);
  expect(await redis.zcard(`rl:hold:${other}`)).toBe(1);
});

// A9: the limiter runs before validation, so requests that end in 400 use up the window too.
// The 2 s pause checks the Retry-After formula: T4's requests all land in the same few ms, so
// there every value is 60.
test('requests that end in 400 count toward the limit; Retry-After counts down', async () => {
  const user = `bad-${RUN}`;
  const bad = await Promise.all(Array.from({ length: 10 }, () => postHold(user, [])));
  expect(bad.map((r) => r.status)).toEqual(Array(10).fill(400));
  await new Promise((r) => setTimeout(r, 2000));
  const res = await postHold(user, ['C-1-1']);
  expect(res.status).toBe(429);
  expect((await res.json()).error.code).toBe('RATE_LIMITED');
  const retryAfter = res.headers.get('retry-after');
  console.log(`A9: 11th request 2 s after 10 x 400: 429, Retry-After ${retryAfter}`);
  expect(['57', '58']).toContain(retryAfter);
  expect(await redis.zcard(`rl:hold:${user}`)).toBe(10);
});
