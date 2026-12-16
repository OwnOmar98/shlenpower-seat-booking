# Event Seat Booking Service

A seat booking backend (NestJS, PostgreSQL, Redis), background workers and a Next.js page for one event, built as a take-home task.

The task brief is not included in this repository. The agreed design, with every transaction step by step and the full list of assumptions, is in [PLAN.md](PLAN.md). The design write-up (double booking, scale, monitoring, a rejected approach) is in [DESIGN.md](DESIGN.md).

## Run

You need Docker with Compose v2. Ports 8080 and 3000 must be free on the host; Postgres and Redis publish no ports, so a local Redis on 6379 doesn't clash. Node and npm are only needed for the `npm` shortcuts below; each one is a `docker compose run` command (in `package.json`) that you can also run directly.

```sh
docker compose up
```

This builds the images and starts Postgres, Redis, the migrations and the seed (a one-shot `migrate` service), two API instances, two workers, nginx and the page.

- API (nginx in front of two instances, round robin): http://localhost:8080. `GET /health` needs no X-User-Id and reports Postgres and Redis; every response has an `X-Instance` header naming the instance that answered.
- Web page: http://localhost:3000
- The seed creates one event, "Summer Concert", 20 June 2027 at 20:00 Asia/Amman (17:00 UTC), 500 free seats, with the fixed id `00000000-0000-4000-8000-000000000001`. `GET /events` lists it (and every event the tests create).

Tests and the load script run in a `tools` container on the compose network, against the running stack:

```sh
npm test
npm run load
```

