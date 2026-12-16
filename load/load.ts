// Load script (TASK.md §7, PLAN.md §5): simulated users each GET seats, hold 1-4 random free
// seats and confirm on 201, on a fresh event, through nginx. Then database invariant checks.
// Usage: npm run load -- [--users N] [--window SECONDS]
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import pg from 'pg';

const API_URL = process.env.API_URL ?? 'http://nginx';
const TIMEOUT_MS = 30_000;

const { values } = parseArgs({
  options: {
    users: { type: 'string', default: '1000' },
    window: { type: 'string', default: '10' },
  },
});
const USERS = Number(values.users);
const WINDOW_S = Number(values.window);
if (!Number.isInteger(USERS) || USERS < 1 || !(WINDOW_S >= 0)) {
  console.error('usage: npm run load -- [--users N (>= 1)] [--window SECONDS (>= 0)]');
  process.exit(2);
}

// Appended to every user id, so a rerun never meets the previous run's rate-limit windows.
const RUN = randomUUID().slice(0, 8);
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });

type Kind = 'seats' | 'hold' | 'confirm';
const times: Record<Kind, number[]> = { seats: [], hold: [], confirm: [] };
const failures = new Map<string, number>();
let noFreeSeat = 0;
let seatsConfirmed = 0;
let firstStart: number | undefined; // when the first user wakes from its random delay

// One request. Returns the parsed body on the expected status; otherwise counts the failure under
// its label and returns undefined. Every request's time counts, failures and timeouts included.
async function call(
  kind: Kind,
  method: string,
  path: string,
  userId: string,
  expected: number,
  body?: unknown,
) {
  const start = performance.now();
  let label: string;
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: { 'X-User-Id': userId, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    times[kind].push(performance.now() - start);
    let json;
    try {
      json = JSON.parse(text);
    } catch {}
    if (res.status === expected && json !== undefined) return json;
    const html = res.headers.get('content-type')?.includes('text/html');
    label = `${res.status} ${json?.error?.code ?? (json !== undefined ? 'UNEXPECTED_STATUS' : html ? 'NGINX_HTML' : 'NON_JSON_BODY')}`;
  } catch (err) {
    times[kind].push(performance.now() - start);
    const e = err as Error & { cause?: { code?: string } };
    label =
      e.name === 'TimeoutError'
        ? `TIMEOUT (${TIMEOUT_MS / 1000} s)`
        : `NETWORK_ERROR ${e.cause?.code ?? e.message}`;
  }
  const key = `${kind} ${label}`;
  failures.set(key, (failures.get(key) ?? 0) + 1);
  return undefined;
}

async function user(i: number, eventId: string) {
  await new Promise((r) => setTimeout(r, Math.random() * WINDOW_S * 1000));
  firstStart ??= performance.now();
  const userId = `load-${i}-${RUN}`;
  const seats: { seatId: string; status: string }[] | undefined = await call(
    'seats',
    'GET',
    `/events/${eventId}/seats`,
    userId,
    200,
  );
  if (!seats) return;
  const free = seats.filter((s) => s.status === 'free').map((s) => s.seatId);
  if (free.length === 0) {
    noFreeSeat++;
    return;
  }
  // 1-4 seats, fewer if fewer are free: a partial Fisher-Yates shuffle of the free seats.
  const n = Math.min(1 + Math.floor(Math.random() * 4), free.length);
  for (let k = 0; k < n; k++) {
    const j = k + Math.floor(Math.random() * (free.length - k));
    [free[k], free[j]] = [free[j], free[k]];
  }
  const hold = await call('hold', 'POST', `/events/${eventId}/holds`, userId, 201, {
    seatIds: free.slice(0, n),
  });
  if (!hold) return;
  const booking = await call('confirm', 'POST', `/holds/${hold.holdId}/confirm`, userId, 200);
  if (booking) seatsConfirmed += booking.seatIds.length;
}

// Nearest-rank percentile.
function p95(xs: number[]) {
  if (xs.length === 0) return '-';
  const sorted = [...xs].sort((a, b) => a - b);
  return `${Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1])} ms`;
}

