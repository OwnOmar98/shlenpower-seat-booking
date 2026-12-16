import { afterAll, beforeAll, expect, test } from 'vitest';
import { ReleaseService } from '../apps/backend/src/worker/release.service';
import { RUN, api, createEvent, db, setExpiry, waitFor } from './helpers';

let eventId: string;
// The same code the compose workers run, called in this process (PLAN.md §1).
const release = new ReleaseService(db);

beforeAll(async () => {
  eventId = await createEvent('Release test');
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

// The final state of a hold, or undefined while it is still settling (a worker hasn't released
// an expired hold yet). Throws on any mix of the two outcomes: that is the R5 violation.
async function outcome(holdId: string, seatIds: string[]) {
  const { rows: holds } = await db.query(`SELECT status, released_at FROM holds WHERE id = $1`, [
    holdId,
  ]);
  const { rows: bookings } = await db.query(`SELECT id FROM bookings WHERE hold_id = $1`, [holdId]);
  const { rows: seats } = await db.query(
    `SELECT current_hold_id, current_booking_id FROM seats WHERE event_id = $1 AND seat_id = ANY($2)`,
    [eventId, seatIds],
  );
  const { status, released_at } = holds[0];
  if (status === 'active' || (status === 'expired' && released_at === null)) return undefined;
  if (status === 'confirmed') {
    expect(bookings).toHaveLength(1);
    for (const s of seats)
      expect(s).toEqual({ current_hold_id: null, current_booking_id: bookings[0].id });
    return 'confirmed' as const;
  }
  expect(status).toBe('expired');
  expect(bookings).toEqual([]);
  for (const s of seats) expect(s).toEqual({ current_hold_id: null, current_booking_id: null });
  return 'expired' as const;
}

test('T2: confirm vs expiry, 50 runs, each ends in exactly one consistent result', async () => {
  // releasedHere: runs whose release was done by this test's releaseHold, not a compose worker.
  const split = {
    past: { confirmed: 0, expired: 0, releasedHere: 0 },
    future: { confirmed: 0, expired: 0, releasedHere: 0 },
  };
  // Future half: runs where the test's release committed before the confirm's response arrived.
  let releaseFirst = 0;
  for (let i = 0; i < 50; i++) {
    const user = `t2-${i}-${RUN}`;
    // Two seats per run: run i takes seats 2i and 2i+1 in (section, row, number) order.
    const seatIds = [2 * i, 2 * i + 1].map(
      (k) => `${'ABCDE'[Math.floor(k / 100)]}-${Math.floor((k % 100) / 10) + 1}-${(k % 10) + 1}`,
    );
    const holdId = await hold(user, seatIds);
    // Alternate halves: past offsets in [-50, -1] ms, future offsets in [0, 49] ms.
    const half = i % 2 === 0 ? 'past' : 'future';
    const offset =
      half === 'past' ? -1 - Math.floor(Math.random() * 50) : Math.floor(Math.random() * 50);
    const expiresAt = (await setExpiry(holdId, offset)).getTime();
    // The release starts about 12 ms before expiry (its own startup: timer lateness, connection,
    // lock), so in the future half it reaches the hold row around expiry. At once in the past half.
    // The compose workers race too.
    // Finish times are ms relative to expires_at: the tools and postgres containers share the
    // host clock, so Date.now() and the database's clock_timestamp() are comparable.
    const [[res, confirmAt], [released, releaseAt]] = await Promise.all([
      api(`/holds/${holdId}/confirm`, { method: 'POST', userId: user }).then(
        (r) => [r, Date.now() - expiresAt] as const,
      ),
      new Promise((r) => setTimeout(r, Math.max(0, offset - 12)))
        .then(() => release.releaseHold(holdId))
        .then((r) => [r, Date.now() - expiresAt] as const),
    ]);
    const body = await res.json();
    if (released) split[half].releasedHere++;

    // A losing confirm in the future half leaves the release to the compose workers.
    const { value: result } = await waitFor(() => outcome(holdId, seatIds), 3000);
    split[half][result]++;
    // The response agrees with the database.
    if (result === 'confirmed') {
      expect(res.status).toBe(200);
      expect(
        (await db.query(`SELECT id FROM bookings WHERE hold_id = $1`, [holdId])).rows[0].id,
      ).toBe(body.bookingId);
    } else {
      expect(res.status).toBe(409);
      expect(body.error.code).toBe('HOLD_EXPIRED');
    }
    if (half === 'past') expect(result).toBe('expired');
    if (half === 'future') {
      if (released && releaseAt < confirmAt) releaseFirst++;
      // The winner's last write before COMMIT, from the database clock: seats.updated_at for a
      // confirm, released_at for a release.
      const {
        rows: [w],
      } = await db.query(
        `SELECT (SELECT max(s.updated_at) FROM seats s JOIN hold_seats hs USING (event_id, seat_id)
                  WHERE hs.hold_id = h.id AND h.status = 'confirmed') AS confirm_write,
                h.released_at AS release_write, h.expires_at
           FROM holds h WHERE h.id = $1`,
        [holdId],
      );
      const rel = (t: Date | null) => (t ? `${t.getTime() - w.expires_at.getTime()} ms` : '-');
      console.log(
        `T2 future run ${String(i).padStart(2)}: offset ${String(offset).padStart(2)} ms, ` +
          `${releaseAt < confirmAt ? 'release' : 'confirm'} finished first; ` +
          `confirm ${res.status} at ${confirmAt} ms, release ${released ? 'released' : 'no-op'} at ${releaseAt} ms; ` +
          `${result}, winner's last DB write at ${rel(w.confirm_write ?? w.release_write)}` +
          `${result === 'expired' && !released ? ' (by a compose worker)' : ''}`,
      );
    }
  }
  console.log(
    `T2 past half (offset -50..-1 ms):  confirmed ${split.past.confirmed}, expired ${split.past.expired}, ` +
      `released by the test's releaseHold ${split.past.releasedHere} (the rest by compose workers)\n` +
      `T2 future half (offset 0..49 ms): confirmed ${split.future.confirmed}, expired ${split.future.expired}, ` +
      `released by the test's releaseHold ${split.future.releasedHere} (the rest by compose workers)\n` +
      `T2 future half: the test's release committed before the confirm's response in ${releaseFirst} of 25 runs`,
  );
  // Final state, all 50 holds at once: every hold is confirmed+booked or expired+released.
  const { rows } = await db.query(
    `SELECT h.status, (h.released_at IS NOT NULL) AS released, count(DISTINCT b.id)::int AS bookings,
            count(*) FILTER (WHERE s.current_hold_id = h.id)::int AS seats_on_hold,
            count(*) FILTER (WHERE s.current_booking_id = b.id)::int AS seats_on_booking,
            count(DISTINCT h.id)::int AS holds
       FROM holds h
       JOIN hold_seats hs ON hs.hold_id = h.id
       JOIN seats s ON s.event_id = hs.event_id AND s.seat_id = hs.seat_id
       LEFT JOIN bookings b ON b.hold_id = h.id
      WHERE h.event_id = $1 AND h.user_id LIKE 't2-%'
      GROUP BY h.status, released`,
    [eventId],
  );
  console.log('T2 final state:', JSON.stringify(rows));
  const total = rows.reduce((n, r) => n + r.holds, 0);
  expect(total).toBe(50);
  for (const r of rows) {
    if (r.status === 'confirmed') {
      expect(r).toMatchObject({
        released: false,
        bookings: r.holds,
        seats_on_hold: 0,
        seats_on_booking: 2 * r.holds,
      });
    } else {
      expect(r).toMatchObject({
        status: 'expired',
        released: true,
        bookings: 0,
        seats_on_hold: 0,
        seats_on_booking: 0,
      });
    }
  }
});

// Checks that both compose workers together release every hold and free every seat. It can't show
// that each hold was released only once: a second release would just rewrite released_at. That is
// shown by the worker logs (each id once in "released hold <id>"), and T3 (step 6) tests it
// through offers.
test('100 holds cancelled at once: every one released, seats free, within a few seconds', async () => {
  const users = Array.from({ length: 100 }, (_, i) => `race-${i}-${RUN}`);
  const holds = await Promise.all(
    users.map((u, i) => hold(u, [`E-${Math.floor(i / 10) + 1}-${(i % 10) + 1}`])),
  );
  const responses = await Promise.all(
    holds.map((h, i) => api(`/holds/${h}`, { method: 'DELETE', userId: users[i] })),
  );
  expect(responses.map((r) => r.status)).toEqual(holds.map(() => 204));
  const { ms } = await waitFor(async () => {
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM holds WHERE id = ANY($1) AND released_at IS NOT NULL`,
      [holds],
    );
    return rows[0].n === 100 ? true : undefined;
  }, 5000);
  console.log(
    `race: 100 cancelled holds released in ${ms} ms; hold ids start with ${holds.slice(0, 3).join(', ')}`,
  );
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM seats WHERE event_id = $1 AND section = 'E'
        AND (current_hold_id IS NOT NULL OR current_booking_id IS NOT NULL)`,
    [eventId],
  );
  expect(rows[0].n).toBe(0);
});