Each test file and each load run creates its own event and leaves it in the database afterwards, so a failed run can still be inspected; the seeded event is never touched by them. User ids and idempotency keys get a random suffix per run, so both can be rerun at once (the rate limit and the 24 h keys don't carry over).

To reset everything (data, migrations and seed), run `docker compose down -v && docker compose up -d`.

To look at the data: `docker compose exec postgres psql -U postgres` and `docker compose exec redis redis-cli`.

## Tests

`npm test` runs 13 files, 105 tests, in about 10 s once the image is built. They use the real Postgres and Redis of the stack (no mocks), send business requests through nginx to both API instances, and assert on database state, not only on responses. Race tests print who won each race.

| File                     | What it proves                                                                                                                                                                                                                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `holds.test.ts`          | **T1**: 200 users hold the same seat at once through both instances; exactly one 201, 199 × 409 SEAT_UNAVAILABLE. Also all or nothing (R3, every taken seat listed), the 400s, ACTIVE_HOLD_EXISTS (10 concurrent requests by one user give one hold), and holding again after one's own hold expired. |
| `release.test.ts`        | **T2**: 50 runs of confirm against the expiry worker, with the expiry between 50 ms in the past and 50 ms in the future; each run ends either booked or released, never both or neither. Also 100 holds cancelled at once are all released within a few seconds.                                      |
| `release-pause.test.ts`  | R5 in the other order (see below), a waitlist cancel racing an offer (it waits, then gets 409 WAITLIST_ENTRY_OFFERED), and no deadlock when a release reaches a user whose own hold request waits on its seats.                                                                                       |
| `t3.test.ts`             | **T3**: the release throws after its first offer write, then runs again (throw variant), and a real worker process is killed with SIGKILL at the same point (kill variant). No seat offered twice, no entry offered twice, and nothing of the release is visible right after the crash.               |
| `rate-limit.test.ts`     | **T4**: 15 hold requests by one user through both instances; 10 get through, 5 get 429 with Retry-After. Also another user is unaffected, requests that end in 400 count, and Retry-After counts down (58 after a 2 s wait).                                                                          |
| `idempotency.test.ts`    | **T5**: the same hold request twice with one key, one after the other and at the same moment; one hold, identical status and body. Also 422 for a different body, confirm replays, a stored 409 replays as 409 byte for byte, keys expire after 24 h, a 500 stores nothing, a replay isn't limited.   |
| `confirm-cancel.test.ts` | Every confirm and cancel outcome (200/204, 404 for someone else's hold, 409 HOLD_EXPIRED / HOLD_NOT_ACTIVE); a cancelled hold's seats are released by a worker.                                                                                                                                       |
| `waitlist.test.ts`       | Join and cancel: positions in join order, 20 concurrent joins get exactly 1..20 (half with the event id in capitals), joining doesn't trigger matching, ALREADY_ON_WAITLIST, the cancel rules.                                                                                                        |
| `offers.test.ts`         | R7: the seat picker (adjacent seats in the lowest row, otherwise the first free ones), entries that don't fit or whose user has a hold are skipped, cancelled entries are never offered, an offer shows in GET /me and can be confirmed.                                                              |
| `poison.test.ts`         | A hold whose release always fails is tried 3 times by a worker, then skipped (A25).                                                                                                                                                                                                                   |
| `me.test.ts`             | GET /me: active hold, bookings, waitlist positions.                                                                                                                                                                                                                                                   |
| `reads.test.ts`          | Event and seat reads, seat status per user, the error format, X-User-Id length in code points (50 Arabic letters pass, 51 fail).                                                                                                                                                                      |
| `smoke.test.ts`          | `/health` through nginx reaches both instances, each with Postgres and Redis up.                                                                                                                                                                                                                      |

Two notes on how the evidence works:

- **R5 evidence.** T2's runs race the confirm against the expiry clock, so in its timing runs the release practically never takes the hold row lock first. The direct evidence of that order is the deterministic test in `release-pause.test.ts`: the release holds the expired hold's lock and pauses in a hook while the confirm is sent; the confirm waits on the lock and gets 409 HOLD_EXPIRED.
- **T3 SIGKILL rig.** A spawned worker needs about 600 ms to boot, longer than the 500 ms poll, so the compose workers would always win. The test briefly holds `FOR SHARE` on the hold row, so the compose workers' `SKIP LOCKED` claim skips it, until the spawned child (the same worker code, with a fault hook) is queued behind it. The gate only decides who claims the hold; the crash and the recovery by the compose workers are real.

## Load script

`npm run load` starts 1,000 simulated users at random times within 10 s, on a fresh event. Each one reads the seats, holds 1 to 4 random free seats and confirms if the hold succeeds. It prints the seats booked and four invariant checks, all from the database, failed requests by error code, p95 per request type, and the total time, and exits 1 if any check fails. `npm run load -- --users N --window SECONDS` changes the defaults.

Two runs on a freshly reset stack (`docker compose down -v && docker compose up -d`), one straight after the other:

Cold (the first run after the APIs started):

```text
Load run 52b95048: 1000 users, start window 10 s, event 1bb320ac-7b10-4dec-b855-4eadb42bb768 (500 seats), via http://nginx

Seats booked: 500 of 500 (database; confirm responses report 500)
Double bookings: 0

Invariant checks (database):
  ok   0  double bookings (seat in more than one booking)
  ok   0  seat in more than one active hold or booking (R1)
  ok   0  seat points at a hold or booking whose hold_seats lacks it
  ok   0  active hold's or booking's seat not pointing at it

Failed requests by error code:
     50  hold 409 SEAT_UNAVAILABLE
  (729 users saw no free seat and sent no hold)

95th percentile response time:
  seats       34 ms  (1000 requests)
  hold       148 ms  (271 requests)
  confirm    118 ms  (221 requests)
  all         95 ms  (1492 requests)

Total run time: 10.0 s (from the first user's start to the last user's end)
```

Warm (straight after):

```text
Load run 555bfc17: 1000 users, start window 10 s, event 08575c62-e35d-4153-b43a-63c1861471be (500 seats), via http://nginx

Seats booked: 500 of 500 (database; confirm responses report 500)
Double bookings: 0

Invariant checks (database):
  ok   0  double bookings (seat in more than one booking)
  ok   0  seat in more than one active hold or booking (R1)
  ok   0  seat points at a hold or booking whose hold_seats lacks it
  ok   0  active hold's or booking's seat not pointing at it

Failed requests by error code:
     51  hold 409 SEAT_UNAVAILABLE
  (749 users saw no free seat and sent no hold)

95th percentile response time:
  seats       35 ms  (1000 requests)
  hold       113 ms  (251 requests)
  confirm    111 ms  (200 requests)
  all         85 ms  (1451 requests)

Total run time: 10.0 s (from the first user's start to the last user's end)
```

How to read it:

- Every run so far booked 500 of 500 seats with 0 double bookings. The 500 seats sell out within the 10 s window, so most later users see no free seat (A50), and the only failures are 409 SEAT_UNAVAILABLE: a user picked seats from a seat list that someone else took before the hold arrived.
- **Cold against warm.** The first run after the APIs start is slower: each API opens its Postgres pool lazily and Node isn't warmed up. Slower responses also mean older seat lists, so more 409s. Earlier pairs of runs during the build showed it clearly: p95 (all requests) 349 ms cold against 69 ms warm in one pair, 770 ms against 32 ms in another. In the pair above the gap was small (95 against 85 ms) and the 409 counts were the same, so the size of the cold penalty varies from run to run. The fix at scale (warm the pool at startup) is in DESIGN.md.
- p95 is measured by the client, in one Node process that also parses a 500-seat response for every user (A51), so it includes the load generator's own work.

## Web page

One page at http://localhost:3000 (`apps/web`). It calls the API through a Next.js rewrite (`/api/*` → nginx), so the browser sees one origin and no CORS is needed.

Live updates use polling: seats and GET /me once a second. Why polling: it meets "within 2 seconds" with no extra moving parts. Server-sent events or websockets would need the API instances to learn about every seat change (Postgres LISTEN/NOTIFY or Redis pub/sub) and a long-lived connection through nginx's round robin. The cost is one 500-seat response per open page per second, which is fine for one event's page but not for a big on-sale (see DESIGN.md).

- Changing the name switches the user: there are no accounts, X-User-Id is the identity. The old name's hold stays until it expires.
- Names are case-sensitive: "Ali" and "ali" are different users.
- In Arabic the seat grid mirrors on purpose, with the rest of the layout (seat 1 of a row is on the right).
- Each hold is 1-6 seats and a user has one active hold at a time (R2), but there is no limit on a user's total bookings; the brief sets none. A real site would usually cap tickets per person.
- Waitlist offers are made only when a seat in that section is released (R7, A27), so an offer arrives within about half a second of a cancel, or when a hold's 10 minutes end.
- The page offers a waitlist join only for a section with fewer than 6 free seats, and only for more seats than it has free (A63). This rule is in the page; the API doesn't enforce it and accepts any valid join.

### Trying the waitlist from the page

The waitlist needs a section with fewer than 6 free seats. This loop books 98 seats of section C of the seeded event (17 names, each holds up to 6 seats and confirms) and prints the 2 left free:

```sh
E=00000000-0000-4000-8000-000000000001 S=C
for r in $(seq 1 10); do for n in $(seq 1 10); do echo "$S-$r-$n"; done; done | head -98 | xargs -n 6 |
  while read -r batch; do
    u="filler-${batch%% *}" ids=$(printf '"%s",' $batch)
    hold=$(curl -s -H "X-User-Id: $u" -H 'Content-Type: application/json' \
      -d "{\"seatIds\":[${ids%,}]}" localhost:8080/events/$E/holds)
    id=$(echo "$hold" | sed -n 's/.*"holdId":"\([^"]*\)".*/\1/p')
    [ -n "$id" ] || { echo "$u: hold failed: $hold"; continue; }
    curl -s -o /dev/null -w "$u: $batch -> %{http_code}\n" -X POST -H "X-User-Id: $u" localhost:8080/holds/$id/confirm
  done
curl -s -H 'X-User-Id: check' localhost:8080/events/$E/seats |
  grep -o "\"seatId\":\"$S-[0-9-]*\",\"section\":\"$S\",\"row\":[0-9]*,\"number\":[0-9]*,\"status\":\"free\"" | cut -d'"' -f4
```

Then, in the page: as one name, hold C-10-9 and C-10-10, so section C has no free seats. Switch to a second name and join the waitlist for section C with 1 or 2 seats (with 0 free, every count is offered). Switch back to the first name and cancel the hold: the 2 released seats go to the second name as an offer within about half a second. (Joining while the 2 seats are still free only offers 3 to 6 seats, which 2 released seats can't fill.) `docker compose down -v && docker compose up -d` resets the seeded event.

## Assumptions

The important ones, grouped by topic. The A-numbers refer to the full list in [PLAN.md §8](PLAN.md#8-assumptions-go-into-the-readme), which has every assumption (A1-A63).

**Holds and time**

- A cancel ends the hold at once; a worker releases its seats, waitlist first, within the 500 ms poll. Until then they show as "held" (A1). This is how the brief's "released at once" (R6) fits with "released seats go to the waitlist first" (R7).
- A hold is dead from the instant of `expires_at` (confirm is refused from then on); its seats are released within one poll (A2). A seat of a dead hold that isn't released yet is not free to the public: it goes to the waitlist first (A3).
- Cancelling a hold that is past expiry but not yet processed gives 409 HOLD_NOT_ACTIVE (A19).
- A hold may span sections; on release each section is matched separately, in alphabetical order (A20).
- Two concurrent hold requests by one user for the same seat: the second gets SEAT_UNAVAILABLE; for different seats, ACTIVE_HOLD_EXISTS (A41).
- The hold response lists seats in request order (A26); the confirm response and GET /me in seat order, because the database keeps no request order (A42).

**Waitlist**

- Joining doesn't trigger matching; matching runs only when seats in that section are released. So a section can have free seats and waiting entries at the same time, until its next release (A27).
- On release, waiting entries are tried in join order and any that don't fit are skipped, so a large group can be starved; that follows from the brief's own rule (A4). "Fits" counts all free seats in the section, not only the released ones (A5).
- Offer seats: the lowest row with enough adjacent seats, lowest numbers first; otherwise the first free seats in seat order (A24).
- A waitlisted user who already has an active hold (or whose hold row is locked at that moment) is skipped and stays waiting (A6).
- An entry stays `offered` after its offer expires or is confirmed and never gets a second offer; the user may join again. An offered entry can't be cancelled (409 WAITLIST_ENTRY_OFFERED, a new code); the user cancels the offer hold instead (A7, A47).
- Position is 1-based among the section's waiting entries in join order, and null once offered or cancelled (A17).

**Rate limit**

- T4's "accepted" means "not 429": 10 non-429 responses and 5 × 429 (A8).
- Every POST /holds that passes the X-User-Id check counts, including those that end in 400 or 409; idempotent replays and 429s don't (A9). The limit is per user across all events; Retry-After is the whole seconds until the oldest counted request leaves the 60 s window, at least 1 (A43).
- Redis down or not answering within 1 s: POST /holds gets 503 SERVICE_UNAVAILABLE (a new code; fail closed, so R8 never silently stops holding), and everything else keeps working (A21, A44). A request that timed out on Redis may still be counted once Redis catches up, although it got a 503 (A44).
- Two concurrent first-time requests with the same idempotency key both pass the limiter (2 slots used); only one executes (A22).

**Idempotency**

- A key is scoped to the user; the fingerprint is the method, the path and the body with sorted keys (seat order matters). The 24 h run from the first request; older keys count as unused (A11).
- 404 and 409 answers decided inside the business transaction are stored and replayed; 400s, EVENT_NOT_FOUND, 429s and 500s are not (A10, A40). A 500 stores nothing, so a retry runs again.
- "Identical responses" means the same status and body; `X-Instance` may differ (A23).
- A replay is sent through Nest's exception filter, the only way in Nest to answer with a stored 4xx status; it is not an error.
- The key is used exactly as sent, 1-255 characters; an empty key is 400 (A45).

**Identity, errors and the page**

- X-User-Id is decoded from its bytes as UTF-8 and must be 1-50 code points, so a 50-letter Arabic name is accepted (A13). Someone else's hold or waitlist entry is 404, as if it didn't exist (A12).
- New error codes: EVENT_NOT_FOUND (404, also for an event id that isn't a UUID), SERVICE_UNAVAILABLE (503), WAITLIST_ENTRY_NOT_FOUND (404) and WAITLIST_ENTRY_OFFERED (409) (A14, A21, A33, A47). Errors Nest raises itself use the same format (A32); nginx's own errors (502, 504, a malformed URL) are nginx HTML (A38). SEAT_UNAVAILABLE puts `unavailable` inside the error object (A39).
- GET /me has no event in its path, so it covers all of the user's events. Its three reads share one REPEATABLE READ snapshot; without it, a confirm committing between them would show the same seats as both held and booked (A46).
- The page polls the seats and GET /me once a second (A55), uses the seeded event id as a constant (A16), sends no Idempotency-Key and stops double clicks by disabling buttons (A54), and runs its countdowns on the browser clock without correcting for skew (A53).
- The page offers a waitlist join only where holding directly can't serve it (A63); the API accepts any valid join.

**Load script**

- 1,000 users start within 10 s (inside the brief's "within the same minute", and keeps contention high), on a fresh event each run (A18). Each user tries once and doesn't retry after a 409 (A49); a user who sees fewer free seats than its count holds all of them, and one who sees none sends no hold (A50).
- Any response other than the expected status is a failed request, 409 SEAT_UNAVAILABLE included. p95 is nearest-rank over all requests of a type, timeouts (30 s) included (A51, A52).

## Skipped

Web page (time-boxed to 2 hours):

- No automated tests for the page itself; it is checked by hand in a browser.
- No Idempotency-Key from the page (double clicks are stopped by disabled buttons instead), and no correction for clock skew between the browser and the server.
- The Hold button stays enabled during a 429 wait; the message counts down the Retry-After seconds instead.
- The event time in brackets shows only the event's local time, as in the brief's example, even when its date differs from the viewer's.
- The waitlist is one form with a section dropdown rather than a button per section.
- Simple styling with a basic narrow-screen layout; no accessibility audit beyond native buttons, labels, `aria-pressed` / `aria-label` on seats and a visible focus outline.

Backend and delivery:

- Payments, emails, real accounts and login, and cloud deployment: out of scope in the brief. X-User-Id is the identity, so anyone can act as any name.
- No queue library. The brief suggests BullMQ; the background work here is "release this hold and make its offers", and its state already lives in the holds table. A sweeper that claims holds with `SKIP LOCKED` does that work in the same transaction as the state change, so a crash rolls both back together; a queue would be a second record of the same work to keep in step.
- No cap on a user's total bookings: the brief sets none (only 1-6 seats per hold and one active hold).
- No metrics, structured logs or tracing; DESIGN.md lists what to monitor.
- No CI.

## What I'd do next with more time

Each item is the limit today, then the change.

**Live updates and the page**

- The page polls GET /events/:id/seats (all 500 seats) and GET /me every second per open tab. Next: push instead of poll. The API instances subscribe to seat changes (Postgres LISTEN/NOTIFY from the transactions that change seats, or Redis pub/sub) and stream them to the page over server-sent events, through nginx with buffering off. Send changes only (seat id and new status), with a full reload on reconnect. A cheap first step: a `?since=` parameter on seats.updated_at, so a poll returns only changed seats.
- GET /me per second per tab costs the same. Next: it rides the same event stream; a user's hold, offer and bookings change only on their own events.
- The page sends no Idempotency-Key, so a POST that times out can't be retried safely, and POSTs have no client timeout. Next: a key per user action, reused on retry, then a timeout on POSTs too.
- Countdowns use the browser clock (A53). Next: correct for skew with the server's Date header or a server time field.
- The waitlist join rule (fewer than 6 free seats, count above the free seats) is in the page only; the API accepts any join (A27, A63). Next: enforce it in the API, or make an offer at once on join when seats fit.
- The Hold button stays enabled during a 429 wait. Next: disable it until Retry-After has passed.
- The event time in brackets has no date when the event's date differs from the viewer's. Next: add the date in that case.
- No automated tests for the page. Next: a few Playwright flows (hold, confirm, offer, Arabic).
- No accessibility audit beyond native controls and labels. Next: an automated audit (axe) and a screen reader pass over the seat grid.

**Identity and limits**

- X-User-Id is the identity, with no authentication: anyone can act as any name (as the brief defines). Next: real sign-in, with the user id taken from a verified session or token.
- No cap on a user's total bookings for an event. Next: a per-person cap, checked in the hold transaction.
- The rate limit covers hold requests only (R8); the polled reads and other writes are not limited, so one client can load the API freely. Next: a looser limit on everything, per user and per IP, at nginx or the API.

**Worker and database**

- The sweeper polls every 500 ms; releases and offers wait for the next poll. Next: LISTEN/NOTIFY to wake a worker when a hold is cancelled, keeping the poll as the safety net.
- Waitlist matching runs only on a release (A27). Next: also match on join, under the same section lock.
- Poison holds are skipped after 3 failed attempts per worker process (A25), logged, and the count resets on restart. Next: a dead-letter status or table, and an alert.
- The idempotency key cleanup runs inline in the sweeper loop, so a large DELETE delays expiry handling for that cycle. Fine at this scale. Next: its own timer, deleting in batches.
- GET /me reads by user across all events, and every index on user_id starts with event_id. Fine at 500 seats. Next: user_id indexes, or scope /me to an event.
- Connection pools of 20 per API, opened lazily: the cold-start latency in the load runs. Next: open the pool at startup and size it from measurements.
- One Redis for the limiter: if it's down, holds get 503 (fail closed, A21). Next: Redis with a replica and failover, and an alert.

**Delivery and operations**

- No CI. Next: a GitHub Actions job that runs `docker compose up`, the tests and a small load run on every push.
- No metrics, structured logs or tracing. Next: the signals and alerts in DESIGN.md §3.
- T5's check that at least one of 5 concurrent pairs really raced (decided by the claim, not the lookup) passed in 4-5 of 5 pairs every run, but on a very slow machine all 5 could resolve at the lookup. Next: loop pairs until one races.

The scale side of these (polling, pools, hot sections, the sweeper, Redis, GET /me) is in DESIGN.md §2, in the order it would break.

## Where the AI was wrong

The Claude Code sessions for the planning, each build step and the refactor are in `ai-session/`.

Every entry below was caught by me or by a reviewer, not by the AI that made it.

### Planning

1. **Event start time off by 3 hours.** It suggested seeding `starts_at` with `'2027-06-20 20:00' AT TIME ZONE 'Asia/Amman'`. Running it in Postgres during plan review showed that without the TIMESTAMP keyword the literal is read as UTC and converted to Amman time: 23:00 UTC instead of 17:00 UTC. Fix: `TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman'` (17:00Z).
2. **The worker broke its own lock order (deadlock).** It stated that every transaction locks seats in sorted order, then designed the release to update the released seats first and lock the section's free seats afterwards. Tracing the release against create-hold in plan review found the cycle (create-hold holds B-1-1 and waits on B-9-1; the worker holds B-9-1 and waits on B-1-1); the AI confirmed it. Fix: lock the released and the free seats in one sorted `SELECT ... FOR NO KEY UPDATE` before any seat is written.
3. **The plan contradicted itself on the rate limit.** A9 said requests ending in 400 count toward the limit, while the pipeline in the same plan validated the body before the limiter, so no 400 could reach it. Found by reading the pipeline order against the assumptions. Fix: the limiter runs before body validation; every hold request with a valid X-User-Id counts.
4. **Cancelled holds queued behind expired ones.** The sweeper picked work `ORDER BY expires_at`; a cancelled hold still has a future `expires_at`, so under a backlog it waits behind every overdue expiry, breaking "released within 500 ms". Found in plan review of the sweeper query. Fix: `ORDER BY (status <> 'cancelled'), expires_at`.
5. **Tests would fail when run twice within a minute.** The test plan used fixed user ids, so a second run within 60 s starts rate-limited and a repeated key within 24 h replays an old response. Found in plan review, thinking about how a reviewer runs the tests more than once. Fix: every test and load run adds a random suffix to user ids and idempotency keys.
6. **Drifting from the brief.** It planned (a) the worker as a plain Node process, although the brief requires NestJS, and (b) T2 with the expiry only in the future, while the brief says to make the hold reach its expiry first. Found by checking the plan against the brief. Fix: (a) the worker is a second entrypoint of the same Nest project (`NestFactory.createApplicationContext`); (b) T2 sets the expiry between -50 ms and +50 ms of now, with a printed split for each half.

### Step 2: reads, error format, X-User-Id

7. **Non-English names counted in bytes.** The X-User-Id check measured the header as Node delivers it, one character per byte, so a 30-letter Arabic name was rejected as longer than 50 characters. Found in code review, then a curl with a raw UTF-8 Arabic name got 400. Fix: the guard decodes the bytes as UTF-8 once (keeping the raw value if invalid), counts code points, and every controller reads the decoded id; tests cover 50 and 51 Arabic letters and a latin1 name.
8. **A test that only passed because the worker didn't exist yet.** The seat-status test relied on a hold past its expiry staying in place, while the plan says a worker releases such holds within 500 ms. Found in code review, reading the test against the step 4 worker. Fix: the test locks those hold rows in its own transaction; the worker's `SKIP LOCKED` claim skips them.
9. **Design notes saved where nobody else can see them.** It saved the running list of assumptions and a note for a later step into its own private memory instead of the repo, and presented this as a good thing in its report. Found in review of that report. Fix: moved into PLAN.md (A28 onward, the step 5 entry) and deleted from memory; the repo is the only source of truth.

### Step 3: create hold

10. **The plan contradicted itself again on stored errors.** It added A40 (EVENT_NOT_FOUND is decided before the transaction and never stored under an idempotency key) while A10 still said every 404 is stored and replayed. Found in code review of the plan diff. Fix: A10 now says only 404/409 decided inside the business transaction are stored.

### Step 4: confirm, cancel, worker release

11. **A race test that mostly raced the clock.** In T2's future half the test fired its release at the same instant as the confirm but before the expiry time, so the release usually found nothing to do and the confirm almost never had to wait for it. Found in code review, matching each T2 run to the worker logs. Fix: the release now starts just before expiry and each run logs which side committed first. Even then the release never took the lock first (0 of 25 runs), so a test that pauses the release while holding the lock shows that order directly.
12. **Business logic and SQL inside the controllers (steps 2-4).** It put the transactions, SQL and validation for holds (221 lines) and the event reads in the Nest controllers, with one controller importing helpers from another; only the worker had services. Found by reading the code after step 4. Fix: a separate refactor commit, one folder per feature module (thin controller, service owning the transactions and SQL, errors file), with every SQL statement and message compared before and after. No repository layer on purpose, so each transaction's lock order reads top to bottom.

### Step 5: rate limiter and idempotency

13. **A hanging Redis made hold requests hang.** The Redis client had a retry limit but no command timeout: with Redis stopped a hold request got the planned 503 in 43 ms, but with Redis frozen (`docker compose pause redis`) it never answered (through nginx, an HTML 504 after 60 s), and /health hung too. Found by pausing Redis during review instead of only stopping it. Fix: `commandTimeout` of 1 s, so a hung Redis gives the 503 in about a second.
14. **A rate-limit test that couldn't catch a wrong Retry-After.** T4's 15 requests land within a few milliseconds, so every Retry-After was 60, and a script that always returned 60 would have passed. Found in code review. Fix: a test that waits 2 s before the 11th request and expects Retry-After 58.

### Step 6: waitlist, GET /me, offers, T3

15. **Two users told the same waitlist position.** It computed a new entry's position inside the join statement; under READ COMMITTED that can't see joins not yet committed. Review sent 40 joins to one section at once: 15 positions came back twice and one three times, while GET /me afterwards showed 1..N (the tests only joined one user after another). Fix: joins serialize on the worker's section advisory lock; a concurrent-join test expects exactly 1..20.
16. **Cancelling the waitlist while an offer was being made.** The plan let a waitlist cancel apply to any entry not yet cancelled, so a cancel that waited on the worker's lock flipped a just-offered entry to cancelled and answered 204, while the offer hold kept the seats for 10 minutes. Found in review, tracing the cancel's row lock against the worker's offer transaction. Fix: cancel applies only to waiting entries; an offered entry gets 409.
17. **The fix's own lock key depended on letter case.** The waitlist's section lock key used the event id exactly as typed in the URL; the UUID check accepts capitals, so the same event in capitals got a different lock and duplicate positions came back. The same case problem had already been fixed once, in the idempotency fingerprint in step 5. Review sent 30 concurrent joins, half in capitals: 9-13 duplicate positions per run. Fix: the key casts the id to uuid and back (lowercase), the same string the worker hashes; the concurrent-join test sends half its requests in capitals.
18. **A deadlock between a waitlist offer and the same user's new hold.** The release inserts a waitlisted user's offer after locking seats; if that user was creating a hold at that moment (which first touches their old expired hold row, then waits for seats), the offer INSERT waited on that row through the one-active-hold index while the create-hold waited on the release's seats. Review traced the index wait against the lock order, then reproduced "deadlock detected" on the running stack. Fix: the release checks the user's active hold with `NOWAIT` first and skips the entry if one exists or is locked.
19. **A crash test that couldn't see a partial commit.** Both T3 variants checked only the final state, which a release committing each offer separately would also reach after the rerun. Found in review, asking what a broken implementation would leave behind. Fix: straight after the crash, one query checks that nothing of the release is visible yet (no offers, w1 waiting, seats still on the cancelled hold).

### Step 7: load script

20. **A load-test check that missed the "neither" outcome.** The check that every confirmed hold's seats point at its booking compared against the booking id from a LEFT JOIN; a confirmed hold with no booking row gave NULL and passed for a free seat, so the exact state R5 forbids would have been reported as fine. Review planted that state in a rolled-back transaction: all four checks returned 0. Fix: a confirmed hold without a booking now fails the check, and each check is shown catching its own planted case.

### Step 8: web page

21. **A countdown that read backwards in Arabic.** The 429 wait put the number and its unit in one left-to-right block inside right-to-left text, so it read "after s 2". The build session said only a browser could check RTL, and didn't. Found when I opened the page in Chrome and triggered a 429 in Arabic. Fix: only the number keeps its direction; the unit is a full word.
22. **The page showed one user's data under another user's name.** A Hold, Confirm or Cancel still in flight when the user changed their name finished under the new name, and its refresh used the old name: for a second or two the page showed the old user's hold and bookings under the new name, and Confirm would send the old hold's id as the new user. Found in review, reading the code for the name-change scenarios. Fix: the name can't be changed while a request is in flight.