// Each query counts violations; anything above 0 fails the run. All run in one snapshot.
const CHECKS: [string, string][] = [
  [
    'double bookings (seat in more than one booking)',
    `SELECT count(*)::int AS n FROM (
       SELECT hs.seat_id FROM bookings b JOIN hold_seats hs ON hs.hold_id = b.hold_id
        WHERE b.event_id = $1 GROUP BY hs.seat_id HAVING count(*) > 1) x`,
  ],
  [
    'seat in more than one active hold or booking (R1)',
    `SELECT count(*)::int AS n FROM (
       SELECT hs.seat_id FROM holds h JOIN hold_seats hs ON hs.hold_id = h.id
        WHERE h.event_id = $1 AND h.status IN ('active', 'confirmed')
        GROUP BY hs.seat_id HAVING count(*) > 1) x`,
  ],
  [
    'seat points at a hold or booking whose hold_seats lacks it',
    `SELECT count(*)::int AS n FROM seats s LEFT JOIN bookings b ON b.id = s.current_booking_id
      WHERE s.event_id = $1 AND (s.current_hold_id IS NOT NULL OR s.current_booking_id IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM hold_seats hs
                         WHERE hs.event_id = s.event_id AND hs.seat_id = s.seat_id
                           AND hs.hold_id = coalesce(s.current_hold_id, b.hold_id))`,
  ],
  [
    "active hold's or booking's seat not pointing at it",
    `SELECT count(*)::int AS n FROM holds h
       JOIN hold_seats hs ON hs.hold_id = h.id
       JOIN seats s ON s.event_id = hs.event_id AND s.seat_id = hs.seat_id
       LEFT JOIN bookings b ON b.hold_id = h.id
      WHERE h.event_id = $1 AND h.status IN ('active', 'confirmed')
        AND CASE WHEN h.status = 'active' THEN s.current_hold_id IS DISTINCT FROM h.id
                 ELSE b.id IS NULL OR s.current_booking_id IS DISTINCT FROM b.id END`,
  ],
];

try {
  await fetch(`${API_URL}/health`);
} catch {
  console.error(`API not reachable at ${API_URL}. Start the stack first: docker compose up`);
  process.exit(2);
}

const eventId = randomUUID();
await db.query(
  `INSERT INTO events (id, name, starts_at, timezone)
   VALUES ($1, $2, TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman', 'Asia/Amman')`,
  [eventId, `Load test ${RUN}`],
);
await db.query(
  `INSERT INTO seats (event_id, section, row_number, seat_number)
   SELECT $1, s, r, n
   FROM unnest(ARRAY['A','B','C','D','E']) s, generate_series(1, 10) r, generate_series(1, 10) n`,
  [eventId],
);
console.log(
  `Load run ${RUN}: ${USERS} users, start window ${WINDOW_S} s, event ${eventId} (500 seats), via ${API_URL}`,
);

await Promise.all(Array.from({ length: USERS }, (_, i) => user(i, eventId)));
const runMs = performance.now() - firstStart!;

const client = await db.connect();
const results: [string, number][] = [];
let booked: number;
try {
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  for (const [name, sql] of CHECKS)
    results.push([name, (await client.query(sql, [eventId])).rows[0].n]);
  booked = (
    await client.query(
      `SELECT count(*)::int AS n FROM seats WHERE event_id = $1 AND current_booking_id IS NOT NULL`,
      [eventId],
    )
  ).rows[0].n;
  await client.query('COMMIT');
} finally {
  client.release();
  await db.end();
}

console.log(
  `\nSeats booked: ${booked} of 500 (database; confirm responses report ${seatsConfirmed})`,
);
console.log(`Double bookings: ${results[0][1]}`);
console.log('\nInvariant checks (database):');
for (const [name, n] of results) console.log(`  ${n === 0 ? 'ok  ' : 'FAIL'} ${n}  ${name}`);

console.log('\nFailed requests by error code:');
if (failures.size === 0) console.log('  none');
for (const [key, n] of [...failures].sort((a, b) => b[1] - a[1]))
  console.log(`  ${String(n).padStart(5)}  ${key}`);
console.log(`  (${noFreeSeat} users saw no free seat and sent no hold)`);

console.log('\n95th percentile response time:');
for (const kind of ['seats', 'hold', 'confirm'] as const) {
  console.log(
    `  ${kind.padEnd(8)} ${p95(times[kind]).padStart(8)}  (${times[kind].length} requests)`,
  );
}
const all = [...times.seats, ...times.hold, ...times.confirm];
console.log(`  ${'all'.padEnd(8)} ${p95(all).padStart(8)}  (${all.length} requests)`);

console.log(
  `\nTotal run time: ${(runMs / 1000).toFixed(1)} s (from the first user's start to the last user's end)`,
);

if (results.some(([, n]) => n > 0)) {
  console.error('\nFAILED: invariant violations found');
  process.exitCode = 1;
}
