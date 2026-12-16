## User

I'm doing a take-home for a full-stack role. The brief is in TASK.md in this folder. Read it fully.

Required stack: TypeScript, NestJS, PostgreSQL, Redis, Next.js. Everything else is open.

Don't write code or any plan file yet. Act as a senior backend engineer and give me:

1. For R1/R3, R5, R7+R10, R8 and R9: how you would enforce each one concretely (tables, constraints, locks, transaction boundaries, which process does what). For the hard ones, give two alternatives and say which you'd pick and why.
2. For each, the weakest point of your own approach, with a concrete failure scenario (two requests, two workers, a crash at a specific line).
3. Ambiguities in the brief and the assumption you'd make for each. Separate what the brief requires from what you recommend.
4. The order you'd build in, keeping in mind that all tests and the load script must run against `docker compose up` with 2 API instances.

Be direct. If something in the brief is risky or underspecified, say so. Never commit or push.

**Tool call: Bash**

```
{
  "command": "ls /home/own/TASK.md 2>/dev/null && cat /home/own/TASK.md || find /home/own -maxdepth 4 -name TASK.md -not -path '*/node_modules/*' 2>/dev/null",
  "description": "Locate and read the task brief"
}
```

**Tool result:**

```
/home/own/shlenpower-seat-booking/TASK.md
```

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking && ls -la && wc -l TASK.md && cat TASK.md",
  "description": "List project folder and read the brief"
}
```

**Tool result:**

````
664  CLAUDE.md  868B
664  TASK.md  11.0K
186
# Practical task: Event Seat Booking Service

Shlenpower Group, Full-Stack Engineer application. Read the whole file before you start.

## 1. The task in short

Expected time: 6 to 8 hours. Use AI coding tools (Claude Code, Codex, Cursor or others). We expect you to.

Everything runs on your own computer with Docker. No paid services, accounts, API keys or third-party APIs are needed.

**The situation**

A venue sells seats for one popular event. When sales open, many people try to get the same seats at the same moment.

- A person first HOLDS seats. A hold reserves the seats for 10 minutes while the person decides.
- The person then CONFIRMS the hold, which turns it into a BOOKING.
- If the person does not confirm in time, the hold EXPIRES and the seats are released: first to people on the WAITLIST, otherwise back on sale.

**Your job**

Build the backend service, the background workers and one web page for this, then prove that the system stays correct when many requests arrive at the same moment.

**Out of scope**

Payments, emails, real accounts and login, and cloud deployment.

Depth matters more than finishing everything. If something is unclear, make a reasonable assumption and write it in your README. If you skip something, say what and why. Both are part of the test.

## 2. Words we use

- User: there is no login. Every API request names the user in an X-User-Id header (any non-empty string up to 50 characters). The web page asks for a name and sends it as X-User-Id.
- Event: one event, created by the seed script (see "Setup"). It has a name, a start time and a timezone.
- Seat: one place in the venue. There are 500 seats: sections A to E, rows 1 to 10 in each section, seats 1 to 10 in each row. A seat id looks like B-4-7 (section B, row 4, seat 7).
- Seat status, as users see it: free, held (by someone), booked, or mine (held by me).
- Hold: 1 to 6 seats reserved by one user for 10 minutes. Hold statuses: active, confirmed, expired, cancelled.
- Booking: seats that belong to a user after a confirm. A booking never expires.
- Waitlist entry: a user asks for N seats (1 to 6) in one section. Entry statuses: waiting, offered, cancelled.
- Offer: a hold that a worker creates for a waitlisted user when seats are released. It works like any other hold, with its own 10 minutes.

## 3. Rules the system must follow

- **R1.** A seat belongs to at most one active hold or booking at any moment. No exceptions, under any load.
- **R2.** A user has at most one active hold for the event at a time.
- **R3.** A hold is all or nothing. If any requested seat is not free, nothing is held and the API answers 409 with the list of unavailable seats.
- **R4.** A hold expires exactly 10 minutes after it is created. Use the database clock, not the clock of the API server.
- **R5.** A confirm succeeds only if the hold is active and has not passed its expiry time. If a confirm and an expiry happen at the same moment, exactly one of them wins, and the result is consistent: either the user has the booking or the seats are released. Never both, never neither.
- **R6.** A user can cancel their own active hold. The seats are released at once.
- **R7.** When seats are released (expiry or cancel), a worker checks the waitlist for that section, in the order people joined. The first waiting entry whose count fits the free seats in that section gets an offer: a new 10-minute hold on specific seats (next to each other in one row when possible, otherwise any free seats in the section). Each released seat goes to at most one entry, and each entry gets at most one offer. If no entry fits, the seats go back on sale.
- **R8.** Rate limit: each user can send at most 10 hold requests per minute, counted across all API instances together. Over the limit, answer 429 with a Retry-After header in seconds.
- **R9.** Idempotency: creating a hold and confirming a hold both accept an Idempotency-Key header. The same key from the same user within 24 hours returns the first response again, with the same status code, and changes nothing. The same key with a different request body answers 422.
- **R10.** Background work runs on at least 2 worker processes at the same time. Each piece of work (an expiry, an offer) happens exactly once, including when a worker crashes in the middle of it.

## 4. API you must provide

All requests and responses are JSON. Every request needs the X-User-Id header. You may add endpoints and fields, but keep these as written.

Errors always look like this:

```json
{ "error": { "code": "SEAT_UNAVAILABLE", "message": "Seats B-4-7 and B-4-8 are not free" } }
```

```text
GET /events/:eventId
→ 200 { "id", "name", "startsAt" (UTC, ISO 8601), "timezone" (IANA, for example "Asia/Amman"), "sections": ["A","B","C","D","E"] }

GET /events/:eventId/seats
→ 200 [ { "seatId": "B-4-7", "section": "B", "row": 4, "number": 7, "status": "free" | "held" | "booked" | "mine" } ]

POST /events/:eventId/holds
Headers: X-User-Id, Idempotency-Key (optional)
Body: { "seatIds": ["B-4-7", "B-4-8"] }
→ 201 { "holdId", "seatIds", "status": "active", "expiresAt" }
→ 400 INVALID_REQUEST (no seats, more than 6, unknown seat id, duplicates)
→ 409 SEAT_UNAVAILABLE (also lists "unavailable": [seat ids])
→ 409 ACTIVE_HOLD_EXISTS
→ 422 IDEMPOTENCY_KEY_REUSED
→ 429 RATE_LIMITED (with a Retry-After header)

POST /holds/:holdId/confirm
Headers: X-User-Id, Idempotency-Key (optional)
→ 200 { "bookingId", "seatIds" }
→ 404 HOLD_NOT_FOUND (also when the hold belongs to someone else)
→ 409 HOLD_EXPIRED
→ 409 HOLD_NOT_ACTIVE (already confirmed or cancelled)

DELETE /holds/:holdId
→ 204, or 404 HOLD_NOT_FOUND, or 409 HOLD_NOT_ACTIVE

POST /events/:eventId/waitlist
Body: { "section": "B", "count": 2 }
→ 201 { "entryId", "section", "count", "status": "waiting", "position" }
→ 400 INVALID_REQUEST, 409 ALREADY_ON_WAITLIST (one waiting entry per user per section)

DELETE /waitlist/:entryId
→ 204

GET /me
→ 200 { "activeHold": { "holdId", "seatIds", "expiresAt", "fromWaitlist": true | false } or null, "bookings": [...], "waitlist": [ { "entryId", "section", "count", "status", "position" } ] }

GET /health
→ 200 with the status of the database and Redis connections
```

## 5. The web page

One page in Next.js and React. Plain styling is fine. We do not grade visual design.

- Name: a field for the user's name, kept in local storage and sent as X-User-Id.
- Event: the event name and start time, shown in the viewer's own timezone, with the event's timezone in brackets. For example: "Sun 20 June, 21:00 (Asia/Amman 20:00)".
- Seat map: sections, rows and seats in a grid, with a different look for free, held, booked and mine. Seat statuses update within 2 seconds without reloading the page. Polling, server-sent events or websockets: your choice, explain it in your README.
- Holding: select up to 6 free seats, press Hold. Show a live countdown to the expiry time, with Confirm and Cancel buttons.
- Errors: a clear message for every error code in the API section, including how long to wait after a 429.
- Waitlist: a "Join waitlist" button for a section, the user's position, and a clear notice when an offer arrives, with its own countdown.
- Bookings: a list of the user's confirmed seats.
- Language: an English and Arabic switch. Every label is translated. In Arabic the whole layout reads right to left (dir="rtl"); seat ids such as B-4-7 stay left to right.

## 6. Tech and setup

Required: TypeScript, NestJS, PostgreSQL, Redis, Next.js and React.

Your choice: queue library (BullMQ suggested), ORM or query builder, test framework, how the page gets live updates.

Migrations are required. Do not let the ORM create or change tables automatically.

From a fresh clone, one command must start everything: docker compose up

It must start:

- PostgreSQL and Redis
- 2 API instances behind a reverse proxy (nginx or similar), reachable at http://localhost:8080
- 2 worker processes
- the web page at http://localhost:3000
- the migrations and the seed, run automatically

The seed creates one event: "Summer Concert", starting on 20 June 2027 at 20:00 Asia/Amman time, with the 500 seats described above, all free.

Provide a command for the tests (for example npm test) and one for the load script (for example npm run load). Both run against the services that docker compose started.

## 7. What you must prove

Integration tests, against the real PostgreSQL and Redis from docker compose (no mocks for these five):

- **T1.** 200 different users send a hold request for the same seat at the same moment, spread over both API instances. Exactly one gets 201; the other 199 get 409.
- **T2.** A confirm and an expiry race: make a hold reach its expiry time, then run the confirm and the expiry worker at the same moment. Repeat 50 times. Every run ends with exactly one consistent result (see R5).
- **T3.** A worker crashes in the middle of giving released seats to the waitlist (for example, make it throw after its first database write), then restarts. No seat is offered to two entries and no entry gets two offers.
- **T4.** One user sends 15 hold requests within one minute, spread over both API instances. Exactly 10 are accepted; the rest get 429.
- **T5.** The same hold request is sent twice with the same Idempotency-Key. One hold exists, and both responses are identical.

Load script: 1,000 simulated users start within the same minute. Each one tries to hold 1 to 4 random free seats, and confirms if the hold succeeds. At the end it prints:

- seats booked
- double bookings found (check this in the database, not from the responses)
- failed requests, by error code
- 95th percentile response time
- total run time

DESIGN.md, at most 2 pages:

- how you prevent double booking, and why you chose that approach
- what breaks first when a 50,000-seat event goes on sale with 200,000 people at the same moment, and how you would fix it
- what you would monitor and alert on in production
- one approach you considered and rejected, and why

README:

- how to run the app, the tests and the load script
- the assumptions you made
- what you skipped and why
- what you would do next with more time
- a section called "Where the AI was wrong": specific mistakes your AI tool made and how you found them

## 8. How to submit and how we review

1. Put your work in a public GitHub repository. Commit as you go; we read the commit history.
2. Include your AI coding session for this task: an exported log or transcript, in the repository or as a link.
3. Fill in the application form, the same form where you downloaded this file. Its last page asks for the repository link, the AI session link and your load script output.

**How we review**

- We clone your repository on a clean machine and run docker compose up, your tests and your load script.
- We check rules R1, R5, R7, R8 and R10 first. They matter most.
- We read DESIGN.md and the README for clear thinking about the limits of your own solution.
- We read the AI session and "Where the AI was wrong" to see how you direct and check AI tools.

If you are shortlisted, the interview starts from your repository: you walk us through it, then change one rule live with your AI tool.
````

**Tool call: Bash**

```
{
  "command": "cat /home/own/shlenpower-seat-booking/CLAUDE.md",
  "description": "Read the project CLAUDE.md"
}
```

**Tool result:**

```
# Working rules for this repo

The brief is TASK.md. It is the source of truth; if anything here or in my messages conflicts with it, point it out and ask.

- Never run git commit, push, or branch commands. I review each phase and commit it myself.
- Don't change an agreed design decision without telling me first and saying why.
- Schema changes go through a new migration file. Never edit an applied migration, never let code create or alter tables.
- "Done" means you ran it and showed me the output: the test run, the curl, the query. Tests run against the stack from `docker compose up` (real Postgres and Redis, no mocks).
- Run only the tests for the part you changed. Ask before running the full load script.
- If you assume something the brief doesn't say, tell me, so it can go in the README.
- Don't add features, options or abstractions I didn't ask for.
```

## Claude

I read TASK.md and the repo's CLAUDE.md. I haven't written any code or files, and I haven't run any git commands.

---

## 0. Foundation that every rule below uses

**Schema** (one migration):

| Table | Key columns / constraints |
|---|---|
| `events` | `id`, `name`, `starts_at timestamptz`, `timezone` |
| `seats` | PK `(event_id, seat_id)`, `section`, `row`, `number`, `hold_id NULL`, `booking_id NULL`, `CHECK (hold_id IS NULL OR booking_id IS NULL)` |
| `holds` | `id`, `event_id`, `user_id`, `seat_ids text[]`, `status`, `created_at`, `expires_at`, `released_at NULL`, `waitlist_entry_id NULL UNIQUE`; partial `UNIQUE (event_id, user_id) WHERE status='active'` (this enforces R2) |
| `bookings` | `id`, `hold_id UNIQUE`, `user_id`, `seat_ids text[]` |
| `waitlist_entries` | `id`, `seq bigserial` (join order), `user_id`, `section`, `count CHECK 1..6`, `status`; partial `UNIQUE (event_id, user_id, section) WHERE status='waiting'` |
| `idempotency_keys` | PK `(user_id, key)`, `request_hash`, `response_status`, `response_body jsonb`, `created_at` |

**Who does what:**
- **migrator**: a one-shot container that runs migrations and the idempotent seed. The API and worker containers wait for it with `depends_on: service_completed_successfully`.
- **api ×2** behind nginx: validation, the rate limit, idempotency, creating holds, confirm, cancel, the waitlist endpoints and reads.
- **worker ×2**: a loop that releases expired and cancelled holds and matches the waitlist, plus cleanup of old idempotency keys.
- **Redis**: the rate limiter only.

**Lock order everywhere:** hold row → section advisory lock → seat rows sorted by id → insert of the new hold row. Each path below follows it, and this is what keeps them free of deadlocks.

---

## 1 + 2. Enforcement, alternatives, weakest point

### R1 / R3: no double booking, all or nothing

**Option A: the seat row is the lock (my pick).** Create-hold runs as one transaction:
1. A cheap pre-check: `SELECT` the user's active hold. If there is one, return 409 `ACTIVE_HOLD_EXISTS`.
2. Lazily expire this user's own old hold if it is past `expires_at`, so a dead hold doesn't block a new one. This runs before any seat is locked, which keeps the lock order.
3. `SELECT … FROM seats WHERE seat_id = ANY($ids) ORDER BY seat_id FOR UPDATE`.
4. If any of those rows has `hold_id` or `booking_id` set, roll back and return 409 with **all** the unavailable seats, not just the first one found.
5. `INSERT` the hold row. The partial unique index is the final referee for R2, and a 23505 error becomes `ACTIVE_HOLD_EXISTS`.
6. `UPDATE seats SET hold_id`.

A seat has one `hold_id` column, so two owners can't exist at all. The CHECK constraint covers the hold-and-booking case.

**Option B: a claims table.** `seat_claims(event_id, seat_id) UNIQUE`, written with `INSERT … ON CONFLICT DO NOTHING RETURNING`; if fewer rows come back than were requested, roll back. There is no explicit locking, and the index decides.
- **Why I reject it:** a free seat has no row, so the waitlist worker can't lock "the free seats in section B". That is a phantom-read problem: the worker picks an adjacent block and a user's insert then breaks it, so the worker needs retry loops. With A, the worker locks the free rows directly.

**Use blocking `FOR UPDATE`, not `NOWAIT` or `SKIP LOCKED`.** With NOWAIT, if the transaction that holds the lock later rolls back (for example, its user already has an active hold), the losers were told a free seat was taken.

**Weakest point: a deadlock between create-hold and the worker, caused by lock order.**
- User U's create-hold inserts its hold row first. That leaves a pending entry in the unique index for (event, U). It then waits on seat B-4-7.
- At the same moment, the worker already has B-4-7 locked for a waitlist offer, and it tries to insert an offer hold for the same user U. It waits on U's pending index entry.
- That is a deadlock. Postgres kills one side after `deadlock_timeout` (1 s).
- **Fix:** both paths lock seats before they insert a hold row (step 5 comes after step 3).

There is a second, liveness-only risk: a seat points at a hold that is dead but was never released. That happens if the sweeper's query misses a state, for example a hold that the API marked `expired` lazily, whose `released_at` is still NULL. The seat would then show "held" forever. The sweeper's predicate has to cover every "dead but not released" state.

### R5: confirm vs expiry

**Confirm** runs as one transaction:
1. `SELECT hold FOR UPDATE`.
2. Check `status='active' AND expires_at > clock_timestamp()`.
3. `UPDATE seats SET booking_id=…, hold_id=NULL WHERE hold_id=$h`, and **assert that the number of rows changed equals the hold's seat count**, or roll back.
4. Insert the booking, then set `hold.status='confirmed'`.

**The worker** locks the same hold row first, so the two are fully serialized on one row lock. Whichever gets the lock wins. The loser then reads the winner's committed status and either does nothing (the worker) or returns `HOLD_EXPIRED` (confirm).

**Alternative: an optimistic conditional update,** `UPDATE holds SET status='confirmed' WHERE id=$1 AND status='active' AND expires_at > clock_timestamp()`, followed by the seat updates in the same transaction. It works just as well. I'd still pick the explicit `FOR UPDATE`, because the confirm path also has to tell `HOLD_EXPIRED` apart from `HOLD_NOT_ACTIVE`, and that needs the current row anyway.

**Weakest point, concretely: `now()` is the transaction's start time, not the current time.**
- The confirm transaction begins at 11:59:59.998, and the hold's `expires_at` is 12:00:00.000.
- Its `SELECT … FOR UPDATE` waits behind a slow lock and gets the row at 12:00:00.004.
- If the check uses `now()`, it still sees 11:59:59.998, so the confirm succeeds 4 ms after expiry. That breaks R4/R5 by a few milliseconds.
- **Fix:** use `clock_timestamp()` after taking the lock, on both sides.

The second weakness is "never neither". Once a hold is logically expired, the seats are only freed when a worker runs. If every worker is dead, the hold is expired, the seats aren't released, and nobody has a booking. That state is temporary only as long as some worker is alive. I'll call it out in DESIGN.md and monitor it (see the alerts below).

### R7 + R10: release, waitlist, exactly once

**Option A: Postgres is the queue, and one transaction per release (my pick).**

Each worker loops every ~500 ms. A cancel also wakes the workers right away through `NOTIFY`. Each pass runs:
```
SELECT id FROM holds
WHERE (status='active' AND expires_at <= clock_timestamp())
   OR (status IN ('expired','cancelled') AND released_at IS NULL)
ORDER BY expires_at LIMIT 50 FOR UPDATE SKIP LOCKED
```
Each hold is then handled in **its own transaction**:
1. Re-check the hold's state; if it is already released, do nothing.
2. Set `status='expired'` if the hold was still active.
3. Take `pg_advisory_xact_lock(event, section)`.
4. Release its seats: `UPDATE seats SET hold_id = NULL`.
5. Lock the free seats in the section, sorted.
6. Go through the waiting entries in `seq` order. Skip entries that don't fit and users who already have an active hold. For each one that fits, pick seats (the first consecutive run within one row, lowest row first, otherwise the lowest free seats), insert an offer hold with `waitlist_entry_id`, and set the entry to `offered`.
7. Set `released_at = clock_timestamp()` and commit.

Why this pick:
- The released seats are never publicly free between the release and the offer, because both happen in one commit. That is what "first to the waitlist" requires.
- A crash at any line rolls back everything, so exactly-once effects come from atomicity plus the `released_at` guard, and delivery is at least once.
- `UNIQUE(waitlist_entry_id)` is a database-level backstop for "each entry gets at most one offer".
- The 2 workers share the work through `SKIP LOCKED`; there is no leader election.
- Timing uses the database clock only (R4).

**Option B: BullMQ.** A delayed job per hold, using the `jobId` for dedupe, plus an outbox, with separate idempotent "release" and "offer" steps.
- **Why I reject it:**
  - There are two sources of truth.
  - A crash between the database commit and the enqueue loses the expiry, so you need an outbox anyway.
  - The job delay is computed with the API's clock, which works against R4.
  - Splitting release and offer opens a window where a fast user takes the released seats before the waitlist sees them.
- BullMQ is only "suggested", so this is a legitimate choice, and it fills the DESIGN.md "considered and rejected" section.

**Weakest point: a worker that hangs instead of crashing.**
- Worker A has run `UPDATE seats SET hold_id=NULL` and then hangs: a GC stall, a network partition, or a half-open TCP connection.
- Postgres keeps the transaction open, so the hold row stays locked. Worker B's `SKIP LOCKED` skips it every pass.
- The seats stay "held" until the TCP keepalive gives up, which is about 2 h by default.
- A SIGKILL is fine, because the connection drops and the transaction aborts. A hang is not.
- **Fix:** `idle_in_transaction_session_timeout=30s`, plus `statement_timeout` and `lock_timeout` on worker connections.

Secondary weaknesses:
- The advisory lock serializes all releases within one section. That is fine at 500 seats and is the first bottleneck at 50k.
- A hold that throws every time (a poison row) gets retried on every pass. It needs an attempt counter.

**Note on T3:** in a single-transaction design, "throw after the first write" rolls back trivially, so the test passes almost by construction. The README should say so. Add a **SIGKILL variant** as well: hook a `pg_sleep` in after the first write, kill the process, and assert on the invariants afterwards.

### R8: rate limit, 10 holds/min across instances

**Option A: a sliding-window log in a Redis ZSET, run as one Lua script (my pick).**
- The script reads the time with `TIME` inside Redis, not from either API's clock.
- It runs `ZREMRANGEBYSCORE` to drop entries older than 60 s, then `ZCARD`.
- If the count is under 10, it adds the request with `ZADD now <unique member>` and sets `PEXPIRE 60s`.
- Otherwise it returns `Retry-After = ceil((oldest + 60s − now)/1s)`.
- The script is atomic, so the two instances can't race each other.

**Option B: a fixed window (`INCR rl:{user}:{minute}` + `EXPIRE`).**
- **Why I reject it:** T4 can fail. If 5 requests land at :59.8 and 10 at :00.1, all 15 are accepted. The test would be flaky in a way that depends on the clock.
- `@nestjs/throttler` with its default storage is in-memory per instance, so it fails "across all API instances" outright. I'd expect an AI tool to suggest it.

Only requests that the limiter accepts are added to the log; 429s are not. Otherwise a client that keeps retrying stays locked out forever.

**Weakest point:**
- **Member collision:** two requests from one user in the same millisecond on api1 and api2 both run `ZADD 1734000000000`. The ZSET dedupes the member, so it counts 1 instead of 2. Members must be unique (timestamp plus request id).
- **Redis restart:** with no persistence, a restart wipes the windows and every user gets a fresh 10. That's acceptable; I'd document it.
- **Redis down:** I'd **fail closed with 503 on holds**, because R8 is graded and the unprotected hold path is the one that hits Postgres hardest. State this in the README.

### R9: idempotency

**Option A: Postgres, in the same transaction as the business write (my pick).**
1. `INSERT INTO idempotency_keys … ON CONFLICT DO NOTHING`.
   - If the key already exists with the same hash, replay the stored status and body.
   - If it exists with a different hash, return 422.
2. `SAVEPOINT`, then run the business logic.
3. If the logic hits a business error (a 409), `ROLLBACK TO SAVEPOINT`.
4. Either way, store the response (status and body) in the key row and commit.

What this gives you:
- A concurrent duplicate blocks on the unique index until the first request commits, then replays its response.
- If the first request crashes, its transaction aborts and the duplicate runs as new.
- The response and the effect are atomic.
- The hash is computed over the method, the route **including the holdId**, and the canonical JSON body. That way the same key on a different hold returns 422.

**Option B: Redis `SET NX` with an "in progress" marker, then store the response.**
- **Why I reject it:** it isn't atomic with the database. If the process crashes after the Postgres commit but before the Redis write, the retry either sees a stuck "in progress" or runs again. R2 would block a second hold, but the retry would get a different response, which breaks the "identical response" part of T5.

**Weakest point:**
- **Connection pressure:** every in-flight duplicate holds a pooled database connection while it waits on the first request's lock. If the first request is itself waiting on a contested seat (the T1 scenario), 50 client retries with the same key use up the pool of 20 and stall unrelated requests on that instance.
- **Order-sensitive hashing:** `["B-4-8","B-4-7"]` and `["B-4-7","B-4-8"]` hash differently, so the second gets a 422. I'd document that seat order matters rather than sort the array, because sorting would hide a real change in the body.

---

## 3. Ambiguities

### What the brief says vs. what I'd assume

| # | Ambiguity | Assumption |
|---|---|---|
| 1 | **R6 vs R7.** A cancel "releases at once", yet released seats go "first to the waitlist" via a worker. | The cancel immediately ends the user's hold. The seats stay reserved, shown as "held", until a worker processes them, which takes milliseconds thanks to `NOTIFY`. **This is a real conflict in the brief; flag it in the README.** |
| 2 | **R4 "exactly 10 minutes" with a worker doing the release.** | The hold is logically dead at `expires_at`: confirm is rejected from that instant. The seats are physically released within the poll interval of ≤1 s. Strict "exactly" is impossible with asynchronous release. |
| 3 | Is a seat on an expired hold that hasn't been processed yet free to the public? | No. Otherwise a fast user could take it ahead of the waitlist. |
| 4 | "The first entry whose count fits": one offer per release, or loop? | Loop in join order and skip entries that don't fit. Each seat still goes to at most one entry. Note that large groups can be starved; that follows from the brief's own rule. |
| 5 | "Free seats in that section": only the released seats, or all free seats? | All free seats in the section, as the brief literally says. |
| 6 | A waitlisted user already has an active hold, which would violate R2. | Skip them and keep them waiting. **This is a must-handle:** without the check, the unique violation aborts the worker transaction forever (a poison job). |
| 7 | Entry status after an offer expires or is confirmed | It stays `offered`, with no re-queue, since each entry gets at most one offer. The user can join again (only `waiting` entries are unique). |
| 8 | **T4 "exactly 10 accepted".** After the first 201, the next 9 get `ACTIVE_HOLD_EXISTS`. | "Accepted" means "not 429": 10 non-429 responses and 5 × 429. |
| 9 | What counts toward R8? | Every POST /holds that reaches the limiter, including ones that end in 400 or 409, and idempotent replays. The limiter runs before the idempotency check. |
| 10 | Are error responses idempotent too? | Yes: a 409 is replayed for 24 h ("returns the first response"). 400 and 429 are not stored, because they're rejected before the idempotency layer. |
| 11 | Key scope | Per user and key, with the route in the fingerprint. The 24 h runs from the first request. |
| 12 | DELETE someone else's hold or waitlist entry | 404, matching confirm. Cancelling an already-cancelled waitlist entry returns 204. |
| 13 | Missing, empty or over-50-character X-User-Id | 400 `INVALID_REQUEST`. The value is exact-match and not trimmed. |
| 14 | Unknown eventId | 404 `EVENT_NOT_FOUND` (a new code, which the brief allows). |
| 15 | Shape of `bookings` in GET /me | `{ bookingId, seatIds, createdAt }` |
| 16 | How does the frontend learn the eventId? | The seed uses a fixed UUID, and I'd also add `GET /events`. |
| 17 | Waitlist `position` | 1-based among `waiting` entries in that section, by `seq`; null once offered. |
| 18 | Load script: does "start within the same minute" mean a burst or spread out? | Random start offsets over about 10 s, so the contention is real. Worth saying in the README. |

### What I recommend (not required by the brief)
- **Tests and the load script create their own event** (insert a fresh event with 500 seats per test file or per run). There are only 500 seats; after one load run, T1 or a second load run on the seed event would find nothing free. **This is the biggest practical risk for "the reviewers run everything on a clean machine".**
- **An `X-Instance` response header**, so T1 and T4 can prove that requests really went to both API instances.
- **Next.js rewrites** `/api/*` to nginx through the compose network, keeping the browser same-origin. Otherwise you need CORS, and **the browser can't read `Retry-After` without `Access-Control-Expose-Headers`.** That's an easy bug to ship in the 429 UI.
- **Polling GET /seats every 1 s** for live updates. It works across 2 instances with no pub/sub. SSE would need Redis fan-out to be correct across instances.
- **Seed `starts_at` as `'2027-06-20 20:00' AT TIME ZONE 'Asia/Amman'`**, so Postgres's tz data does the conversion (UTC+3, giving 17:00Z).
- **T2 should log the split between outcomes** (for example 23 confirms / 27 expiries) and set `expires_at = clock_timestamp() + ~100ms` with jitter. If it's 50/0, the test isn't racing anything.
- **Have tests call the worker's release function directly** against the compose Postgres, while the compose workers also run. Assert on invariants, not on which process did the work.
- **`npm test` / `npm run load` from the host need Node and exposed Postgres/Redis ports.** Alternatively, wrap them in `docker compose run --rm tools …` so a clean machine only needs Docker. Pick one now.

### Risks in the brief
- **X-User-Id is unauthenticated,** so R8 and "mine" are trivially bypassed by changing the header. It's out of scope, but DESIGN.md should say so and suggest a per-IP limit in nginx.
- **R10's "exactly once"** can only mean exactly-once *effects*. Say this explicitly rather than claim exactly-once delivery.
- **T3 and T2 need test hooks inside a production worker.** Keep the hooks as injected callbacks or functions the tests call; don't put an always-on fault flag in the default compose stack.

---

## 4. Build order

Commit after each step:

1. **Skeleton and compose first.** Set up workspaces (`api`, `worker`, `web`, `db`, `tests`) and services: Postgres, Redis, migrator, api×2 behind nginx, worker×2 (empty loops), a placeholder web app, `/health`, `X-Instance`. Prove it with `docker compose down -v && docker compose up` from clean. Also set up the test harness to hit :8080 and the exposed Postgres port, with a helper that creates a per-test event. Every later step depends on this, so it can't be left for the end.
2. **Migrations, the idempotent seed, and the read endpoints:** GET event and GET seats.
3. **Create hold (R1/R2/R3) and T1.** T1 runs immediately, through nginx.
4. **Confirm, cancel, and the worker's release (no waitlist yet), then T2.** This is where `clock_timestamp()` and the lock order get proven.
5. **R8 and T4, then R9 and T5,** including a concurrent-duplicate case for T5.
6. **Waitlist join/cancel, GET /me, matching inside the release transaction, then T3,** with both the throw variant and the SIGKILL variant.
7. **The load script,** with the double-booking check run against `bookings.seat_ids` and the `holds` history arrays. The constraints make `seats` itself impossible to double-book, so a check against `seats` alone would prove nothing. I'll ask you before the first full run.
8. **The frontend,** with about 1.5–2 h reserved: i18n/RTL, countdowns, error copy for every code.
9. **DESIGN.md and README.** Keep notes for "Where the AI was wrong" from step 1 onward, not from memory at the end. Likely entries: `@nestjs/throttler` with in-memory storage, `now()` vs `clock_timestamp()`, the fixed-window limiter, and the deadlock in insert order.

Order rationale: R1, R5, R7, R8 and R10 are graded first and are all backend work, so they come before the UI. Compose comes first because every proof has to run against it.

I haven't checked the brief's example time string ("21:00 (Asia/Amman 20:00)") against a real viewer timezone. The deadlock and `now()` scenarios are reasoned from how Postgres works, not reproduced yet; T1 and T2 are where they'll be proven or disproven.

## User



<pasted_content id="cf46">
Good analysis. Decisions:

Agreed as you proposed: seats-row locking (option A), release + offer in one transaction, Postgres as the queue (no BullMQ), Lua sliding window with Redis TIME, idempotency in Postgres with the savepoint, clock_timestamp() after locks, per-test events, Next.js rewrites to nginx, X-Instance, polling every 1s, and your assumptions 1-18.

Schema: use mine, in ~/Downloads/shlenpower-schema.sql, not the one from your analysis. Differences: a hold_seats link table instead of seat_ids arrays, current_hold_id/current_booking_id on seats, composite FKs so nothing can point across events or users, seat_id generated from section/row/number, created_at and expires_at both set from one clock_timestamp() with a CHECK that they are 10 minutes apart. Review it critically before using it.

Bug in your analysis: you suggested seeding starts_at as '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman'. I ran it: without the TIMESTAMP keyword Postgres gives 23:00 UTC, not 17:00. Use TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman'.

Changes and open points:
1. Your worker breaks your own lock order. Step 4 updates the released seats, step 5 then locks the free seats sorted. Create-hold locks B-1-1 and waits on B-9-1; the worker holds B-9-1 from the release and waits on B-1-1. Deadlock. Lock released + free seats of the section in one sorted SELECT ... FOR UPDATE before any update. Confirm or show me why I'm wrong.
2. A replay of a completed idempotency key returns the stored response even if the user is over the rate limit, otherwise R9 breaks. Read-only key lookup first; only new requests go through the limiter. Keys older than 24h count as absent on lookup.
3. Cancel: the hold ends at once, and the worker releases the seats (waitlist first) within 500ms. R7 says a worker does it. Document this as the R6/R7 resolution.
4. Tests and the load script run in a container on the compose network (docker compose run --rm), and npm test / npm run load call that. My machine already has 6379 taken.
5. No NOTIFY in v1. Workers poll every 500ms. Note NOTIFY in DESIGN.md as a later improvement.
6. Plain pg with SQL migrations (node-pg-migrate), npm workspaces, Vitest.
7. T3: throw variant first; SIGKILL variant only if time allows.
8. Poison rows: log and skip after 3 attempts; no counter table unless it's trivial.

Now write PLAN.md: repo layout, the schema, the lock order, each transaction step by step (create hold, confirm, cancel, worker release+offer, idempotency), the rule -> mechanism -> test table, compose services and startup order, the build order, and the assumptions list. No code yet. Stop after PLAN.md.
</pasted_content id="cf46">


**Tool call: Bash**

```
{
  "command": "cat -n ~/Downloads/shlenpower-schema.sql; ls /home/own/shlenpower-seat-booking",
  "description": "Read the user's schema file"
}
```

**Tool result:**

```
  1 │ -- Seat booking schema (draft for PLAN.md). Creation order matters: each table references the ones above it.
  2 │ 
  3 │ CREATE TABLE events (
  4 │   id         uuid PRIMARY KEY,
  5 │   name       varchar(200) NOT NULL,
  6 │   starts_at  timestamptz  NOT NULL,           -- UTC; seed: TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman' (= 17:00Z; without TIMESTAMP you get 23:00)
  7 │   timezone   varchar(64)  NOT NULL,           -- IANA, e.g. 'Asia/Amman'
  8 │   created_at timestamptz  NOT NULL DEFAULT now()
  9 │ );
 10 │ 
 11 │ CREATE TABLE waitlist_entries (
 12 │   id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 13 │   seq                  bigserial NOT NULL UNIQUE,   -- join order (allocation order, see PLAN.md note)
 14 │   event_id             uuid NOT NULL REFERENCES events(id),
 15 │   user_id              varchar(50) NOT NULL,
 16 │   section              char(1) NOT NULL CHECK (section IN ('A','B','C','D','E')),
 17 │   requested_seat_count smallint NOT NULL CHECK (requested_seat_count BETWEEN 1 AND 6),
 18 │   status               varchar(10) NOT NULL DEFAULT 'waiting'
 19 │                        CHECK (status IN ('waiting','offered','cancelled')),
 20 │   created_at           timestamptz NOT NULL DEFAULT now(),
 21 │   offered_at           timestamptz,
 22 │   cancelled_at         timestamptz,
 23 │   UNIQUE (event_id, id, user_id)                    -- target for the offer FK on holds
 24 │ );
 25 │ CREATE UNIQUE INDEX waitlist_one_waiting_per_section
 26 │   ON waitlist_entries (event_id, user_id, section) WHERE status = 'waiting';
 27 │ CREATE INDEX waitlist_queue
 28 │   ON waitlist_entries (event_id, section, seq) WHERE status = 'waiting';
 29 │ 
 30 │ CREATE TABLE holds (
 31 │   id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 32 │   event_id          uuid NOT NULL REFERENCES events(id),
 33 │   user_id           varchar(50) NOT NULL,
 34 │   status            varchar(10) NOT NULL DEFAULT 'active'
 35 │                     CHECK (status IN ('active','confirmed','expired','cancelled')),
 36 │   waitlist_entry_id uuid UNIQUE,                    -- R7: at most one offer per entry
 37 │   -- Both set from one clock_timestamp() at insert, not now() (transaction start):
 38 │   --   INSERT INTO holds (event_id, user_id, created_at, expires_at)
 39 │   --   SELECT $1, $2, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
 40 │   created_at        timestamptz NOT NULL,
 41 │   expires_at        timestamptz NOT NULL,
 42 │   released_at       timestamptz,                    -- set by the release transaction
 43 │   CHECK (expires_at = created_at + interval '10 minutes'),   -- R4 as a constraint
 44 │   UNIQUE (event_id, id),                            -- targets for same-event FKs
 45 │   UNIQUE (event_id, id, user_id),
 46 │   FOREIGN KEY (event_id, waitlist_entry_id, user_id)          -- offer belongs to the entry's event and user
 47 │     REFERENCES waitlist_entries (event_id, id, user_id)
 48 │ );
 49 │ CREATE UNIQUE INDEX holds_one_active_per_user
 50 │   ON holds (event_id, user_id) WHERE status = 'active';      -- R2
 51 │ CREATE INDEX holds_to_expire  ON holds (expires_at) WHERE status = 'active';
 52 │ CREATE INDEX holds_to_release ON holds (id)
 53 │   WHERE status IN ('expired','cancelled') AND released_at IS NULL;
 54 │ 
 55 │ CREATE TABLE bookings (
 56 │   id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 57 │   event_id   uuid NOT NULL REFERENCES events(id),
 58 │   hold_id    uuid NOT NULL UNIQUE,                  -- a hold becomes at most one booking
 59 │   user_id    varchar(50) NOT NULL,
 60 │   created_at timestamptz NOT NULL DEFAULT now(),
 61 │   UNIQUE (event_id, id),
 62 │   FOREIGN KEY (event_id, hold_id, user_id)          -- same event and same user as the hold
 63 │     REFERENCES holds (event_id, id, user_id)
 64 │ );
 65 │ CREATE INDEX bookings_by_user ON bookings (event_id, user_id);
 66 │ 
 67 │ CREATE TABLE seats (
 68 │   event_id           uuid     NOT NULL REFERENCES events(id),
 69 │   section            char(1)  NOT NULL CHECK (section IN ('A','B','C','D','E')),
 70 │   row_number         smallint NOT NULL CHECK (row_number BETWEEN 1 AND 10),
 71 │   seat_number        smallint NOT NULL CHECK (seat_number BETWEEN 1 AND 10),
 72 │   -- explicit ::text casts: a generated column needs an immutable expression, and text || smallint is only stable
 73 │   seat_id            text GENERATED ALWAYS AS
 74 │                      (section::text || '-' || row_number::text || '-' || seat_number::text) STORED,
 75 │   current_hold_id    uuid,
 76 │   current_booking_id uuid,
 77 │   updated_at         timestamptz NOT NULL DEFAULT now(),
 78 │   PRIMARY KEY (event_id, section, row_number, seat_number),
 79 │   UNIQUE (event_id, seat_id),
 80 │   CHECK (current_hold_id IS NULL OR current_booking_id IS NULL),             -- R1
 81 │   FOREIGN KEY (event_id, current_hold_id)    REFERENCES holds (event_id, id),    -- same event
 82 │   FOREIGN KEY (event_id, current_booking_id) REFERENCES bookings (event_id, id)
 83 │ );
 84 │ CREATE INDEX seats_by_hold    ON seats (current_hold_id)    WHERE current_hold_id IS NOT NULL;
 85 │ CREATE INDEX seats_by_booking ON seats (current_booking_id) WHERE current_booking_id IS NOT NULL;
 86 │ 
 87 │ CREATE TABLE hold_seats (
 88 │   hold_id  uuid NOT NULL,
 89 │   event_id uuid NOT NULL,
 90 │   seat_id  text NOT NULL,
 91 │   PRIMARY KEY (hold_id, seat_id),
 92 │   FOREIGN KEY (event_id, hold_id) REFERENCES holds (event_id, id),          -- same event
 93 │   FOREIGN KEY (event_id, seat_id) REFERENCES seats (event_id, seat_id)
 94 │ );
 95 │ CREATE INDEX hold_seats_by_seat ON hold_seats (event_id, seat_id);
 96 │ 
 97 │ CREATE TABLE idempotency_keys (
 98 │   user_id         varchar(50)  NOT NULL,
 99 │   key             varchar(255) NOT NULL,
100 │   request_hash    varchar(64)  NOT NULL,
101 │   response_status smallint,                         -- NULL until the response is stored (savepoint flow)
102 │   response_body   jsonb,
103 │   created_at      timestamptz  NOT NULL DEFAULT now(),
104 │   PRIMARY KEY (user_id, key)
105 │ );
106 │ CREATE INDEX idempotency_cleanup ON idempotency_keys (created_at);
107 │ -- Lookups treat rows older than 24 h as absent; the worker cleanup only reclaims space.
CLAUDE.md  868B
TASK.md  11.0K
```

**Tool call: Bash**

```
{
  "command": "cd /tmp/claude-1000/s/032837434361/scratchpad 2>/dev/null || mkdir -p /tmp/claude-1000/s/032837434361/scratchpad\ndocker run -d --rm --name schemacheck -e POSTGRES_PASSWORD=x postgres:17-alpine >/dev/null && sleep 6\ndocker exec -i schemacheck psql -U postgres -v ON_ERROR_STOP=1 -q < ~/Downloads/shlenpower-schema.sql && echo SCHEMA_OK\ndocker exec -i schemacheck psql -U postgres -v ON_ERROR_STOP=0 <<'SQL'\nINSERT INTO events VALUES ('00000000-0000-0000-0000-000000000001','x', TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman','Asia/Amman');\nSELECT starts_at AT TIME ZONE 'UTC' AS utc FROM events;\nINSERT INTO seats (event_id, section,row_number,seat_number) VALUES ('00000000-0000-0000-0000-000000000001','B',10,7);\nSELECT seat_id FROM seats;\n-- CHECK with one clock_timestamp\nINSERT INTO holds (event_id,user_id,created_at,expires_at) SELECT '00000000-0000-0000-0000-000000000001','u',t,t+interval '10 minutes' FROM (SELECT clock_timestamp() t) c RETURNING expires_at-created_at;\n-- ms-truncated value from JS would fail:\nINSERT INTO holds (event_id,user_id,created_at,expires_at) VALUES ('00000000-0000-0000-0000-000000000001','v','2026-01-01 00:00:00.123456+00','2026-01-01 00:10:00.123+00');\n-- offer FK with NULL entry is skipped (MATCH SIMPLE): expect ok above; offer pointing at someone else's entry:\nINSERT INTO waitlist_entries (event_id,user_id,section,requested_seat_count) VALUES ('00000000-0000-0000-0000-000000000001','w','B',2) RETURNING id \\gset\nINSERT INTO holds (event_id,user_id,waitlist_entry_id,created_at,expires_at) SELECT '00000000-0000-0000-0000-000000000001','someone_else',:'id',t,t+interval '10 minutes' FROM (SELECT clock_timestamp() t) c;\nSQL\ndocker rm -f schemacheck >/dev/null",
  "description": "Apply the schema to a throwaway Postgres and probe its constraints",
  "timeout": 90000
}
```

**Tool result:**

```
Unable to find image 'postgres:17-alpine' locally
17-alpine: Pulling from library/postgres
50fae9c942c2: Pulling fs layer
eeddd9e6ccef: Pulling fs layer
213527543bc1: Pulling fs layer
70b1bfeec3f8: Pulling fs layer
da0a1c98e295: Pulling fs layer
0acea3ff5eef: Pulling fs layer
7246a447f5c5: Pulling fs layer
bb61f8e6075d: Pulling fs layer
574f973f7101: Pulling fs layer
da0a1c98e295: Already exists
50fae9c942c2: Download complete
eeddd9e6ccef: Download complete
213527543bc1: Download complete
7246a447f5c5: Download complete
7246a447f5c5: Pull complete
0acea3ff5eef: Download complete
574f973f7101: Download complete
67093b58b34e: Download complete
bb61f8e6075d: Download complete
bb61f8e6075d: Pull complete
eeddd9e6ccef: Pull complete
ce171b17a857: Download complete
70b1bfeec3f8: Download complete
574f973f7101: Pull complete
70b1bfeec3f8: Pull complete
50fae9c942c2: Pull complete
213527543bc1: Pull complete
0acea3ff5eef: Pull complete
Digest: sha256:92cf783251e15ab4849b717fed7a9ee04a1044e324113c2af1464316750855fd
Status: Downloaded newer image for postgres:17-alpine
SCHEMA_OK
INSERT 0 1
         utc         
---------------------
 2027-06-20 17:00:00
(1 row)

INSERT 0 1
 seat_id 
---------
 B-10-7
(1 row)

 ?column? 
----------
 00:10:00
(1 row)

INSERT 0 1
ERROR:  new row for relation "holds" violates check constraint "holds_check"
DETAIL:  Failing row contains (0dac236a-db93-4a7f-87b3-23a2d21c51df, 00000000-0000-0000-0000-000000000001, v, active, null, 2026-01-01 00:00:00.123456+00, 2026-01-01 00:10:00.123+00, null).
INSERT 0 1
ERROR:  insert or update on table "holds" violates foreign key constraint "holds_event_id_waitlist_entry_id_user_id_fkey"
DETAIL:  Key (event_id, waitlist_entry_id, user_id)=(00000000-0000-0000-0000-000000000001, 3a9ee287-8732-4a8c-81a2-9504e789a799, someone_else) is not present in table "waitlist_entries".
Shell cwd was reset to /home/own
```

## Claude

Schema applies cleanly on Postgres 17, and the constraints behave as intended. Writing PLAN.md now.

**Tool call: Write**

````
{
  "file_path": "/home/own/shlenpower-seat-booking/PLAN.md",
  "content": "# PLAN: Event Seat Booking Service\n\nTASK.md is the source of truth. This file records the agreed design and the build order.\n\"Done\" for any step means it was run against `docker compose up` and the output was shown.\n\n## 1. Repo layout\n\n```\npackage.json              npm workspaces; scripts: test, load (both: docker compose run --rm tools ...)\ndocker-compose.yml\nDockerfile                multi-stage: \"backend\" image (api, worker, migrate, tools) and \"web\" image\nnginx/nginx.conf          upstream api1 + api2, round robin, port 80 (host 8080)\npackages/db/              pg Pool factory, SQL migrations (node-pg-migrate, .sql files), seed script\napps/api/                 NestJS, plain pg (no ORM): controllers, X-User-Id guard, rate limiter, idempotency\napps/worker/              plain Node process: sweeper loop, releaseHold(), idempotency key cleanup\napps/web/                 Next.js page; rewrites /api/* -> http://nginx (same origin, no CORS)\ntests/                    Vitest integration tests T1-T5 + helpers (per-test event fixture)\nload/                     load script\nPLAN.md  DESIGN.md  README.md\n```\n\nTests and the load script run inside the `tools` container on the compose network. Only ports 8080 (nginx) and 3000 (web) are published.\nPostgres and Redis get no host ports, which avoids the clash with whatever already uses 6379 on the host.\n\n## 2. Schema\n\nMigration `001_init.sql` is the reviewed schema from `~/Downloads/shlenpower-schema.sql`, unchanged:\n\n@@SCHEMA@@\n\n### Review notes (the schema stays as is; these rules go into the code)\n\nI checked it on postgres:17-alpine. It applies cleanly; `seat_id` generates as `B-10-7`; the 10-minute CHECK passes when both values come from one `clock_timestamp()`; the offer FK rejects an offer to a different user than the entry's; the seed expression gives 17:00Z.\n\n1. **Compute `created_at` and `expires_at` in SQL only.** A JS `Date` has millisecond precision, Postgres has microseconds. I checked that a JS-derived value breaks the CHECK.\n2. **Tests that \"reach expiry\" must shift both columns in one UPDATE**, otherwise the CHECK rejects it:\n   `UPDATE holds SET created_at = t - interval '10 minutes', expires_at = t FROM (SELECT clock_timestamp() + $delay AS t) c WHERE id = $1`.\n3. **Use the seat lock order key: the PK `(section, row_number, seat_number)`**, everywhere. Sorting `seat_id` as text would put `B-10-1` before `B-2-1`. That would still be consistent, but there must be exactly one order, and the PK is it.\n4. **Lock rows with `FOR NO KEY UPDATE`, never `FOR UPDATE`.** Every FK check (hold_seats→seats, seats→holds, bookings→holds, holds→waitlist_entries) takes `FOR KEY SHARE` on the row it references. `FOR UPDATE` conflicts with that lock; `FOR NO KEY UPDATE` does not. Every update we make changes non-key columns only.\n5. **`seats.updated_at` has no trigger.** Every seat UPDATE sets it to `clock_timestamp()` in code.\n6. **Composite FKs are MATCH SIMPLE.** When `waitlist_entry_id` is NULL, the offer FK is not checked. That is intended for user holds.\n7. **Nothing ties `seats.current_hold_id` to `hold_seats`.** That consistency is a code invariant: confirm asserts the row count, and the load script's consistency query checks it.\n8. **The double-booking check is meaningful.** `bookings ⋈ hold_seats GROUP BY event_id, seat_id HAVING count(*) > 1` is not protected by any constraint, so it can actually find something.\n9. **`idempotency_keys.created_at` defaults to `now()`.** The code always sets `clock_timestamp()` explicitly.\n\n## 3. Lock order (global)\n\nEvery transaction acquires locks in this order, skipping the steps it doesn't need:\n\n1. **Hold row(s)**: `SELECT ... FROM holds ... FOR NO KEY UPDATE`.\n2. **Section advisory locks**: `pg_advisory_xact_lock(hashtext(event_id || ':' || section))`, in alphabetical section order. Only the worker takes these.\n3. **Seat rows**: one `SELECT ... ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`, which locks every seat the transaction will touch, before any seat UPDATE.\n4. **Waitlist entry rows**: `FOR NO KEY UPDATE`, in `seq` order. Only the worker and waitlist cancel take these.\n5. **INSERT of new hold rows.** This takes the `holds_one_active_per_user` index entry.\n\nThe rules that follow from this order:\n- **A seat UPDATE never comes before the sorted seat SELECT of the same transaction.**\n  - The earlier design (update the released seats, then lock the free seats) deadlocks.\n  - Scenario: create-hold holds B-1-1 and waits on B-9-1. The worker holds B-9-1 from its release UPDATE and waits on B-1-1.\n- **A hold INSERT always comes after the seat locks.**\n  - Otherwise create-hold for user U holds U's pending entry in the unique index and waits on a seat, while the worker holds that seat and waits on U's index entry to create U's offer.\n- **Create-hold lazily expires the user's own old hold before it locks any seat.** That puts the hold row first, matching the order above.\n\n## 4. Transactions, step by step\n\nAll transactions run at READ COMMITTED.\n\n### 4.1 Request pipeline (API), in order\n\n1. X-User-Id: present, 1–50 characters (counted as code points). Otherwise 400 INVALID_REQUEST.\n2. Route validation, done in code before any transaction:\n   - eventId exists, else 404 EVENT_NOT_FOUND.\n   - seatIds: 1–6 items, no duplicates, each matching `^[A-E]-(10|[1-9])-(10|[1-9])$`, else 400.\n   - holdId is a uuid, else 404.\n   - Idempotency-Key, if present, is 1–255 characters, else 400.\n   - No 400 is ever stored under an idempotency key.\n3. If an Idempotency-Key is present (POST /holds, POST /holds/:id/confirm): run the read-only lookup (§4.6). It either replays, returns 422, or the request continues.\n4. Rate limiter, POST /holds only (§4.7). A replay never reaches it.\n5. The business transaction, which includes the idempotency claim when a key is present.\n\n### 4.2 Create hold — `POST /events/:eventId/holds`\n\n```\nBEGIN\n  [key] claim idempotency row (§4.6); SAVEPOINT biz\n  1. UPDATE holds SET status='expired'\n       WHERE event_id=$e AND user_id=$u AND status='active' AND expires_at <= clock_timestamp()\n     -- lazy expiry of the user's own dead hold; locks that hold row before any seat\n  2. SELECT 1 FROM holds WHERE event_id=$e AND user_id=$u AND status='active'\n     -> found: 409 ACTIVE_HOLD_EXISTS\n  3. SELECT seat_id, current_hold_id, current_booking_id FROM seats\n       WHERE event_id=$e AND seat_id = ANY($ids)\n       ORDER BY section, row_number, seat_number FOR NO KEY UPDATE\n     -> any row with current_hold_id or current_booking_id set:\n        409 SEAT_UNAVAILABLE, \"unavailable\" = every such seat\n        (a seat bound to a dead, unreleased hold counts as unavailable: it belongs to the waitlist first)\n  4. INSERT INTO holds (event_id, user_id, created_at, expires_at)\n       SELECT $e, $u, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c\n       RETURNING id, expires_at\n     -> 23505 on holds_one_active_per_user: 409 ACTIVE_HOLD_EXISTS (step 2 raced)\n  5. INSERT INTO hold_seats (hold_id, event_id, seat_id) ...one row per seat\n  6. UPDATE seats SET current_hold_id=$h, updated_at=clock_timestamp()\n       WHERE event_id=$e AND seat_id = ANY($ids)          -- assert rowcount = n\n  [key] store response (success, or the 409 after ROLLBACK TO SAVEPOINT biz)\nCOMMIT -> 201 { holdId, seatIds, status: \"active\", expiresAt }\n```\nWithout a key, a business error is a plain ROLLBACK.\n\n### 4.3 Confirm — `POST /holds/:holdId/confirm`\n\n```\nBEGIN\n  [key] claim; SAVEPOINT biz\n  1. SELECT user_id, status FROM holds WHERE id=$h FOR NO KEY UPDATE\n     -> missing or user_id <> $u: 404 HOLD_NOT_FOUND\n     -> status 'expired': 409 HOLD_EXPIRED\n     -> status 'confirmed' or 'cancelled': 409 HOLD_NOT_ACTIVE\n  2. UPDATE holds SET status='confirmed'\n       WHERE id=$h AND status='active' AND expires_at > clock_timestamp()\n     -> 0 rows: 409 HOLD_EXPIRED\n  3. INSERT INTO bookings (event_id, hold_id, user_id) RETURNING id\n  4. UPDATE seats SET current_booking_id=$b, current_hold_id=NULL, updated_at=clock_timestamp()\n       WHERE event_id=$e AND current_hold_id=$h\n     -> rowcount <> count(hold_seats of $h): throw (500, full rollback; an invariant broke)\n  [key] store response\nCOMMIT -> 200 { bookingId, seatIds }\n```\n**The expiry decision is made in the step-2 UPDATE, a separate statement that runs after the lock is held.** This means `clock_timestamp()` is read after any lock wait, not before it. The lock serializes confirm against the worker on the same hold row: whichever transaction locks the row first wins, and the other one sees the winner's committed status.\n\n### 4.4 Cancel — `DELETE /holds/:holdId`\n\n```\nBEGIN\n  1. SELECT user_id FROM holds WHERE id=$h FOR NO KEY UPDATE\n     -> missing or not mine: 404 HOLD_NOT_FOUND\n  2. UPDATE holds SET status='cancelled'\n       WHERE id=$h AND status='active' AND expires_at > clock_timestamp()\n     -> 0 rows: 409 HOLD_NOT_ACTIVE (already confirmed, cancelled, expired, or past expiry)\nCOMMIT -> 204\n```\nSeats are not touched. This is how the R6/R7 conflict is resolved: the hold ends at once, and the worker releases the seats, waitlist first, within one poll interval of 500 ms. Until then the seats show as \"held\".\n\n### 4.5 Worker: release + offer (one transaction per hold)\n\n**Sweeper loop**, running in each of the 2 worker processes:\n```\nloop:\n  BEGIN\n  SELECT id FROM holds\n    WHERE ((status='active' AND expires_at <= clock_timestamp())\n        OR (status IN ('expired','cancelled') AND released_at IS NULL))\n      AND id <> ALL($poisoned)\n    ORDER BY expires_at LIMIT 1\n    FOR NO KEY UPDATE SKIP LOCKED\n  none -> COMMIT, sleep 500 ms\n  else -> releaseSteps(id); COMMIT\n  error -> ROLLBACK; attempts[id]++; on the 3rd failure add id to $poisoned and log an error\n```\n**Poison rows:** attempts are counted in memory, per worker process. Excluding a poisoned id from the claim stops it from being picked first forever. There is no counter table.\n\n**`releaseHold(holdId, hooks?)`** is exported for T2 and T3. It runs the same steps in its own transaction, but claims the hold by id with a blocking lock instead of `SKIP LOCKED`.\n\n**`releaseSteps`**, run with the hold row already locked:\n```\n1. UPDATE holds SET status='expired'\n     WHERE id=$h AND status='active' AND expires_at <= clock_timestamp()\n   SELECT status, released_at FROM holds WHERE id=$h\n   -> status 'active' (not due) or 'confirmed', or released_at set: no-op, return\n2. sections = SELECT DISTINCT s.section FROM hold_seats hs JOIN seats s USING (event_id, seat_id)\n              WHERE hs.hold_id=$h ORDER BY 1\n3. pg_advisory_xact_lock per section, in order\n   -- Serializes two releases in the same section. Without it, the second worker's seat SELECT\n   -- could start before the first commits, miss the seats the first returned to sale, and\n   -- under-count what fits. The second release must see the first one's result.\n4. SELECT ... FROM seats\n     WHERE event_id=$e AND section = ANY($sections)\n       AND (current_hold_id=$h OR (current_hold_id IS NULL AND current_booking_id IS NULL))\n     ORDER BY section, row_number, seat_number FOR NO KEY UPDATE\n   -- ONE sorted lock over the released seats and the free seats, before any seat write\n5. UPDATE seats SET current_hold_id=NULL, updated_at=clock_timestamp()\n     WHERE event_id=$e AND current_hold_id=$h\n6. for each section s (in order):\n     free = locked seats in s that are now free (in memory)\n     SELECT id, user_id, requested_seat_count FROM waitlist_entries\n       WHERE event_id=$e AND section=s AND status='waiting'\n       ORDER BY seq FOR NO KEY UPDATE                       -- serializes against waitlist cancel\n     for each entry, in seq order:\n       if count > |free|: skip (a later, smaller entry may still fit)\n       seats = lowest row that has `count` consecutive free seat numbers (lowest numbers first),\n               else the first `count` free seats in lock order\n       SAVEPOINT offer\n         INSERT holds (event_id, user_id, waitlist_entry_id, created_at, expires_at)  -- clock_timestamp() pattern\n           -> 23505 on holds_one_active_per_user: ROLLBACK TO SAVEPOINT offer; skip (entry stays waiting)\n         INSERT hold_seats ...\n         UPDATE seats SET current_hold_id=$offer, updated_at=clock_timestamp() WHERE ...\n         UPDATE waitlist_entries SET status='offered', offered_at=clock_timestamp() WHERE id=$entry\n       RELEASE SAVEPOINT offer\n       hooks.afterFirstOffer?.()        -- T3 throws here\n       free -= seats\n7. UPDATE holds SET released_at=clock_timestamp() WHERE id=$h\n```\nAny seats still free at commit are back on sale.\n\n**Why each piece happens exactly once:**\n- Everything above is one transaction, so a throw or a crash at any line rolls all of it back.\n- `released_at` is the guard: a second run on the same hold is a no-op.\n- `UNIQUE(holds.waitlist_entry_id)` stops a second offer to the same entry, even if the code is wrong.\n- The single seat column stops a seat from going to two entries.\n- Delivery is at least once (the sweeper picks up anything left behind). The effects happen exactly once.\n\n**Postgres setting:** `idle_in_transaction_session_timeout=30s`. Without it, a worker that hangs mid-transaction, instead of dying, keeps the hold row locked, `SKIP LOCKED` skips the row, and its seats stay held until TCP gives up on the connection.\n\n**Other worker duty:** every 10 minutes, `DELETE FROM idempotency_keys WHERE created_at < clock_timestamp() - interval '24 hours'`. Both workers may run it; that's harmless.\n\n### 4.6 Idempotency (POST /holds, POST /holds/:id/confirm)\n\n- **Hash:** `request_hash = sha256(method + ' ' + path-with-ids + '\\n' + canonicalJSON(body))`.\n  - canonicalJSON sorts object keys and keeps arrays as sent, so seat order matters.\n  - A missing body counts as `{}`.\n- **Lookup (read-only, before the limiter, outside any transaction):**\n  `SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE user_id=$u AND key=$k AND created_at > clock_timestamp() - interval '24 hours'`\n  - same hash: replay the stored status and body (no rate limit, no business logic).\n  - different hash: 422 IDEMPOTENCY_KEY_REUSED.\n  - not found (keys older than 24 h count as absent): continue.\n- **Claim, the first statement of the business transaction:**\n  ```\n  INSERT INTO idempotency_keys (user_id, key, request_hash, created_at)\n  VALUES ($u, $k, $hash, clock_timestamp())\n  ON CONFLICT (user_id, key) DO UPDATE\n    SET request_hash=EXCLUDED.request_hash, response_status=NULL, response_body=NULL, created_at=EXCLUDED.created_at\n    WHERE idempotency_keys.created_at <= clock_timestamp() - interval '24 hours'\n  RETURNING 1\n  ```\n  - No row returned means a concurrent request with the same key committed first; this INSERT waited on its lock. ROLLBACK, run the lookup again, then replay or return 422.\n- **`SAVEPOINT biz`, then the business steps:**\n  - success: `UPDATE idempotency_keys SET response_status, response_body`.\n  - domain error (404/409): `ROLLBACK TO SAVEPOINT biz`, then store the error response the same way.\n  - unexpected error (500): full ROLLBACK, nothing stored, so a retry with the same key executes again.\n- **\"Identical\"** means the same status code and the same body. The `X-Instance` header may differ between the two responses.\n\n### 4.7 Rate limiter (POST /holds)\n\n- **Key:** `rl:hold:{userId}`. A Lua script (atomic in Redis) runs:\n  1. `TIME` → `now_ms`.\n  2. `ZREMRANGEBYSCORE key -inf (now_ms - 60000)`.\n  3. `n = ZCARD key`.\n  4. If `n < 10`: `ZADD key now_ms \"{now_ms}:{requestUuid}\"` (a unique member, so same-millisecond requests aren't merged), `PEXPIRE key 60000`, and allow.\n  5. Otherwise: `oldest = ZRANGE key 0 0 WITHSCORES`, `retryAfter = max(1, ceil((oldest + 60000 - now_ms) / 1000))`, and answer 429 RATE_LIMITED with `Retry-After`.\n- 429s are not added to the window.\n- **Redis down:** 503 on POST /holds (fail closed). This is assumption A21 below.\n\n### 4.8 Waitlist and reads\n\n- **Join:**\n  - `INSERT waitlist_entries`; 23505 → 409 ALREADY_ON_WAITLIST.\n  - Section must be A–E and count 1–6, else 400.\n  - Position = `count(*)` of waiting entries in the section with `seq <= mine`.\n  - Joining does not trigger matching.\n- **Cancel:**\n  - `UPDATE waitlist_entries SET status='cancelled', cancelled_at=clock_timestamp() WHERE id=$id AND user_id=$u AND status <> 'cancelled'`.\n  - Not mine or missing → 404; otherwise 204. An already-cancelled entry also returns 204.\n  - The UPDATE's row lock serializes it against the worker's entry lock.\n- **Seats:** `held` if `current_hold_id` is set, `booked` if `current_booking_id` is set, `mine` if the current hold is mine, active and not past expiry, otherwise `free`.\n- **GET /me:**\n  - activeHold = `status='active' AND expires_at > clock_timestamp()`; `fromWaitlist = waitlist_entry_id IS NOT NULL`.\n  - bookings = `{ bookingId, seatIds, createdAt }`.\n  - waitlist = all of my entries; `position` is null unless the entry is waiting.\n- **GET /events** (added): lists events, so the page finds the seeded fixed-UUID event.\n- **GET /health:** pings Postgres and Redis and returns 200 with both statuses. Every response carries `X-Instance`.\n\n## 5. Rule -> mechanism -> test\n\n| Rule | Mechanism | Proof |\n|---|---|---|\n| R1 one owner per seat | one `current_hold_id` column, `CHECK (hold XOR booking)`, sorted `FOR NO KEY UPDATE` on seats | T1; load script DB check |\n| R2 one active hold per user | `holds_one_active_per_user` partial unique index + lazy expiry in create-hold | T4 (the 9 non-429s after the first get ACTIVE_HOLD_EXISTS) |\n| R3 all or nothing | lock all requested seats, check all, roll back, list every unavailable seat | T1 (asserts the `unavailable` list) |\n| R4 10 min, DB clock | one `clock_timestamp()` for both columns + CHECK constraint | constraint itself; T5 checks `expiresAt` |\n| R5 confirm vs expiry | both lock the hold row; decision in a conditional UPDATE using `clock_timestamp()` after the lock | T2 (50 runs, logs the confirm/expire split) |\n| R6 cancel | hold cancelled at once; worker releases | T3 setup uses cancel |\n| R7 waitlist offers | release + offer in one transaction; advisory lock per section; entry locks; adjacency picker | T3 |\n| R8 10/min across instances | Redis Lua sliding window, Redis `TIME` | T4 |\n| R9 idempotency | Postgres key row claimed in the business transaction + savepoint; read-only replay before the limiter | T5 (sequential and concurrent) |\n| R10 2 workers, exactly once | 2 worker containers, `SKIP LOCKED` claim, single transaction, `released_at` guard, `UNIQUE(waitlist_entry_id)` | T3 (throw variant), T2 (compose workers race too) |\n\n### Test notes\n- Each test file creates its own event and 500 seats by direct SQL. Business actions go through http://nginx. The DB is used only for setup, assertions and in-process worker calls.\n- **T1:** 200 distinct users, `Promise.all` through nginx. Asserts exactly one 201 and 199 × 409 SEAT_UNAVAILABLE, and that both `X-Instance` values were seen.\n- **T2:**\n  - For each of 50 runs: create a hold, shift both its timestamps so expiry is ~100 ms away (with jitter), then fire the HTTP confirm and an in-process `releaseHold(id)` near expiry. A not-yet-due release is a no-op; the compose workers are racing too.\n  - After things settle, assert exactly one of:\n    - confirmed + booking + all its seats on `current_booking_id`\n    - expired + `released_at` + no booking + no seat pointing at the hold.\n  - Print the split. If it's 50/0, the test isn't racing anything.\n- **T3 (throw variant):**\n  - Setup: section B full except for a user hold on 4 seats; waitlist entries w1(2), w2(2), w3(3).\n  - Cancel the hold, then immediately call `releaseHold(id, { afterFirstOffer: throw })`. Assert that the hook fired. If a compose worker got there first, repeat the scenario (up to 5×).\n  - Then call `releaseHold(id)` again, the restart.\n  - Assert:\n    - each seat appears in at most one active hold;\n    - every entry has at most one offer hold;\n    - w1 and w2 are offered, w3 is still waiting;\n    - the seats are consistent with hold_seats.\n- **T4:**\n  - 15 requests from one user via nginx, concurrently.\n  - Exactly 10 non-429s and 5 × 429 with `Retry-After` between 1 and 60.\n  - Both instances seen.\n- **T5:**\n  - The same body and key, sent twice sequentially, then twice concurrently with a new key.\n  - Identical status and body, and exactly one hold row in the DB.\n\n### Load script\n- 1,000 users start at random offsets within 10 s.\n- Each user: GET seats → pick 1–4 random free seats → hold → confirm on 201.\n- It prints:\n  - seats booked;\n  - double bookings, from the DB: `bookings ⋈ hold_seats` grouped by seat with count > 1, plus seats whose `current_booking_id` disagrees with hold_seats;\n  - failures by error code;\n  - p95 latency;\n  - total time.\n- It uses its own fresh event, so it can be re-run.\n\n## 6. Compose services and startup order\n\n| Service | Image / command | Depends on | Host port |\n|---|---|---|---|\n| postgres | postgres:17-alpine, `-c idle_in_transaction_session_timeout=30s`; healthcheck `pg_isready` | — | none |\n| redis | redis:7-alpine; healthcheck `redis-cli ping` | — | none |\n| migrate | backend: `node-pg-migrate up` then seed (idempotent, fixed event UUID); exits 0 | postgres healthy | none |\n| api1, api2 | backend: NestJS, `INSTANCE_ID=api1/api2`, pg pool 20; healthcheck `/health` | migrate completed, redis healthy | none |\n| worker1, worker2 | backend: worker loop, pg pool 5 | migrate completed | none |\n| nginx | nginx:alpine, round robin, keepalive; default `proxy_next_upstream` (does not retry POSTs) | api1 + api2 healthy | 8080 |\n| web | web image: `next start`, rewrites `/api/*` → `http://nginx/*` | nginx | 3000 |\n| tools | backend, profile `tools`: runs Vitest or the load script | — (checks `/health` first, fails fast with a clear message) | none |\n\nStartup order: postgres + redis → migrate → api ×2 + worker ×2 → nginx → web.\n\nConnection budget: 2×20 (api) + 2×5 (worker) + about 20 (tools) is under Postgres's default of 100 connections.\n\n`npm test` = `docker compose run --rm tools npm run test -w tests`. `npm run load` = `docker compose run --rm tools npm run load -w load`.\n\n## 7. Build order\n\nEach step ends with output shown to you, and you commit it.\n\n1. **Skeleton.**\n   - Workspaces, Dockerfile, compose with every service.\n   - nginx, migration 001 + seed, `/health` + `X-Instance`, a worker loop stub, a placeholder web page.\n   - The `tools` service, with a smoke test that sees both instances.\n   - Verified from clean: `docker compose down -v && docker compose up`.\n2. **Reads:** GET /events, /events/:id, /events/:id/seats; the error format; the X-User-Id guard.\n3. **Create hold**, then T1.\n4. **Confirm, cancel, and the worker release** (no waitlist yet), then T2.\n5. **Rate limiter**, then T4. Then **idempotency** (lookup before the limiter), then T5.\n6. **Waitlist** join/cancel, GET /me, offers inside the release transaction, then T3 (throw variant).\n7. **Load script.** I'll ask before the first full run.\n8. **Web page:** name, event time, seat grid with 1 s polling, hold/confirm/cancel with countdown, every error code, the waitlist and offer notice, bookings, EN/AR with RTL.\n9. **DESIGN.md and README.**\n   - \"Where the AI was wrong\" is kept up to date from step 1. Entries so far:\n     - `AT TIME ZONE` without the `TIMESTAMP` keyword: you caught it by running it.\n     - The worker's lock order deadlock: you caught it by reasoning about the lock order.\n   - NOTIFY goes in DESIGN.md as a later improvement.\n10. **If time allows:** the T3 SIGKILL variant.\n\n## 8. Assumptions (go into the README)\n\n| # | Assumption |\n|---|---|\n| A1 | R6/R7 conflict: a cancel ends the hold at once; a worker releases the seats, waitlist first, within the 500 ms poll. Until then they show as \"held\". |\n| A2 | R4: a hold is logically dead at `expires_at` (confirm is rejected from that instant); the seats are physically released within one poll interval. |\n| A3 | A seat bound to a dead hold that hasn't been released yet is not free to the public. It goes to the waitlist first. |\n| A4 | On release, the worker loops over waiting entries in join order and skips any that don't fit. Large groups can be starved; this follows from the brief's own rule. |\n| A5 | \"Fits the free seats\" means all free seats in the section, not only the released ones. |\n| A6 | A waitlisted user who has an active hold (including one past expiry that hasn't been processed yet) is skipped and stays waiting. |\n| A7 | An entry stays `offered` after its offer expires or is confirmed; it gets no second offer. The user may join again. |\n| A8 | T4 \"accepted\" means \"not 429\": 10 non-429 responses and 5 × 429. |\n| A9 | Every POST /holds that reaches the limiter counts, including ones that end in 400 or 409. Idempotent replays don't reach it. 429s are not counted. |\n| A10 | 404/409 responses are stored and replayed under an idempotency key for 24 h; 400s, 429s and 500s are not stored. |\n| A11 | An idempotency key is scoped to the user; the fingerprint includes the method and path. The 24 h runs from the first request; older keys count as absent. |\n| A12 | Confirming or cancelling someone else's hold → 404. Cancelling someone else's waitlist entry → 404. Cancelling an already-cancelled entry → 204. |\n| A13 | A missing or empty X-User-Id, or one over 50 characters (counted as code points), → 400 INVALID_REQUEST. Exact match, not trimmed. |\n| A14 | Unknown eventId → 404 EVENT_NOT_FOUND (a new code). |\n| A15 | `bookings` in GET /me is `[{ bookingId, seatIds, createdAt }]`. |\n| A16 | The seed uses a fixed event UUID; GET /events is added so the page can find it. |\n| A17 | Waitlist position is 1-based among waiting entries in that section, by join order; null once offered or cancelled. |\n| A18 | Load script: 1,000 users start at random offsets within 10 s, on a fresh event each run. |\n| A19 | Cancelling a hold that is past expiry but not yet processed → 409 HOLD_NOT_ACTIVE. |\n| A20 | A hold may span sections. On release, each affected section is matched separately, in alphabetical order. |\n| A21 | **New, please confirm.** Redis unavailable → POST /holds returns 503 (fail closed, because R8 is graded); other endpoints keep working. |\n| A22 | Two concurrent first-time requests with the same key both pass the limiter (2 slots used); only one executes. |\n| A23 | \"Identical responses\" means the same status and body; `X-Instance` may differ. |\n| A24 | Offer seats: the lowest row with enough consecutive seat numbers, lowest numbers first; otherwise the first free seats in (section, row, number) order. |\n| A25 | Poison holds: skipped after 3 failed attempts per worker process (so up to 6 in total), logged as errors; the count resets on restart. |\n| A26 | Seat ids in the hold response follow the request order. |\n"
}
````

**Tool result:**

```
File created successfully at: /home/own/shlenpower-seat-booking/PLAN.md (file state is current in your context — no need to Read it back)
```

**Tool call: Bash**

````
{
  "command": "cd /home/own/shlenpower-seat-booking && python3 - <<'PY'\nimport pathlib\np=pathlib.Path('PLAN.md'); sql=pathlib.Path.home().joinpath('Downloads/shlenpower-schema.sql').read_text().rstrip('\\n')\nt=p.read_text(); assert t.count('@@SCHEMA@@')==1\np.write_text(t.replace('@@SCHEMA@@','```sql\\n'+sql+'\\n```'))\nPY\ngrep -c 'CREATE TABLE' PLAN.md; grep -n '@@' PLAN.md; wc -l PLAN.md",
  "description": "Insert the schema SQL verbatim into PLAN.md"
}
````

**Tool result:**

```
7
502 PLAN.md
```

## Claude

PLAN.md is written at `/home/own/shlenpower-seat-booking/PLAN.md`. It covers everything you listed, and your schema is pasted in unchanged as migration 001. I've stopped there: no code, no git.

**Point 1: you're right.** Updating the released seats takes their row locks outside the sorted order, which produces exactly the deadlock you described. The plan now locks the released seats and the section's free seats in one sorted `SELECT … FOR NO KEY UPDATE` before any seat is written. I added two things you should check:
- **Holds can span more than one section,** so that lock covers every section the released hold touches.
- **I kept the per-section advisory lock, taken before that select, and I'm not just being cautious.** Without it, two workers releasing in the same section can overlap. The second worker's seat select may start before the first commits, miss the seats the first put back on sale, and count fewer free seats than there are. Nothing gets double-booked, but a waitlist entry can lose an offer it should have got.

**Schema review.** I applied it to a throwaway postgres:17 container:
- It loads cleanly, and `seat_id` generates as `B-10-7`.
- The 10-minute CHECK passes when both timestamps come from one `clock_timestamp()`, and it rejects a timestamp with millisecond precision coming from JS.
- The offer foreign key rejects an offer to a user who doesn't own the waitlist entry.
- Your `TIMESTAMP … AT TIME ZONE` expression gives 17:00Z.

Nothing needed changing. Four rules have to live in code because of it:
1. **Always compute both hold timestamps in SQL.** A value from JS breaks the CHECK.
2. **T2 has to shift `created_at` and `expires_at` together in one UPDATE,** or the CHECK rejects it.
3. **Every transaction locks seats in primary-key order.** Sorting by `seat_id` text would put B-10-1 before B-2-1, so there must be one agreed order.
4. **`seats.updated_at` has no trigger,** so every seat UPDATE sets it in code.

**Changes to agreed decisions** (CLAUDE.md asks me to flag these):
- **`FOR NO KEY UPDATE` instead of `FOR UPDATE`, everywhere.** Your composite foreign keys take `KEY SHARE` locks on the rows they reference, `FOR UPDATE` conflicts with those, and every update we make touches non-key columns only.
- **The expiry check is a conditional UPDATE in a separate statement, run after the lock is taken.** Otherwise `clock_timestamp()` could be read before the lock wait. This applies to confirm, cancel and the worker.
- **The worker inserts each waitlist offer under its own savepoint.** If the user already has an active hold, the duplicate-key error skips that entry instead of aborting the whole release. That would also count toward your 3-attempt poison limit.
- **The poison counter is an in-memory map in each worker.** Each worker allows 3 attempts, so up to 6 in total, and the count resets on restart. Poisoned ids are excluded from the sweeper's claim query; otherwise the oldest bad row would be picked first forever.

**Need your answer:**
- **A21:** if Redis is down, POST /holds returns 503 (fails closed) and the other endpoints keep working. I proposed this in my first answer, but it wasn't in the 1–18 list you approved.
- **A19–A26** are new assumptions that came out of writing the transactions step by step. They're in section 8 of the plan; please skim them.

The T2 and T3 test designs are untested ideas. In particular, T3 has to catch the in-process run racing the compose workers, so it asserts that the fault actually fired and repeats the scenario up to 5 times otherwise.

## User

One change to PLAN.md before step 1: the worker must be NestJS too, not plain Node (the brief requires NestJS, and a reviewer will read a plain-Node worker as half-compliant). Make it a second entrypoint in the same Nest project: worker.main.ts using NestFactory.createApplicationContext(WorkerModule), no HTTP server, sharing the db/config modules with the API. Same backend image, different command in compose. Remove apps/worker as a separate app. Update the layout and compose sections of PLAN.md.

**Tool call: Bash**

```
{
  "command": "grep -n -i 'worker\\|apps/\\|packages/' PLAN.md | grep -v '^\\s*$' | head -80",
  "description": "Find every worker/layout reference in PLAN.md"
}
```

**Tool result:**

```
11:Dockerfile                multi-stage: "backend" image (api, worker, migrate, tools) and "web" image
13:packages/db/              pg Pool factory, SQL migrations (node-pg-migrate, .sql files), seed script
14:apps/api/                 NestJS, plain pg (no ORM): controllers, X-User-Id guard, rate limiter, idempotency
15:apps/worker/              plain Node process: sweeper loop, releaseHold(), idempotency key cleanup
16:apps/web/                 Next.js page; rewrites /api/* -> http://nginx (same origin, no CORS)
136:-- Lookups treat rows older than 24 h as absent; the worker cleanup only reclaims space.
159:2. **Section advisory locks**: `pg_advisory_xact_lock(hashtext(event_id || ':' || section))`, in alphabetical section order. Only the worker takes these.
161:4. **Waitlist entry rows**: `FOR NO KEY UPDATE`, in `seq` order. Only the worker and waitlist cancel take these.
168:  - Scenario: create-hold holds B-1-1 and waits on B-9-1. The worker holds B-9-1 from its release UPDATE and waits on B-1-1.
170:  - Otherwise create-hold for user U holds U's pending entry in the unique index and waits on a seat, while the worker holds that seat and waits on U's index entry to create U's offer.
239:**The expiry decision is made in the step-2 UPDATE, a separate statement that runs after the lock is held.** This means `clock_timestamp()` is read after any lock wait, not before it. The lock serializes confirm against the worker on the same hold row: whichever transaction locks the row first wins, and the other one sees the winner's committed status.
253:Seats are not touched. This is how the R6/R7 conflict is resolved: the hold ends at once, and the worker releases the seats, waitlist first, within one poll interval of 500 ms. Until then the seats show as "held".
255:### 4.5 Worker: release + offer (one transaction per hold)
257:**Sweeper loop**, running in each of the 2 worker processes:
273:**Poison rows:** attempts are counted in memory, per worker process. Excluding a poisoned id from the claim stops it from being picked first forever. There is no counter table.
287:   -- Serializes two releases in the same section. Without it, the second worker's seat SELECT
328:**Postgres setting:** `idle_in_transaction_session_timeout=30s`. Without it, a worker that hangs mid-transaction, instead of dying, keeps the hold row locked, `SKIP LOCKED` skips the row, and its seats stay held until TCP gives up on the connection.
330:**Other worker duty:** every 10 minutes, `DELETE FROM idempotency_keys WHERE created_at < clock_timestamp() - interval '24 hours'`. Both workers may run it; that's harmless.
380:  - The UPDATE's row lock serializes it against the worker's entry lock.
398:| R6 cancel                   | hold cancelled at once; worker releases                                                                        | T3 setup uses cancel                                       |
402:| R10 2 workers, exactly once | 2 worker containers, `SKIP LOCKED` claim, single transaction, `released_at` guard, `UNIQUE(waitlist_entry_id)` | T3 (throw variant), T2 (compose workers race too)          |
406:- Each test file creates its own event and 500 seats by direct SQL. Business actions go through http://nginx. The DB is used only for setup, assertions and in-process worker calls.
409:  - For each of 50 runs: create a hold, shift both its timestamps so expiry is ~100 ms away (with jitter), then fire the HTTP confirm and an in-process `releaseHold(id)` near expiry. A not-yet-due release is a no-op; the compose workers are racing too.
416:  - Cancel the hold, then immediately call `releaseHold(id, { afterFirstOffer: throw })`. Assert that the hook fired. If a compose worker got there first, repeat the scenario (up to 5×).
451:| worker1, worker2 | backend: worker loop, pg pool 5                                                            | migrate completed                                           | none      |
456:Startup order: postgres + redis → migrate → api ×2 + worker ×2 → nginx → web.
458:Connection budget: 2×20 (api) + 2×5 (worker) + about 20 (tools) is under Postgres's default of 100 connections.
468:   - nginx, migration 001 + seed, `/health` + `X-Instance`, a worker loop stub, a placeholder web page.
473:4. **Confirm, cancel, and the worker release** (no waitlist yet), then T2.
481:     - The worker's lock order deadlock: you caught it by reasoning about the lock order.
489:| A1  | R6/R7 conflict: a cancel ends the hold at once; a worker releases the seats, waitlist first, within the 500 ms poll. Until then they show as "held".               |
492:| A4  | On release, the worker loops over waiting entries in join order and skips any that don't fit. Large groups can be starved; this follows from the brief's own rule. |
513:| A25 | Poison holds: skipped after 3 failed attempts per worker process (so up to 6 in total), logged as errors; the count resets on restart.                             |
```

**Tool call: Bash**

```
{
  "command": "sed -n 1,25p PLAN.md && echo ----- && sed -n 440,462p PLAN.md && grep -n 'packages/db\\|-w tests\\|-w load' PLAN.md",
  "description": "Show the layout and compose sections of PLAN.md"
}
```

**Tool result:**

````
# PLAN: Event Seat Booking Service

TASK.md is the source of truth. This file records the agreed design and the build order.
"Done" for any step means it was run against `docker compose up` and the output was shown.

## 1. Repo layout

```
package.json              npm workspaces; scripts: test, load (both: docker compose run --rm tools ...)
docker-compose.yml
Dockerfile                multi-stage: "backend" image (api, worker, migrate, tools) and "web" image
nginx/nginx.conf          upstream api1 + api2, round robin, port 80 (host 8080)
packages/db/              pg Pool factory, SQL migrations (node-pg-migrate, .sql files), seed script
apps/api/                 NestJS, plain pg (no ORM): controllers, X-User-Id guard, rate limiter, idempotency
apps/worker/              plain Node process: sweeper loop, releaseHold(), idempotency key cleanup
apps/web/                 Next.js page; rewrites /api/* -> http://nginx (same origin, no CORS)
tests/                    Vitest integration tests T1-T5 + helpers (per-test event fixture)
load/                     load script
PLAN.md  DESIGN.md  README.md
```

Tests and the load script run inside the `tools` container on the compose network. Only ports 8080 (nginx) and 3000 (web) are published.
Postgres and Redis get no host ports, which avoids the clash with whatever already uses 6379 on the host.

## 2. Schema
-----
  - total time.
- It uses its own fresh event, so it can be re-run.

## 6. Compose services and startup order

| Service          | Image / command                                                                            | Depends on                                                  | Host port |
| ---------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | --------- |
| postgres         | postgres:17-alpine, `-c idle_in_transaction_session_timeout=30s`; healthcheck `pg_isready` | —                                                           | none      |
| redis            | redis:7-alpine; healthcheck `redis-cli ping`                                               | —                                                           | none      |
| migrate          | backend: `node-pg-migrate up` then seed (idempotent, fixed event UUID); exits 0            | postgres healthy                                            | none      |
| api1, api2       | backend: NestJS, `INSTANCE_ID=api1/api2`, pg pool 20; healthcheck `/health`                | migrate completed, redis healthy                            | none      |
| worker1, worker2 | backend: worker loop, pg pool 5                                                            | migrate completed                                           | none      |
| nginx            | nginx:alpine, round robin, keepalive; default `proxy_next_upstream` (does not retry POSTs) | api1 + api2 healthy                                         | 8080      |
| web              | web image: `next start`, rewrites `/api/*` → `http://nginx/*`                              | nginx                                                       | 3000      |
| tools            | backend, profile `tools`: runs Vitest or the load script                                   | — (checks `/health` first, fails fast with a clear message) | none      |

Startup order: postgres + redis → migrate → api ×2 + worker ×2 → nginx → web.

Connection budget: 2×20 (api) + 2×5 (worker) + about 20 (tools) is under Postgres's default of 100 connections.

`npm test` = `docker compose run --rm tools npm run test -w tests`. `npm run load` = `docker compose run --rm tools npm run load -w load`.

## 7. Build order
13:packages/db/              pg Pool factory, SQL migrations (node-pg-migrate, .sql files), seed script
460:`npm test` = `docker compose run --rm tools npm run test -w tests`. `npm run load` = `docker compose run --rm tools npm run load -w load`.
````

**Tool call: Bash**

```
{
  "command": "python3 - <<'PY'\nimport pathlib\np=pathlib.Path('PLAN.md'); t=p.read_text()\ndef rep(old,new):\n    global t\n    assert t.count(old)==1, old[:60]; t=t.replace(old,new)\n\nrep('''Dockerfile                multi-stage: \"backend\" image (api, worker, migrate, tools) and \"web\" image\nnginx/nginx.conf          upstream api1 + api2, round robin, port 80 (host 8080)\npackages/db/              pg Pool factory, SQL migrations (node-pg-migrate, .sql files), seed script\napps/api/                 NestJS, plain pg (no ORM): controllers, X-User-Id guard, rate limiter, idempotency\napps/worker/              plain Node process: sweeper loop, releaseHold(), idempotency key cleanup\napps/web/                 Next.js page; rewrites /api/* -> http://nginx (same origin, no CORS)\n''','''Dockerfile                multi-stage: \"backend\" image (api, worker, migrate, tools) and \"web\" image\nnginx/nginx.conf          upstream api1 + api2, round robin, port 80 (host 8080)\napps/backend/             one NestJS project, plain pg (no ORM), two entrypoints:\n  migrations/             SQL migrations (node-pg-migrate, .sql files)\n  src/seed.ts             idempotent seed (fixed event UUID), run by the migrate service\n  src/db/                 DbModule: pg Pool provider (shared by both entrypoints)\n  src/config/             ConfigModule: env parsing (shared by both entrypoints)\n  src/main.ts             API entrypoint: NestFactory.create(AppModule), HTTP on :3000\n  src/app.module.ts       AppModule = DbModule + ConfigModule + RedisModule + HTTP feature modules\n                          (controllers, X-User-Id guard, rate limiter, idempotency)\n  src/worker.main.ts      worker entrypoint: NestFactory.createApplicationContext(WorkerModule), no HTTP server\n  src/worker/             WorkerModule = DbModule + ConfigModule + ReleaseService + SweeperService\n                          ReleaseService: releaseHold(holdId, hooks?) and the shared release steps\n                          SweeperService: starts the 500 ms loop on application bootstrap, stops it on shutdown;\n                          also runs the idempotency key cleanup\napps/web/                 Next.js page; rewrites /api/* -> http://nginx (same origin, no CORS)\n''')\nrep('''Tests and the load script run inside the `tools` container''','''The API and the worker are the same compiled project and the same image; compose picks the entrypoint\n(`node dist/main.js` or `node dist/worker.main.js`). The worker doesn't import RedisModule: Redis is only used by the rate limiter.\nT2/T3 construct `ReleaseService` directly with a pg Pool (`new ReleaseService(pool)`), so the tests call the same code the\nworker runs without starting a sweeper loop of their own.\n\nTests and the load script run inside the `tools` container''')\nrep('''| migrate          | backend: `node-pg-migrate up` then seed (idempotent, fixed event UUID); exits 0            |''',\n    '''| migrate          | backend: `node-pg-migrate up`, then `node dist/seed.js` (idempotent, fixed event UUID); exits 0 |''')\nrep('''| api1, api2       | backend: NestJS, `INSTANCE_ID=api1/api2`, pg pool 20; healthcheck `/health`                |''',\n    '''| api1, api2       | backend: `node dist/main.js`, `INSTANCE_ID=api1/api2`, pg pool 20; healthcheck `/health`   |''')\nrep('''| worker1, worker2 | backend: worker loop, pg pool 5                                                            | migrate completed                                           | none      |''',\n    '''| worker1, worker2 | backend: `node dist/worker.main.js` (Nest application context, no HTTP), `INSTANCE_ID=worker1/worker2`, pg pool 5; no healthcheck (no port); `restart: unless-stopped` | migrate completed | none |''')\nrep('''   - nginx, migration 001 + seed, `/health` + `X-Instance`, a worker loop stub, a placeholder web page.''',\n    '''   - nginx, migration 001 + seed, `/health` + `X-Instance`, a `worker.main.ts` stub (WorkerModule context whose sweeper only logs), a placeholder web page.''')\np.write_text(t)\nPY\ngrep -n 'apps/worker\\|packages/db\\|plain Node' PLAN.md; sed -n 6,40p PLAN.md; grep -n 'worker1, worker2\\|migrate  \\|api1, api2  ' PLAN.md",
  "description": "Update layout, compose and step-1 text for the Nest worker entrypoint"
}
```

**Tool result:**

````
## 1. Repo layout

```
package.json              npm workspaces; scripts: test, load (both: docker compose run --rm tools ...)
docker-compose.yml
Dockerfile                multi-stage: "backend" image (api, worker, migrate, tools) and "web" image
nginx/nginx.conf          upstream api1 + api2, round robin, port 80 (host 8080)
apps/backend/             one NestJS project, plain pg (no ORM), two entrypoints:
  migrations/             SQL migrations (node-pg-migrate, .sql files)
  src/seed.ts             idempotent seed (fixed event UUID), run by the migrate service
  src/db/                 DbModule: pg Pool provider (shared by both entrypoints)
  src/config/             ConfigModule: env parsing (shared by both entrypoints)
  src/main.ts             API entrypoint: NestFactory.create(AppModule), HTTP on :3000
  src/app.module.ts       AppModule = DbModule + ConfigModule + RedisModule + HTTP feature modules
                          (controllers, X-User-Id guard, rate limiter, idempotency)
  src/worker.main.ts      worker entrypoint: NestFactory.createApplicationContext(WorkerModule), no HTTP server
  src/worker/             WorkerModule = DbModule + ConfigModule + ReleaseService + SweeperService
                          ReleaseService: releaseHold(holdId, hooks?) and the shared release steps
                          SweeperService: starts the 500 ms loop on application bootstrap, stops it on shutdown;
                          also runs the idempotency key cleanup
apps/web/                 Next.js page; rewrites /api/* -> http://nginx (same origin, no CORS)
tests/                    Vitest integration tests T1-T5 + helpers (per-test event fixture)
load/                     load script
PLAN.md  DESIGN.md  README.md
```

The API and the worker are the same compiled project and the same image; compose picks the entrypoint
(`node dist/main.js` or `node dist/worker.main.js`). The worker doesn't import RedisModule: Redis is only used by the rate limiter.
T2/T3 construct `ReleaseService` directly with a pg Pool (`new ReleaseService(pool)`), so the tests call the same code the
worker runs without starting a sweeper loop of their own.

Tests and the load script run inside the `tools` container on the compose network. Only ports 8080 (nginx) and 3000 (web) are published.
Postgres and Redis get no host ports, which avoids the clash with whatever already uses 6379 on the host.

## 2. Schema
464:| migrate          | backend: `node-pg-migrate up`, then `node dist/seed.js` (idempotent, fixed event UUID); exits 0 | postgres healthy                                            | none      |
465:| api1, api2       | backend: `node dist/main.js`, `INSTANCE_ID=api1/api2`, pg pool 20; healthcheck `/health`   | migrate completed, redis healthy                            | none      |
466:| worker1, worker2 | backend: `node dist/worker.main.js` (Nest application context, no HTTP), `INSTANCE_ID=worker1/worker2`, pg pool 5; no healthcheck (no port); `restart: unless-stopped` | migrate completed | none |
````

## Claude

I updated the layout and compose sections of PLAN.md, plus one line in build step 1. `apps/worker` is gone, and nothing in the plan says "plain Node" any more.

**What the plan says now:**
- **One NestJS project** in `apps/backend`, with two entrypoints:
  - `src/main.ts` starts the API with `NestFactory.create(AppModule)`.
  - `src/worker.main.ts` starts the worker with `NestFactory.createApplicationContext(WorkerModule)`, which has no HTTP server.
- **Shared modules:** both entrypoints use the same `DbModule` (the pg pool) and `ConfigModule`. The worker doesn't import the Redis module, because only the rate limiter uses Redis.
- **WorkerModule** holds two services:
  - `ReleaseService` has `releaseHold()` and the release steps.
  - `SweeperService` starts the 500 ms loop when the app boots and stops it on shutdown. It also cleans up old idempotency keys.
- **Compose:** the same backend image runs as `node dist/main.js` (api1, api2), `node dist/worker.main.js` (worker1, worker2) and `node dist/seed.js` (migrate, after the migrations).
- **Step 1** now includes a `worker.main.ts` stub whose loop only logs.

**Choices I made that you should confirm:**
- **I renamed `apps/api` to `apps/backend`,** since one project now runs both the API and the worker.
- **I moved the migrations and the seed into `apps/backend` and dropped `packages/db`.** The database module now lives in the Nest project, so a separate package would hold only scripts.
- **T2 and T3 create `ReleaseService` directly with a pg pool.** That way the tests run the same release code as the worker without starting a second sweeper inside the test container.
- **The worker services have no healthcheck,** since they expose no port. I gave them `restart: unless-stopped` so a crashed worker comes back, which is the "crash, then restart" story R10 describes. Say if you'd rather leave the restart policy out.

I haven't re-read the rest of PLAN.md for wording that only made sense with a separate worker app. A search for `apps/worker`, `packages/db` and "plain Node" finds nothing.

## User



<pasted_content id="cf46">
Your four choices are approved (apps/backend, no packages/db, ReleaseService constructed directly in T2/T3, restart: unless-stopped on workers). A21 confirmed (503 on POST /holds when Redis is down). A19-A26 approved.

Fixes to PLAN.md:
1. Pipeline order becomes: X-User-Id check -> idempotency lookup -> rate limiter -> body validation -> transaction. Every hold request that passes the X-User-Id check counts toward R8, including ones that end in 400. Rewrite A9 to match.
2. Tests and the load script add a per-run random suffix to every user id and idempotency key, so reruns within 60 s (rate limit) or 24 h (keys) don't fail.
3. T2: set expires_at to a random offset between -50 ms and +50 ms of now for each run. The past half is the brief's literal case (confirm must always lose, seats released); the future half is the real race. Print the split for each half.
4. T3 SIGKILL variant moves into step 6, not "if time allows". The test spawns its own worker process (node dist/worker.main.js) with a fault env var and a specific hold id; it calls process.kill(process.pid, 'SIGKILL') after the first offer write, before commit. Assert that the kill happened, that the compose workers then complete the release, and the same invariants as the throw variant. Same retry-if-a-compose-worker-won approach. No fault flag on the compose workers.
5. Sweeper order: ORDER BY (status <> 'cancelled'), expires_at, so cancelled holds don't queue behind overdue expiries.
6. Add to §8: joining a waitlist does not trigger matching; a section can have free seats and waiting entries at the same time until the next release. Document it in the README too.
7. §3 lock order: list the idempotency key row as step 0.
8. worker.main.ts calls app.enableShutdownHooks() so the sweeper stops cleanly on docker stop.
9. Time box the web page (step 8) at 2 hours. Priority inside it: seat grid with polling, hold/confirm/cancel with countdown, error messages, waitlist and offer notice, then EN/AR with RTL.

Then re-read the whole of PLAN.md once for anything that still assumes a separate worker app, and stop. I'll commit before step 1.
</pasted_content id="cf46">


**Tool call: Read**

```
{
  "file_path": "/home/own/shlenpower-seat-booking/PLAN.md",
  "offset": 140
}
```

**Tool result:**

````
140	
141	CREATE TABLE idempotency_keys (
142	  user_id         varchar(50)  NOT NULL,
143	  key             varchar(255) NOT NULL,
144	  request_hash    varchar(64)  NOT NULL,
145	  response_status smallint,                         -- NULL until the response is stored (savepoint flow)
146	  response_body   jsonb,
147	  created_at      timestamptz  NOT NULL DEFAULT now(),
148	  PRIMARY KEY (user_id, key)
149	);
150	CREATE INDEX idempotency_cleanup ON idempotency_keys (created_at);
151	-- Lookups treat rows older than 24 h as absent; the worker cleanup only reclaims space.
152	```
153	
154	### Review notes (the schema stays as is; these rules go into the code)
155	
156	I checked it on postgres:17-alpine. It applies cleanly; `seat_id` generates as `B-10-7`; the 10-minute CHECK passes when both values come from one `clock_timestamp()`; the offer FK rejects an offer to a different user than the entry's; the seed expression gives 17:00Z.
157	
158	1. **Compute `created_at` and `expires_at` in SQL only.** A JS `Date` has millisecond precision, Postgres has microseconds. I checked that a JS-derived value breaks the CHECK.
159	2. **Tests that "reach expiry" must shift both columns in one UPDATE**, otherwise the CHECK rejects it:
160	   `UPDATE holds SET created_at = t - interval '10 minutes', expires_at = t FROM (SELECT clock_timestamp() + $delay AS t) c WHERE id = $1`.
161	3. **Use the seat lock order key: the PK `(section, row_number, seat_number)`**, everywhere. Sorting `seat_id` as text would put `B-10-1` before `B-2-1`. That would still be consistent, but there must be exactly one order, and the PK is it.
162	4. **Lock rows with `FOR NO KEY UPDATE`, never `FOR UPDATE`.** Every FK check (hold_seats→seats, seats→holds, bookings→holds, holds→waitlist_entries) takes `FOR KEY SHARE` on the row it references. `FOR UPDATE` conflicts with that lock; `FOR NO KEY UPDATE` does not. Every update we make changes non-key columns only.
163	5. **`seats.updated_at` has no trigger.** Every seat UPDATE sets it to `clock_timestamp()` in code.
164	6. **Composite FKs are MATCH SIMPLE.** When `waitlist_entry_id` is NULL, the offer FK is not checked. That is intended for user holds.
165	7. **Nothing ties `seats.current_hold_id` to `hold_seats`.** That consistency is a code invariant: confirm asserts the row count, and the load script's consistency query checks it.
166	8. **The double-booking check is meaningful.** `bookings ⋈ hold_seats GROUP BY event_id, seat_id HAVING count(*) > 1` is not protected by any constraint, so it can actually find something.
167	9. **`idempotency_keys.created_at` defaults to `now()`.** The code always sets `clock_timestamp()` explicitly.
168	
169	## 3. Lock order (global)
170	
171	Every transaction acquires locks in this order, skipping the steps it doesn't need:
172	
173	1. **Hold row(s)**: `SELECT ... FROM holds ... FOR NO KEY UPDATE`.
174	2. **Section advisory locks**: `pg_advisory_xact_lock(hashtext(event_id || ':' || section))`, in alphabetical section order. Only the worker takes these.
175	3. **Seat rows**: one `SELECT ... ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`, which locks every seat the transaction will touch, before any seat UPDATE.
176	4. **Waitlist entry rows**: `FOR NO KEY UPDATE`, in `seq` order. Only the worker and waitlist cancel take these.
177	5. **INSERT of new hold rows.** This takes the `holds_one_active_per_user` index entry.
178	
179	The rules that follow from this order:
180	
181	- **A seat UPDATE never comes before the sorted seat SELECT of the same transaction.**
182	  - The earlier design (update the released seats, then lock the free seats) deadlocks.
183	  - Scenario: create-hold holds B-1-1 and waits on B-9-1. The worker holds B-9-1 from its release UPDATE and waits on B-1-1.
184	- **A hold INSERT always comes after the seat locks.**
185	  - Otherwise create-hold for user U holds U's pending entry in the unique index and waits on a seat, while the worker holds that seat and waits on U's index entry to create U's offer.
186	- **Create-hold lazily expires the user's own old hold before it locks any seat.** That puts the hold row first, matching the order above.
187	
188	## 4. Transactions, step by step
189	
190	All transactions run at READ COMMITTED.
191	
192	### 4.1 Request pipeline (API), in order
193	
194	1. X-User-Id: present, 1–50 characters (counted as code points). Otherwise 400 INVALID_REQUEST.
195	2. Route validation, done in code before any transaction:
196	   - eventId exists, else 404 EVENT_NOT_FOUND.
197	   - seatIds: 1–6 items, no duplicates, each matching `^[A-E]-(10|[1-9])-(10|[1-9])$`, else 400.
198	   - holdId is a uuid, else 404.
199	   - Idempotency-Key, if present, is 1–255 characters, else 400.
200	   - No 400 is ever stored under an idempotency key.
201	3. If an Idempotency-Key is present (POST /holds, POST /holds/:id/confirm): run the read-only lookup (§4.6). It either replays, returns 422, or the request continues.
202	4. Rate limiter, POST /holds only (§4.7). A replay never reaches it.
203	5. The business transaction, which includes the idempotency claim when a key is present.
204	
205	### 4.2 Create hold — `POST /events/:eventId/holds`
206	
207	```
208	BEGIN
209	  [key] claim idempotency row (§4.6); SAVEPOINT biz
210	  1. UPDATE holds SET status='expired'
211	       WHERE event_id=$e AND user_id=$u AND status='active' AND expires_at <= clock_timestamp()
212	     -- lazy expiry of the user's own dead hold; locks that hold row before any seat
213	  2. SELECT 1 FROM holds WHERE event_id=$e AND user_id=$u AND status='active'
214	     -> found: 409 ACTIVE_HOLD_EXISTS
215	  3. SELECT seat_id, current_hold_id, current_booking_id FROM seats
216	       WHERE event_id=$e AND seat_id = ANY($ids)
217	       ORDER BY section, row_number, seat_number FOR NO KEY UPDATE
218	     -> any row with current_hold_id or current_booking_id set:
219	        409 SEAT_UNAVAILABLE, "unavailable" = every such seat
220	        (a seat bound to a dead, unreleased hold counts as unavailable: it belongs to the waitlist first)
221	  4. INSERT INTO holds (event_id, user_id, created_at, expires_at)
222	       SELECT $e, $u, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
223	       RETURNING id, expires_at
224	     -> 23505 on holds_one_active_per_user: 409 ACTIVE_HOLD_EXISTS (step 2 raced)
225	  5. INSERT INTO hold_seats (hold_id, event_id, seat_id) ...one row per seat
226	  6. UPDATE seats SET current_hold_id=$h, updated_at=clock_timestamp()
227	       WHERE event_id=$e AND seat_id = ANY($ids)          -- assert rowcount = n
228	  [key] store response (success, or the 409 after ROLLBACK TO SAVEPOINT biz)
229	COMMIT -> 201 { holdId, seatIds, status: "active", expiresAt }
230	```
231	
232	Without a key, a business error is a plain ROLLBACK.
233	
234	### 4.3 Confirm — `POST /holds/:holdId/confirm`
235	
236	```
237	BEGIN
238	  [key] claim; SAVEPOINT biz
239	  1. SELECT user_id, status FROM holds WHERE id=$h FOR NO KEY UPDATE
240	     -> missing or user_id <> $u: 404 HOLD_NOT_FOUND
241	     -> status 'expired': 409 HOLD_EXPIRED
242	     -> status 'confirmed' or 'cancelled': 409 HOLD_NOT_ACTIVE
243	  2. UPDATE holds SET status='confirmed'
244	       WHERE id=$h AND status='active' AND expires_at > clock_timestamp()
245	     -> 0 rows: 409 HOLD_EXPIRED
246	  3. INSERT INTO bookings (event_id, hold_id, user_id) RETURNING id
247	  4. UPDATE seats SET current_booking_id=$b, current_hold_id=NULL, updated_at=clock_timestamp()
248	       WHERE event_id=$e AND current_hold_id=$h
249	     -> rowcount <> count(hold_seats of $h): throw (500, full rollback; an invariant broke)
250	  [key] store response
251	COMMIT -> 200 { bookingId, seatIds }
252	```
253	
254	**The expiry decision is made in the step-2 UPDATE, a separate statement that runs after the lock is held.** This means `clock_timestamp()` is read after any lock wait, not before it. The lock serializes confirm against the worker on the same hold row: whichever transaction locks the row first wins, and the other one sees the winner's committed status.
255	
256	### 4.4 Cancel — `DELETE /holds/:holdId`
257	
258	```
259	BEGIN
260	  1. SELECT user_id FROM holds WHERE id=$h FOR NO KEY UPDATE
261	     -> missing or not mine: 404 HOLD_NOT_FOUND
262	  2. UPDATE holds SET status='cancelled'
263	       WHERE id=$h AND status='active' AND expires_at > clock_timestamp()
264	     -> 0 rows: 409 HOLD_NOT_ACTIVE (already confirmed, cancelled, expired, or past expiry)
265	COMMIT -> 204
266	```
267	
268	Seats are not touched. This is how the R6/R7 conflict is resolved: the hold ends at once, and the worker releases the seats, waitlist first, within one poll interval of 500 ms. Until then the seats show as "held".
269	
270	### 4.5 Worker: release + offer (one transaction per hold)
271	
272	**Sweeper loop**, running in each of the 2 worker processes:
273	
274	```
275	loop:
276	  BEGIN
277	  SELECT id FROM holds
278	    WHERE ((status='active' AND expires_at <= clock_timestamp())
279	        OR (status IN ('expired','cancelled') AND released_at IS NULL))
280	      AND id <> ALL($poisoned)
281	    ORDER BY expires_at LIMIT 1
282	    FOR NO KEY UPDATE SKIP LOCKED
283	  none -> COMMIT, sleep 500 ms
284	  else -> releaseSteps(id); COMMIT
285	  error -> ROLLBACK; attempts[id]++; on the 3rd failure add id to $poisoned and log an error
286	```
287	
288	**Poison rows:** attempts are counted in memory, per worker process. Excluding a poisoned id from the claim stops it from being picked first forever. There is no counter table.
289	
290	**`releaseHold(holdId, hooks?)`** is exported for T2 and T3. It runs the same steps in its own transaction, but claims the hold by id with a blocking lock instead of `SKIP LOCKED`.
291	
292	**`releaseSteps`**, run with the hold row already locked:
293	
294	```
295	1. UPDATE holds SET status='expired'
296	     WHERE id=$h AND status='active' AND expires_at <= clock_timestamp()
297	   SELECT status, released_at FROM holds WHERE id=$h
298	   -> status 'active' (not due) or 'confirmed', or released_at set: no-op, return
299	2. sections = SELECT DISTINCT s.section FROM hold_seats hs JOIN seats s USING (event_id, seat_id)
300	              WHERE hs.hold_id=$h ORDER BY 1
301	3. pg_advisory_xact_lock per section, in order
302	   -- Serializes two releases in the same section. Without it, the second worker's seat SELECT
303	   -- could start before the first commits, miss the seats the first returned to sale, and
304	   -- under-count what fits. The second release must see the first one's result.
305	4. SELECT ... FROM seats
306	     WHERE event_id=$e AND section = ANY($sections)
307	       AND (current_hold_id=$h OR (current_hold_id IS NULL AND current_booking_id IS NULL))
308	     ORDER BY section, row_number, seat_number FOR NO KEY UPDATE
309	   -- ONE sorted lock over the released seats and the free seats, before any seat write
310	5. UPDATE seats SET current_hold_id=NULL, updated_at=clock_timestamp()
311	     WHERE event_id=$e AND current_hold_id=$h
312	6. for each section s (in order):
313	     free = locked seats in s that are now free (in memory)
314	     SELECT id, user_id, requested_seat_count FROM waitlist_entries
315	       WHERE event_id=$e AND section=s AND status='waiting'
316	       ORDER BY seq FOR NO KEY UPDATE                       -- serializes against waitlist cancel
317	     for each entry, in seq order:
318	       if count > |free|: skip (a later, smaller entry may still fit)
319	       seats = lowest row that has `count` consecutive free seat numbers (lowest numbers first),
320	               else the first `count` free seats in lock order
321	       SAVEPOINT offer
322	         INSERT holds (event_id, user_id, waitlist_entry_id, created_at, expires_at)  -- clock_timestamp() pattern
323	           -> 23505 on holds_one_active_per_user: ROLLBACK TO SAVEPOINT offer; skip (entry stays waiting)
324	         INSERT hold_seats ...
325	         UPDATE seats SET current_hold_id=$offer, updated_at=clock_timestamp() WHERE ...
326	         UPDATE waitlist_entries SET status='offered', offered_at=clock_timestamp() WHERE id=$entry
327	       RELEASE SAVEPOINT offer
328	       hooks.afterFirstOffer?.()        -- T3 throws here
329	       free -= seats
330	7. UPDATE holds SET released_at=clock_timestamp() WHERE id=$h
331	```
332	
333	Any seats still free at commit are back on sale.
334	
335	**Why each piece happens exactly once:**
336	
337	- Everything above is one transaction, so a throw or a crash at any line rolls all of it back.
338	- `released_at` is the guard: a second run on the same hold is a no-op.
339	- `UNIQUE(holds.waitlist_entry_id)` stops a second offer to the same entry, even if the code is wrong.
340	- The single seat column stops a seat from going to two entries.
341	- Delivery is at least once (the sweeper picks up anything left behind). The effects happen exactly once.
342	
343	**Postgres setting:** `idle_in_transaction_session_timeout=30s`. Without it, a worker that hangs mid-transaction, instead of dying, keeps the hold row locked, `SKIP LOCKED` skips the row, and its seats stay held until TCP gives up on the connection.
344	
345	**Other worker duty:** every 10 minutes, `DELETE FROM idempotency_keys WHERE created_at < clock_timestamp() - interval '24 hours'`. Both workers may run it; that's harmless.
346	
347	### 4.6 Idempotency (POST /holds, POST /holds/:id/confirm)
348	
349	- **Hash:** `request_hash = sha256(method + ' ' + path-with-ids + '\n' + canonicalJSON(body))`.
350	  - canonicalJSON sorts object keys and keeps arrays as sent, so seat order matters.
351	  - A missing body counts as `{}`.
352	- **Lookup (read-only, before the limiter, outside any transaction):**
353	  `SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE user_id=$u AND key=$k AND created_at > clock_timestamp() - interval '24 hours'`
354	  - same hash: replay the stored status and body (no rate limit, no business logic).
355	  - different hash: 422 IDEMPOTENCY_KEY_REUSED.
356	  - not found (keys older than 24 h count as absent): continue.
357	- **Claim, the first statement of the business transaction:**
358	  ```
359	  INSERT INTO idempotency_keys (user_id, key, request_hash, created_at)
360	  VALUES ($u, $k, $hash, clock_timestamp())
361	  ON CONFLICT (user_id, key) DO UPDATE
362	    SET request_hash=EXCLUDED.request_hash, response_status=NULL, response_body=NULL, created_at=EXCLUDED.created_at
363	    WHERE idempotency_keys.created_at <= clock_timestamp() - interval '24 hours'
364	  RETURNING 1
365	  ```
366	
367	  - No row returned means a concurrent request with the same key committed first; this INSERT waited on its lock. ROLLBACK, run the lookup again, then replay or return 422.
368	- **`SAVEPOINT biz`, then the business steps:**
369	  - success: `UPDATE idempotency_keys SET response_status, response_body`.
370	  - domain error (404/409): `ROLLBACK TO SAVEPOINT biz`, then store the error response the same way.
371	  - unexpected error (500): full ROLLBACK, nothing stored, so a retry with the same key executes again.
372	- **"Identical"** means the same status code and the same body. The `X-Instance` header may differ between the two responses.
373	
374	### 4.7 Rate limiter (POST /holds)
375	
376	- **Key:** `rl:hold:{userId}`. A Lua script (atomic in Redis) runs:
377	  1. `TIME` → `now_ms`.
378	  2. `ZREMRANGEBYSCORE key -inf (now_ms - 60000)`.
379	  3. `n = ZCARD key`.
380	  4. If `n < 10`: `ZADD key now_ms "{now_ms}:{requestUuid}"` (a unique member, so same-millisecond requests aren't merged), `PEXPIRE key 60000`, and allow.
381	  5. Otherwise: `oldest = ZRANGE key 0 0 WITHSCORES`, `retryAfter = max(1, ceil((oldest + 60000 - now_ms) / 1000))`, and answer 429 RATE_LIMITED with `Retry-After`.
382	- 429s are not added to the window.
383	- **Redis down:** 503 on POST /holds (fail closed). This is assumption A21 below.
384	
385	### 4.8 Waitlist and reads
386	
387	- **Join:**
388	  - `INSERT waitlist_entries`; 23505 → 409 ALREADY_ON_WAITLIST.
389	  - Section must be A–E and count 1–6, else 400.
390	  - Position = `count(*)` of waiting entries in the section with `seq <= mine`.
391	  - Joining does not trigger matching.
392	- **Cancel:**
393	  - `UPDATE waitlist_entries SET status='cancelled', cancelled_at=clock_timestamp() WHERE id=$id AND user_id=$u AND status <> 'cancelled'`.
394	  - Not mine or missing → 404; otherwise 204. An already-cancelled entry also returns 204.
395	  - The UPDATE's row lock serializes it against the worker's entry lock.
396	- **Seats:** `held` if `current_hold_id` is set, `booked` if `current_booking_id` is set, `mine` if the current hold is mine, active and not past expiry, otherwise `free`.
397	- **GET /me:**
398	  - activeHold = `status='active' AND expires_at > clock_timestamp()`; `fromWaitlist = waitlist_entry_id IS NOT NULL`.
399	  - bookings = `{ bookingId, seatIds, createdAt }`.
400	  - waitlist = all of my entries; `position` is null unless the entry is waiting.
401	- **GET /events** (added): lists events, so the page finds the seeded fixed-UUID event.
402	- **GET /health:** pings Postgres and Redis and returns 200 with both statuses. Every response carries `X-Instance`.
403	
404	## 5. Rule -> mechanism -> test
405	
406	| Rule                        | Mechanism                                                                                                      | Proof                                                      |
407	| --------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
408	| R1 one owner per seat       | one `current_hold_id` column, `CHECK (hold XOR booking)`, sorted `FOR NO KEY UPDATE` on seats                  | T1; load script DB check                                   |
409	| R2 one active hold per user | `holds_one_active_per_user` partial unique index + lazy expiry in create-hold                                  | T4 (the 9 non-429s after the first get ACTIVE_HOLD_EXISTS) |
410	| R3 all or nothing           | lock all requested seats, check all, roll back, list every unavailable seat                                    | T1 (asserts the `unavailable` list)                        |
411	| R4 10 min, DB clock         | one `clock_timestamp()` for both columns + CHECK constraint                                                    | constraint itself; T5 checks `expiresAt`                   |
412	| R5 confirm vs expiry        | both lock the hold row; decision in a conditional UPDATE using `clock_timestamp()` after the lock              | T2 (50 runs, logs the confirm/expire split)                |
413	| R6 cancel                   | hold cancelled at once; worker releases                                                                        | T3 setup uses cancel                                       |
414	| R7 waitlist offers          | release + offer in one transaction; advisory lock per section; entry locks; adjacency picker                   | T3                                                         |
415	| R8 10/min across instances  | Redis Lua sliding window, Redis `TIME`                                                                         | T4                                                         |
416	| R9 idempotency              | Postgres key row claimed in the business transaction + savepoint; read-only replay before the limiter          | T5 (sequential and concurrent)                             |
417	| R10 2 workers, exactly once | 2 worker containers, `SKIP LOCKED` claim, single transaction, `released_at` guard, `UNIQUE(waitlist_entry_id)` | T3 (throw variant), T2 (compose workers race too)          |
418	
419	### Test notes
420	
421	- Each test file creates its own event and 500 seats by direct SQL. Business actions go through http://nginx. The DB is used only for setup, assertions and in-process worker calls.
422	- **T1:** 200 distinct users, `Promise.all` through nginx. Asserts exactly one 201 and 199 × 409 SEAT_UNAVAILABLE, and that both `X-Instance` values were seen.
423	- **T2:**
424	  - For each of 50 runs: create a hold, shift both its timestamps so expiry is ~100 ms away (with jitter), then fire the HTTP confirm and an in-process `releaseHold(id)` near expiry. A not-yet-due release is a no-op; the compose workers are racing too.
425	  - After things settle, assert exactly one of:
426	    - confirmed + booking + all its seats on `current_booking_id`
427	    - expired + `released_at` + no booking + no seat pointing at the hold.
428	  - Print the split. If it's 50/0, the test isn't racing anything.
429	- **T3 (throw variant):**
430	  - Setup: section B full except for a user hold on 4 seats; waitlist entries w1(2), w2(2), w3(3).
431	  - Cancel the hold, then immediately call `releaseHold(id, { afterFirstOffer: throw })`. Assert that the hook fired. If a compose worker got there first, repeat the scenario (up to 5×).
432	  - Then call `releaseHold(id)` again, the restart.
433	  - Assert:
434	    - each seat appears in at most one active hold;
435	    - every entry has at most one offer hold;
436	    - w1 and w2 are offered, w3 is still waiting;
437	    - the seats are consistent with hold_seats.
438	- **T4:**
439	  - 15 requests from one user via nginx, concurrently.
440	  - Exactly 10 non-429s and 5 × 429 with `Retry-After` between 1 and 60.
441	  - Both instances seen.
442	- **T5:**
443	  - The same body and key, sent twice sequentially, then twice concurrently with a new key.
444	  - Identical status and body, and exactly one hold row in the DB.
445	
446	### Load script
447	
448	- 1,000 users start at random offsets within 10 s.
449	- Each user: GET seats → pick 1–4 random free seats → hold → confirm on 201.
450	- It prints:
451	  - seats booked;
452	  - double bookings, from the DB: `bookings ⋈ hold_seats` grouped by seat with count > 1, plus seats whose `current_booking_id` disagrees with hold_seats;
453	  - failures by error code;
454	  - p95 latency;
455	  - total time.
456	- It uses its own fresh event, so it can be re-run.
457	
458	## 6. Compose services and startup order
459	
460	| Service          | Image / command                                                                            | Depends on                                                  | Host port |
461	| ---------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | --------- |
462	| postgres         | postgres:17-alpine, `-c idle_in_transaction_session_timeout=30s`; healthcheck `pg_isready` | —                                                           | none      |
463	| redis            | redis:7-alpine; healthcheck `redis-cli ping`                                               | —                                                           | none      |
464	| migrate          | backend: `node-pg-migrate up`, then `node dist/seed.js` (idempotent, fixed event UUID); exits 0 | postgres healthy                                            | none      |
465	| api1, api2       | backend: `node dist/main.js`, `INSTANCE_ID=api1/api2`, pg pool 20; healthcheck `/health`   | migrate completed, redis healthy                            | none      |
466	| worker1, worker2 | backend: `node dist/worker.main.js` (Nest application context, no HTTP), `INSTANCE_ID=worker1/worker2`, pg pool 5; no healthcheck (no port); `restart: unless-stopped` | migrate completed | none |
467	| nginx            | nginx:alpine, round robin, keepalive; default `proxy_next_upstream` (does not retry POSTs) | api1 + api2 healthy                                         | 8080      |
468	| web              | web image: `next start`, rewrites `/api/*` → `http://nginx/*`                              | nginx                                                       | 3000      |
469	| tools            | backend, profile `tools`: runs Vitest or the load script                                   | — (checks `/health` first, fails fast with a clear message) | none      |
470	
471	Startup order: postgres + redis → migrate → api ×2 + worker ×2 → nginx → web.
472	
473	Connection budget: 2×20 (api) + 2×5 (worker) + about 20 (tools) is under Postgres's default of 100 connections.
474	
475	`npm test` = `docker compose run --rm tools npm run test -w tests`. `npm run load` = `docker compose run --rm tools npm run load -w load`.
476	
477	## 7. Build order
478	
479	Each step ends with output shown to you, and you commit it.
480	
481	1. **Skeleton.**
482	   - Workspaces, Dockerfile, compose with every service.
483	   - nginx, migration 001 + seed, `/health` + `X-Instance`, a `worker.main.ts` stub (WorkerModule context whose sweeper only logs), a placeholder web page.
484	   - The `tools` service, with a smoke test that sees both instances.
485	   - Verified from clean: `docker compose down -v && docker compose up`.
486	2. **Reads:** GET /events, /events/:id, /events/:id/seats; the error format; the X-User-Id guard.
487	3. **Create hold**, then T1.
488	4. **Confirm, cancel, and the worker release** (no waitlist yet), then T2.
489	5. **Rate limiter**, then T4. Then **idempotency** (lookup before the limiter), then T5.
490	6. **Waitlist** join/cancel, GET /me, offers inside the release transaction, then T3 (throw variant).
491	7. **Load script.** I'll ask before the first full run.
492	8. **Web page:** name, event time, seat grid with 1 s polling, hold/confirm/cancel with countdown, every error code, the waitlist and offer notice, bookings, EN/AR with RTL.
493	9. **DESIGN.md and README.**
494	   - "Where the AI was wrong" is kept up to date from step 1. Entries so far:
495	     - `AT TIME ZONE` without the `TIMESTAMP` keyword: you caught it by running it.
496	     - The worker's lock order deadlock: you caught it by reasoning about the lock order.
497	   - NOTIFY goes in DESIGN.md as a later improvement.
498	10. **If time allows:** the T3 SIGKILL variant.
499	
500	## 8. Assumptions (go into the README)
501	
502	| #   | Assumption                                                                                                                                                         |
503	| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
504	| A1  | R6/R7 conflict: a cancel ends the hold at once; a worker releases the seats, waitlist first, within the 500 ms poll. Until then they show as "held".               |
505	| A2  | R4: a hold is logically dead at `expires_at` (confirm is rejected from that instant); the seats are physically released within one poll interval.                  |
506	| A3  | A seat bound to a dead hold that hasn't been released yet is not free to the public. It goes to the waitlist first.                                                |
507	| A4  | On release, the worker loops over waiting entries in join order and skips any that don't fit. Large groups can be starved; this follows from the brief's own rule. |
508	| A5  | "Fits the free seats" means all free seats in the section, not only the released ones.                                                                             |
509	| A6  | A waitlisted user who has an active hold (including one past expiry that hasn't been processed yet) is skipped and stays waiting.                                  |
510	| A7  | An entry stays `offered` after its offer expires or is confirmed; it gets no second offer. The user may join again.                                                |
511	| A8  | T4 "accepted" means "not 429": 10 non-429 responses and 5 × 429.                                                                                                   |
512	| A9  | Every POST /holds that reaches the limiter counts, including ones that end in 400 or 409. Idempotent replays don't reach it. 429s are not counted.                 |
513	| A10 | 404/409 responses are stored and replayed under an idempotency key for 24 h; 400s, 429s and 500s are not stored.                                                   |
514	| A11 | An idempotency key is scoped to the user; the fingerprint includes the method and path. The 24 h runs from the first request; older keys count as absent.          |
515	| A12 | Confirming or cancelling someone else's hold → 404. Cancelling someone else's waitlist entry → 404. Cancelling an already-cancelled entry → 204.                   |
516	| A13 | A missing or empty X-User-Id, or one over 50 characters (counted as code points), → 400 INVALID_REQUEST. Exact match, not trimmed.                                 |
517	| A14 | Unknown eventId → 404 EVENT_NOT_FOUND (a new code).                                                                                                                |
518	| A15 | `bookings` in GET /me is `[{ bookingId, seatIds, createdAt }]`.                                                                                                    |
519	| A16 | The seed uses a fixed event UUID; GET /events is added so the page can find it.                                                                                    |
520	| A17 | Waitlist position is 1-based among waiting entries in that section, by join order; null once offered or cancelled.                                                 |
521	| A18 | Load script: 1,000 users start at random offsets within 10 s, on a fresh event each run.                                                                           |
522	| A19 | Cancelling a hold that is past expiry but not yet processed → 409 HOLD_NOT_ACTIVE.                                                                                 |
523	| A20 | A hold may span sections. On release, each affected section is matched separately, in alphabetical order.                                                          |
524	| A21 | **New, please confirm.** Redis unavailable → POST /holds returns 503 (fail closed, because R8 is graded); other endpoints keep working.                            |
525	| A22 | Two concurrent first-time requests with the same key both pass the limiter (2 slots used); only one executes.                                                      |
526	| A23 | "Identical responses" means the same status and body; `X-Instance` may differ.                                                                                     |
527	| A24 | Offer seats: the lowest row with enough consecutive seat numbers, lowest numbers first; otherwise the first free seats in (section, row, number) order.            |
528	| A25 | Poison holds: skipped after 3 failed attempts per worker process (so up to 6 in total), logged as errors; the count resets on restart.                             |
529	| A26 | Seat ids in the hold response follow the request order.                                                                                                            |
530
````

**Tool call: Bash**

```
{
  "command": "python3 - <<'PY'\nimport pathlib,re\np=pathlib.Path('PLAN.md'); t=p.read_text()\ndef rep(old,new):\n    global t\n    assert t.count(old)==1, old[:70]; t=t.replace(old,new)\n\n# layout: sweeper started explicitly by worker.main.ts; fault mode for T3 SIGKILL\nrep('''  src/worker.main.ts      worker entrypoint: NestFactory.createApplicationContext(WorkerModule), no HTTP server\n  src/worker/             WorkerModule = DbModule + ConfigModule + ReleaseService + SweeperService\n                          ReleaseService: releaseHold(holdId, hooks?) and the shared release steps\n                          SweeperService: starts the 500 ms loop on application bootstrap, stops it on shutdown;\n                          also runs the idempotency key cleanup''',\n'''  src/worker.main.ts      worker entrypoint: NestFactory.createApplicationContext(WorkerModule), no HTTP server;\n                          calls app.enableShutdownHooks() so `docker stop` (SIGTERM) stops the sweeper cleanly;\n                          normally calls SweeperService.start(). Fault mode for the T3 SIGKILL test only: if\n                          FAULT_KILL_HOLD_ID is set, it runs releaseHold(that id) with a hook that SIGKILLs the\n                          process after the first offer write, and never starts the sweeper. Compose never sets it.\n  src/worker/             WorkerModule = DbModule + ConfigModule + ReleaseService + SweeperService\n                          ReleaseService: releaseHold(holdId, hooks?) and the shared release steps\n                          SweeperService: start() runs the 500 ms loop; onApplicationShutdown stops it and waits\n                          for the in-flight transaction; also runs the idempotency key cleanup''')\n\n# §3 lock order step 0\nrep('''Every transaction acquires locks in this order, skipping the steps it doesn't need:\n\n1. **Hold row(s)**''','''Every transaction acquires locks in this order, skipping the steps it doesn't need:\n\n0. **Idempotency key row**: the claim INSERT (§4.6) is the first statement of the API transactions that take a key. Only requests with the same user and key contend on it.\n1. **Hold row(s)**''')\n\n# §4.1 pipeline\nold=t[t.index('### 4.1 Request pipeline (API), in order'):t.index('### 4.2 Create hold')]\nt=t.replace(old,'''### 4.1 Request pipeline (API), in order\n\n1. **X-User-Id:** present and 1–50 characters (counted as code points), otherwise 400 INVALID_REQUEST. Not counted toward R8.\n2. **Idempotency lookup** (POST /holds and POST /holds/:id/confirm, only when an Idempotency-Key is present): the read-only lookup in §4.6. It either replays the stored response, returns 422, or lets the request continue.\n3. **Rate limiter** (POST /holds only, §4.7). Every hold request that gets here counts, including ones that later end in 400. A replay never gets here.\n4. **Request validation:**\n   - eventId exists, else 404 EVENT_NOT_FOUND.\n   - seatIds: 1–6 items, no duplicates, each matching `^[A-E]-(10|[1-9])-(10|[1-9])$`, else 400.\n   - holdId is a uuid, else 404.\n   - Idempotency-Key, if present, is 1–255 characters, else 400. An over-long key simply isn't found by the lookup in step 2.\n   - No 400 is ever stored under an idempotency key.\n   - A malformed JSON body is rejected by Nest's body parser before step 1, so it doesn't count toward R8.\n5. **Business transaction**, which includes the idempotency claim when a key is present.\n\n''')\n\n# sweeper order\nrep('''    ORDER BY expires_at LIMIT 1\n    FOR NO KEY UPDATE SKIP LOCKED''','''    ORDER BY (status <> 'cancelled'), expires_at LIMIT 1   -- cancelled first: they don't queue behind overdue expiries\n    FOR NO KEY UPDATE SKIP LOCKED''')\n\n# releaseHold wording\nrep('''**`releaseHold(holdId, hooks?)`** is exported for T2 and T3.''','''**`ReleaseService.releaseHold(holdId, hooks?)`** is used by T2, T3 and the worker's fault mode.''')\nrep('''       hooks.afterFirstOffer?.()        -- T3 throws here''','''       hooks.afterFirstOffer?.()        -- T3: throws (throw variant) or SIGKILLs the process (kill variant), before commit''')\n\n# R10 row\nrep('''| T3 (throw variant), T2 (compose workers race too)          |''','''| T3 (throw and SIGKILL variants), T2 (compose workers race too) |''')\n\n# test notes\nrep('''- Each test file creates its own event and 500 seats by direct SQL.''','''- Every run generates a random suffix that is appended to every user id and idempotency key (user ids stay within 50 characters). Reruns within 60 s (rate limit) or 24 h (keys) therefore don't collide. The load script does the same.\n- Each test file creates its own event and 500 seats by direct SQL.''')\nold=t[t.index('- **T2:**'):t.index('- **T4:**')]\nt=t.replace(old,'''- **T2:**\n  - For each of 50 runs:\n    - Create a hold.\n    - Set its expiry to a random offset between -50 ms and +50 ms from now, shifting both timestamps in one UPDATE.\n    - Immediately fire the HTTP confirm and `ReleaseService.releaseHold(id)` in the test process, at the same time. The compose workers race too.\n  - **Past half (offset < 0):** the brief's literal case. Confirm must always get 409 HOLD_EXPIRED, and the seats must end up released.\n  - **Future half (offset ≥ 0):** the real race. A release that isn't due yet is a no-op, and the compose workers expire the hold later if confirm loses.\n  - After things settle, each run must end in exactly one of:\n    - confirmed + booking + all its seats on `current_booking_id`;\n    - expired + `released_at` + no booking + no seat pointing at the hold.\n  - Print the confirm/expire split for each half. If the future half is 100% one way, the test isn't racing anything.\n- **T3 setup (both variants):** section B full except for a user hold on 4 seats; waitlist entries w1(2), w2(2), w3(3); then cancel the hold.\n- **Invariants (both variants):**\n  - each seat appears in at most one active hold;\n  - every entry has at most one offer hold;\n  - w1 and w2 are offered, w3 is still waiting;\n  - the seats are consistent with hold_seats;\n  - the hold has `released_at` set.\n- **T3, throw variant:**\n  - Immediately after the cancel, call `releaseHold(id, { afterFirstOffer: throw })` in the test process. Assert the hook fired.\n  - Call `releaseHold(id)` again: this is the restart. Then check the invariants.\n- **T3, SIGKILL variant:**\n  - Immediately after the cancel, spawn `node dist/worker.main.js` with `FAULT_KILL_HOLD_ID=<id>`.\n  - Assert the child exited with signal SIGKILL. That proves it died after the first offer write and before commit.\n  - Then wait (up to 5 s) for the compose workers to complete the release, and check the invariants.\n- **If a compose worker got there first** (the hook didn't fire, or the child exited 0 because the hold was already released), repeat the scenario, up to 5×. This applies to both variants.\n''')\n\n# build order\nrep('''6. **Waitlist** join/cancel, GET /me, offers inside the release transaction, then T3 (throw variant).''','''6. **Waitlist** join/cancel, GET /me, offers inside the release transaction, then T3: the throw variant, then the SIGKILL variant.''')\nrep('''8. **Web page:** name, event time, seat grid with 1 s polling, hold/confirm/cancel with countdown, every error code, the waitlist and offer notice, bookings, EN/AR with RTL.''','''8. **Web page, time-boxed to 2 hours**, built in this priority order:\n   1. seat grid with 1 s polling (plus the name field and the event time it needs);\n   2. hold/confirm/cancel with the countdown;\n   3. error messages for every code (including the 429 wait);\n   4. the waitlist and the offer notice (plus the bookings list);\n   5. EN/AR with RTL.\n   Whatever doesn't fit in the 2 hours goes into the README's \"skipped\" section.''')\nrep('''   - NOTIFY goes in DESIGN.md as a later improvement.\n10. **If time allows:** the T3 SIGKILL variant.\n''','''   - NOTIFY goes in DESIGN.md as a later improvement.\n   - The README documents A27: a section can have free seats and waiting entries at the same time.\n''')\n\n# assumptions\nrep('''| A9  | Every POST /holds that reaches the limiter counts, including ones that end in 400 or 409. Idempotent replays don't reach it. 429s are not counted.                 |''',\n    '''| A9  | Every POST /holds that passes the X-User-Id check counts toward R8, including ones that end in 400 or 409. Two exceptions: idempotent replays (answered before the limiter) and 429s (not added to the window). A malformed JSON body is rejected by the body parser before the X-User-Id check, so it doesn't count either. |''')\nrep('''| A21 | **New, please confirm.** Redis unavailable''','''| A21 | Redis unavailable''')\nt=t.rstrip('\\n')+'''\n| A27 | Joining a waitlist does not trigger matching; matching runs only when seats are released. A section can therefore have free seats and waiting entries at the same time, until the next release in that section. Also documented in the README. |\n'''\np.write_text(t)\nPY\ngrep -n 'apps/worker\\|packages/db\\|plain Node\\|exported\\|If time allows\\|please confirm\\|on application bootstrap' PLAN.md; wc -l PLAN.md",
  "description": "Apply the nine fixes to PLAN.md"
}
```

**Tool result:**

```
554 PLAN.md
```

## Claude

Now the full re-read.

**Tool call: Read**

```
{
  "file_path": "/home/own/shlenpower-seat-booking/PLAN.md"
}
```

**Tool result:**

````
1	# PLAN: Event Seat Booking Service
2	
3	TASK.md is the source of truth. This file records the agreed design and the build order.
4	"Done" for any step means it was run against `docker compose up` and the output was shown.
5	
6	## 1. Repo layout
7	
8	```
9	package.json              npm workspaces; scripts: test, load (both: docker compose run --rm tools ...)
10	docker-compose.yml
11	Dockerfile                multi-stage: "backend" image (api, worker, migrate, tools) and "web" image
12	nginx/nginx.conf          upstream api1 + api2, round robin, port 80 (host 8080)
13	apps/backend/             one NestJS project, plain pg (no ORM), two entrypoints:
14	  migrations/             SQL migrations (node-pg-migrate, .sql files)
15	  src/seed.ts             idempotent seed (fixed event UUID), run by the migrate service
16	  src/db/                 DbModule: pg Pool provider (shared by both entrypoints)
17	  src/config/             ConfigModule: env parsing (shared by both entrypoints)
18	  src/main.ts             API entrypoint: NestFactory.create(AppModule), HTTP on :3000
19	  src/app.module.ts       AppModule = DbModule + ConfigModule + RedisModule + HTTP feature modules
20	                          (controllers, X-User-Id guard, rate limiter, idempotency)
21	  src/worker.main.ts      worker entrypoint: NestFactory.createApplicationContext(WorkerModule), no HTTP server;
22	                          calls app.enableShutdownHooks() so `docker stop` (SIGTERM) stops the sweeper cleanly;
23	                          normally calls SweeperService.start(). Fault mode for the T3 SIGKILL test only: if
24	                          FAULT_KILL_HOLD_ID is set, it runs releaseHold(that id) with a hook that SIGKILLs the
25	                          process after the first offer write, and never starts the sweeper. Compose never sets it.
26	  src/worker/             WorkerModule = DbModule + ConfigModule + ReleaseService + SweeperService
27	                          ReleaseService: releaseHold(holdId, hooks?) and the shared release steps
28	                          SweeperService: start() runs the 500 ms loop; onApplicationShutdown stops it and waits
29	                          for the in-flight transaction; also runs the idempotency key cleanup
30	apps/web/                 Next.js page; rewrites /api/* -> http://nginx (same origin, no CORS)
31	tests/                    Vitest integration tests T1-T5 + helpers (per-test event fixture)
32	load/                     load script
33	PLAN.md  DESIGN.md  README.md
34	```
35	
36	The API and the worker are the same compiled project and the same image; compose picks the entrypoint
37	(`node dist/main.js` or `node dist/worker.main.js`). The worker doesn't import RedisModule: Redis is only used by the rate limiter.
38	T2/T3 construct `ReleaseService` directly with a pg Pool (`new ReleaseService(pool)`), so the tests call the same code the
39	worker runs without starting a sweeper loop of their own.
40	
41	Tests and the load script run inside the `tools` container on the compose network. Only ports 8080 (nginx) and 3000 (web) are published.
42	Postgres and Redis get no host ports, which avoids the clash with whatever already uses 6379 on the host.
43	
44	## 2. Schema
45	
46	Migration `001_init.sql` is the reviewed schema from `~/Downloads/shlenpower-schema.sql`, unchanged:
47	
48	```sql
49	-- Seat booking schema (draft for PLAN.md). Creation order matters: each table references the ones above it.
50	
51	CREATE TABLE events (
52	  id         uuid PRIMARY KEY,
53	  name       varchar(200) NOT NULL,
54	  starts_at  timestamptz  NOT NULL,           -- UTC; seed: TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman' (= 17:00Z; without TIMESTAMP you get 23:00)
55	  timezone   varchar(64)  NOT NULL,           -- IANA, e.g. 'Asia/Amman'
56	  created_at timestamptz  NOT NULL DEFAULT now()
57	);
58	
59	CREATE TABLE waitlist_entries (
60	  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
61	  seq                  bigserial NOT NULL UNIQUE,   -- join order (allocation order, see PLAN.md note)
62	  event_id             uuid NOT NULL REFERENCES events(id),
63	  user_id              varchar(50) NOT NULL,
64	  section              char(1) NOT NULL CHECK (section IN ('A','B','C','D','E')),
65	  requested_seat_count smallint NOT NULL CHECK (requested_seat_count BETWEEN 1 AND 6),
66	  status               varchar(10) NOT NULL DEFAULT 'waiting'
67	                       CHECK (status IN ('waiting','offered','cancelled')),
68	  created_at           timestamptz NOT NULL DEFAULT now(),
69	  offered_at           timestamptz,
70	  cancelled_at         timestamptz,
71	  UNIQUE (event_id, id, user_id)                    -- target for the offer FK on holds
72	);
73	CREATE UNIQUE INDEX waitlist_one_waiting_per_section
74	  ON waitlist_entries (event_id, user_id, section) WHERE status = 'waiting';
75	CREATE INDEX waitlist_queue
76	  ON waitlist_entries (event_id, section, seq) WHERE status = 'waiting';
77	
78	CREATE TABLE holds (
79	  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
80	  event_id          uuid NOT NULL REFERENCES events(id),
81	  user_id           varchar(50) NOT NULL,
82	  status            varchar(10) NOT NULL DEFAULT 'active'
83	                    CHECK (status IN ('active','confirmed','expired','cancelled')),
84	  waitlist_entry_id uuid UNIQUE,                    -- R7: at most one offer per entry
85	  -- Both set from one clock_timestamp() at insert, not now() (transaction start):
86	  --   INSERT INTO holds (event_id, user_id, created_at, expires_at)
87	  --   SELECT $1, $2, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
88	  created_at        timestamptz NOT NULL,
89	  expires_at        timestamptz NOT NULL,
90	  released_at       timestamptz,                    -- set by the release transaction
91	  CHECK (expires_at = created_at + interval '10 minutes'),   -- R4 as a constraint
92	  UNIQUE (event_id, id),                            -- targets for same-event FKs
93	  UNIQUE (event_id, id, user_id),
94	  FOREIGN KEY (event_id, waitlist_entry_id, user_id)          -- offer belongs to the entry's event and user
95	    REFERENCES waitlist_entries (event_id, id, user_id)
96	);
97	CREATE UNIQUE INDEX holds_one_active_per_user
98	  ON holds (event_id, user_id) WHERE status = 'active';      -- R2
99	CREATE INDEX holds_to_expire  ON holds (expires_at) WHERE status = 'active';
100	CREATE INDEX holds_to_release ON holds (id)
101	  WHERE status IN ('expired','cancelled') AND released_at IS NULL;
102	
103	CREATE TABLE bookings (
104	  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
105	  event_id   uuid NOT NULL REFERENCES events(id),
106	  hold_id    uuid NOT NULL UNIQUE,                  -- a hold becomes at most one booking
107	  user_id    varchar(50) NOT NULL,
108	  created_at timestamptz NOT NULL DEFAULT now(),
109	  UNIQUE (event_id, id),
110	  FOREIGN KEY (event_id, hold_id, user_id)          -- same event and same user as the hold
111	    REFERENCES holds (event_id, id, user_id)
112	);
113	CREATE INDEX bookings_by_user ON bookings (event_id, user_id);
114	
115	CREATE TABLE seats (
116	  event_id           uuid     NOT NULL REFERENCES events(id),
117	  section            char(1)  NOT NULL CHECK (section IN ('A','B','C','D','E')),
118	  row_number         smallint NOT NULL CHECK (row_number BETWEEN 1 AND 10),
119	  seat_number        smallint NOT NULL CHECK (seat_number BETWEEN 1 AND 10),
120	  -- explicit ::text casts: a generated column needs an immutable expression, and text || smallint is only stable
121	  seat_id            text GENERATED ALWAYS AS
122	                     (section::text || '-' || row_number::text || '-' || seat_number::text) STORED,
123	  current_hold_id    uuid,
124	  current_booking_id uuid,
125	  updated_at         timestamptz NOT NULL DEFAULT now(),
126	  PRIMARY KEY (event_id, section, row_number, seat_number),
127	  UNIQUE (event_id, seat_id),
128	  CHECK (current_hold_id IS NULL OR current_booking_id IS NULL),             -- R1
129	  FOREIGN KEY (event_id, current_hold_id)    REFERENCES holds (event_id, id),    -- same event
130	  FOREIGN KEY (event_id, current_booking_id) REFERENCES bookings (event_id, id)
131	);
132	CREATE INDEX seats_by_hold    ON seats (current_hold_id)    WHERE current_hold_id IS NOT NULL;
133	CREATE INDEX seats_by_booking ON seats (current_booking_id) WHERE current_booking_id IS NOT NULL;
134	
135	CREATE TABLE hold_seats (
136	  hold_id  uuid NOT NULL,
137	  event_id uuid NOT NULL,
138	  seat_id  text NOT NULL,
139	  PRIMARY KEY (hold_id, seat_id),
140	  FOREIGN KEY (event_id, hold_id) REFERENCES holds (event_id, id),          -- same event
141	  FOREIGN KEY (event_id, seat_id) REFERENCES seats (event_id, seat_id)
142	);
143	CREATE INDEX hold_seats_by_seat ON hold_seats (event_id, seat_id);
144	
145	CREATE TABLE idempotency_keys (
146	  user_id         varchar(50)  NOT NULL,
147	  key             varchar(255) NOT NULL,
148	  request_hash    varchar(64)  NOT NULL,
149	  response_status smallint,                         -- NULL until the response is stored (savepoint flow)
150	  response_body   jsonb,
151	  created_at      timestamptz  NOT NULL DEFAULT now(),
152	  PRIMARY KEY (user_id, key)
153	);
154	CREATE INDEX idempotency_cleanup ON idempotency_keys (created_at);
155	-- Lookups treat rows older than 24 h as absent; the worker cleanup only reclaims space.
156	```
157	
158	### Review notes (the schema stays as is; these rules go into the code)
159	
160	I checked it on postgres:17-alpine. It applies cleanly; `seat_id` generates as `B-10-7`; the 10-minute CHECK passes when both values come from one `clock_timestamp()`; the offer FK rejects an offer to a different user than the entry's; the seed expression gives 17:00Z.
161	
162	1. **Compute `created_at` and `expires_at` in SQL only.** A JS `Date` has millisecond precision, Postgres has microseconds. I checked that a JS-derived value breaks the CHECK.
163	2. **Tests that "reach expiry" must shift both columns in one UPDATE**, otherwise the CHECK rejects it:
164	   `UPDATE holds SET created_at = t - interval '10 minutes', expires_at = t FROM (SELECT clock_timestamp() + $delay AS t) c WHERE id = $1`.
165	3. **Use the seat lock order key: the PK `(section, row_number, seat_number)`**, everywhere. Sorting `seat_id` as text would put `B-10-1` before `B-2-1`. That would still be consistent, but there must be exactly one order, and the PK is it.
166	4. **Lock rows with `FOR NO KEY UPDATE`, never `FOR UPDATE`.** Every FK check (hold_seats→seats, seats→holds, bookings→holds, holds→waitlist_entries) takes `FOR KEY SHARE` on the row it references. `FOR UPDATE` conflicts with that lock; `FOR NO KEY UPDATE` does not. Every update we make changes non-key columns only.
167	5. **`seats.updated_at` has no trigger.** Every seat UPDATE sets it to `clock_timestamp()` in code.
168	6. **Composite FKs are MATCH SIMPLE.** When `waitlist_entry_id` is NULL, the offer FK is not checked. That is intended for user holds.
169	7. **Nothing ties `seats.current_hold_id` to `hold_seats`.** That consistency is a code invariant: confirm asserts the row count, and the load script's consistency query checks it.
170	8. **The double-booking check is meaningful.** `bookings ⋈ hold_seats GROUP BY event_id, seat_id HAVING count(*) > 1` is not protected by any constraint, so it can actually find something.
171	9. **`idempotency_keys.created_at` defaults to `now()`.** The code always sets `clock_timestamp()` explicitly.
172	
173	## 3. Lock order (global)
174	
175	Every transaction acquires locks in this order, skipping the steps it doesn't need:
176	
177	0. **Idempotency key row**: the claim INSERT (§4.6) is the first statement of the API transactions that take a key. Only requests with the same user and key contend on it.
178	1. **Hold row(s)**: `SELECT ... FROM holds ... FOR NO KEY UPDATE`.
179	2. **Section advisory locks**: `pg_advisory_xact_lock(hashtext(event_id || ':' || section))`, in alphabetical section order. Only the worker takes these.
180	3. **Seat rows**: one `SELECT ... ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`, which locks every seat the transaction will touch, before any seat UPDATE.
181	4. **Waitlist entry rows**: `FOR NO KEY UPDATE`, in `seq` order. Only the worker and waitlist cancel take these.
182	5. **INSERT of new hold rows.** This takes the `holds_one_active_per_user` index entry.
183	
184	The rules that follow from this order:
185	
186	- **A seat UPDATE never comes before the sorted seat SELECT of the same transaction.**
187	  - The earlier design (update the released seats, then lock the free seats) deadlocks.
188	  - Scenario: create-hold holds B-1-1 and waits on B-9-1. The worker holds B-9-1 from its release UPDATE and waits on B-1-1.
189	- **A hold INSERT always comes after the seat locks.**
190	  - Otherwise create-hold for user U holds U's pending entry in the unique index and waits on a seat, while the worker holds that seat and waits on U's index entry to create U's offer.
191	- **Create-hold lazily expires the user's own old hold before it locks any seat.** That puts the hold row first, matching the order above.
192	
193	## 4. Transactions, step by step
194	
195	All transactions run at READ COMMITTED.
196	
197	### 4.1 Request pipeline (API), in order
198	
199	1. **X-User-Id:** present and 1–50 characters (counted as code points), otherwise 400 INVALID_REQUEST. Not counted toward R8.
200	2. **Idempotency lookup** (POST /holds and POST /holds/:id/confirm, only when an Idempotency-Key is present): the read-only lookup in §4.6. It either replays the stored response, returns 422, or lets the request continue.
201	3. **Rate limiter** (POST /holds only, §4.7). Every hold request that gets here counts, including ones that later end in 400. A replay never gets here.
202	4. **Request validation:**
203	   - eventId exists, else 404 EVENT_NOT_FOUND.
204	   - seatIds: 1–6 items, no duplicates, each matching `^[A-E]-(10|[1-9])-(10|[1-9])$`, else 400.
205	   - holdId is a uuid, else 404.
206	   - Idempotency-Key, if present, is 1–255 characters, else 400. An over-long key simply isn't found by the lookup in step 2.
207	   - No 400 is ever stored under an idempotency key.
208	   - A malformed JSON body is rejected by Nest's body parser before step 1, so it doesn't count toward R8.
209	5. **Business transaction**, which includes the idempotency claim when a key is present.
210	
211	### 4.2 Create hold — `POST /events/:eventId/holds`
212	
213	```
214	BEGIN
215	  [key] claim idempotency row (§4.6); SAVEPOINT biz
216	  1. UPDATE holds SET status='expired'
217	       WHERE event_id=$e AND user_id=$u AND status='active' AND expires_at <= clock_timestamp()
218	     -- lazy expiry of the user's own dead hold; locks that hold row before any seat
219	  2. SELECT 1 FROM holds WHERE event_id=$e AND user_id=$u AND status='active'
220	     -> found: 409 ACTIVE_HOLD_EXISTS
221	  3. SELECT seat_id, current_hold_id, current_booking_id FROM seats
222	       WHERE event_id=$e AND seat_id = ANY($ids)
223	       ORDER BY section, row_number, seat_number FOR NO KEY UPDATE
224	     -> any row with current_hold_id or current_booking_id set:
225	        409 SEAT_UNAVAILABLE, "unavailable" = every such seat
226	        (a seat bound to a dead, unreleased hold counts as unavailable: it belongs to the waitlist first)
227	  4. INSERT INTO holds (event_id, user_id, created_at, expires_at)
228	       SELECT $e, $u, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
229	       RETURNING id, expires_at
230	     -> 23505 on holds_one_active_per_user: 409 ACTIVE_HOLD_EXISTS (step 2 raced)
231	  5. INSERT INTO hold_seats (hold_id, event_id, seat_id) ...one row per seat
232	  6. UPDATE seats SET current_hold_id=$h, updated_at=clock_timestamp()
233	       WHERE event_id=$e AND seat_id = ANY($ids)          -- assert rowcount = n
234	  [key] store response (success, or the 409 after ROLLBACK TO SAVEPOINT biz)
235	COMMIT -> 201 { holdId, seatIds, status: "active", expiresAt }
236	```
237	
238	Without a key, a business error is a plain ROLLBACK.
239	
240	### 4.3 Confirm — `POST /holds/:holdId/confirm`
241	
242	```
243	BEGIN
244	  [key] claim; SAVEPOINT biz
245	  1. SELECT user_id, status FROM holds WHERE id=$h FOR NO KEY UPDATE
246	     -> missing or user_id <> $u: 404 HOLD_NOT_FOUND
247	     -> status 'expired': 409 HOLD_EXPIRED
248	     -> status 'confirmed' or 'cancelled': 409 HOLD_NOT_ACTIVE
249	  2. UPDATE holds SET status='confirmed'
250	       WHERE id=$h AND status='active' AND expires_at > clock_timestamp()
251	     -> 0 rows: 409 HOLD_EXPIRED
252	  3. INSERT INTO bookings (event_id, hold_id, user_id) RETURNING id
253	  4. UPDATE seats SET current_booking_id=$b, current_hold_id=NULL, updated_at=clock_timestamp()
254	       WHERE event_id=$e AND current_hold_id=$h
255	     -> rowcount <> count(hold_seats of $h): throw (500, full rollback; an invariant broke)
256	  [key] store response
257	COMMIT -> 200 { bookingId, seatIds }
258	```
259	
260	**The expiry decision is made in the step-2 UPDATE, a separate statement that runs after the lock is held.** This means `clock_timestamp()` is read after any lock wait, not before it. The lock serializes confirm against the worker on the same hold row: whichever transaction locks the row first wins, and the other one sees the winner's committed status.
261	
262	### 4.4 Cancel — `DELETE /holds/:holdId`
263	
264	```
265	BEGIN
266	  1. SELECT user_id FROM holds WHERE id=$h FOR NO KEY UPDATE
267	     -> missing or not mine: 404 HOLD_NOT_FOUND
268	  2. UPDATE holds SET status='cancelled'
269	       WHERE id=$h AND status='active' AND expires_at > clock_timestamp()
270	     -> 0 rows: 409 HOLD_NOT_ACTIVE (already confirmed, cancelled, expired, or past expiry)
271	COMMIT -> 204
272	```
273	
274	Seats are not touched. This is how the R6/R7 conflict is resolved: the hold ends at once, and the worker releases the seats, waitlist first, within one poll interval of 500 ms. Until then the seats show as "held".
275	
276	### 4.5 Worker: release + offer (one transaction per hold)
277	
278	**Sweeper loop**, running in each of the 2 worker processes:
279	
280	```
281	loop:
282	  BEGIN
283	  SELECT id FROM holds
284	    WHERE ((status='active' AND expires_at <= clock_timestamp())
285	        OR (status IN ('expired','cancelled') AND released_at IS NULL))
286	      AND id <> ALL($poisoned)
287	    ORDER BY (status <> 'cancelled'), expires_at LIMIT 1   -- cancelled first: they don't queue behind overdue expiries
288	    FOR NO KEY UPDATE SKIP LOCKED
289	  none -> COMMIT, sleep 500 ms
290	  else -> releaseSteps(id); COMMIT
291	  error -> ROLLBACK; attempts[id]++; on the 3rd failure add id to $poisoned and log an error
292	```
293	
294	**Poison rows:** attempts are counted in memory, per worker process. Excluding a poisoned id from the claim stops it from being picked first forever. There is no counter table.
295	
296	**`ReleaseService.releaseHold(holdId, hooks?)`** is used by T2, T3 and the worker's fault mode. It runs the same steps in its own transaction, but claims the hold by id with a blocking lock instead of `SKIP LOCKED`.
297	
298	**`releaseSteps`**, run with the hold row already locked:
299	
300	```
301	1. UPDATE holds SET status='expired'
302	     WHERE id=$h AND status='active' AND expires_at <= clock_timestamp()
303	   SELECT status, released_at FROM holds WHERE id=$h
304	   -> status 'active' (not due) or 'confirmed', or released_at set: no-op, return
305	2. sections = SELECT DISTINCT s.section FROM hold_seats hs JOIN seats s USING (event_id, seat_id)
306	              WHERE hs.hold_id=$h ORDER BY 1
307	3. pg_advisory_xact_lock per section, in order
308	   -- Serializes two releases in the same section. Without it, the second worker's seat SELECT
309	   -- could start before the first commits, miss the seats the first returned to sale, and
310	   -- under-count what fits. The second release must see the first one's result.
311	4. SELECT ... FROM seats
312	     WHERE event_id=$e AND section = ANY($sections)
313	       AND (current_hold_id=$h OR (current_hold_id IS NULL AND current_booking_id IS NULL))
314	     ORDER BY section, row_number, seat_number FOR NO KEY UPDATE
315	   -- ONE sorted lock over the released seats and the free seats, before any seat write
316	5. UPDATE seats SET current_hold_id=NULL, updated_at=clock_timestamp()
317	     WHERE event_id=$e AND current_hold_id=$h
318	6. for each section s (in order):
319	     free = locked seats in s that are now free (in memory)
320	     SELECT id, user_id, requested_seat_count FROM waitlist_entries
321	       WHERE event_id=$e AND section=s AND status='waiting'
322	       ORDER BY seq FOR NO KEY UPDATE                       -- serializes against waitlist cancel
323	     for each entry, in seq order:
324	       if count > |free|: skip (a later, smaller entry may still fit)
325	       seats = lowest row that has `count` consecutive free seat numbers (lowest numbers first),
326	               else the first `count` free seats in lock order
327	       SAVEPOINT offer
328	         INSERT holds (event_id, user_id, waitlist_entry_id, created_at, expires_at)  -- clock_timestamp() pattern
329	           -> 23505 on holds_one_active_per_user: ROLLBACK TO SAVEPOINT offer; skip (entry stays waiting)
330	         INSERT hold_seats ...
331	         UPDATE seats SET current_hold_id=$offer, updated_at=clock_timestamp() WHERE ...
332	         UPDATE waitlist_entries SET status='offered', offered_at=clock_timestamp() WHERE id=$entry
333	       RELEASE SAVEPOINT offer
334	       hooks.afterFirstOffer?.()        -- T3: throws (throw variant) or SIGKILLs the process (kill variant), before commit
335	       free -= seats
336	7. UPDATE holds SET released_at=clock_timestamp() WHERE id=$h
337	```
338	
339	Any seats still free at commit are back on sale.
340	
341	**Why each piece happens exactly once:**
342	
343	- Everything above is one transaction, so a throw or a crash at any line rolls all of it back.
344	- `released_at` is the guard: a second run on the same hold is a no-op.
345	- `UNIQUE(holds.waitlist_entry_id)` stops a second offer to the same entry, even if the code is wrong.
346	- The single seat column stops a seat from going to two entries.
347	- Delivery is at least once (the sweeper picks up anything left behind). The effects happen exactly once.
348	
349	**Postgres setting:** `idle_in_transaction_session_timeout=30s`. Without it, a worker that hangs mid-transaction, instead of dying, keeps the hold row locked, `SKIP LOCKED` skips the row, and its seats stay held until TCP gives up on the connection.
350	
351	**Other worker duty:** every 10 minutes, `DELETE FROM idempotency_keys WHERE created_at < clock_timestamp() - interval '24 hours'`. Both workers may run it; that's harmless.
352	
353	### 4.6 Idempotency (POST /holds, POST /holds/:id/confirm)
354	
355	- **Hash:** `request_hash = sha256(method + ' ' + path-with-ids + '\n' + canonicalJSON(body))`.
356	  - canonicalJSON sorts object keys and keeps arrays as sent, so seat order matters.
357	  - A missing body counts as `{}`.
358	- **Lookup (read-only, before the limiter, outside any transaction):**
359	  `SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE user_id=$u AND key=$k AND created_at > clock_timestamp() - interval '24 hours'`
360	  - same hash: replay the stored status and body (no rate limit, no business logic).
361	  - different hash: 422 IDEMPOTENCY_KEY_REUSED.
362	  - not found (keys older than 24 h count as absent): continue.
363	- **Claim, the first statement of the business transaction:**
364	  ```
365	  INSERT INTO idempotency_keys (user_id, key, request_hash, created_at)
366	  VALUES ($u, $k, $hash, clock_timestamp())
367	  ON CONFLICT (user_id, key) DO UPDATE
368	    SET request_hash=EXCLUDED.request_hash, response_status=NULL, response_body=NULL, created_at=EXCLUDED.created_at
369	    WHERE idempotency_keys.created_at <= clock_timestamp() - interval '24 hours'
370	  RETURNING 1
371	  ```
372	
373	  - No row returned means a concurrent request with the same key committed first; this INSERT waited on its lock. ROLLBACK, run the lookup again, then replay or return 422.
374	- **`SAVEPOINT biz`, then the business steps:**
375	  - success: `UPDATE idempotency_keys SET response_status, response_body`.
376	  - domain error (404/409): `ROLLBACK TO SAVEPOINT biz`, then store the error response the same way.
377	  - unexpected error (500): full ROLLBACK, nothing stored, so a retry with the same key executes again.
378	- **"Identical"** means the same status code and the same body. The `X-Instance` header may differ between the two responses.
379	
380	### 4.7 Rate limiter (POST /holds)
381	
382	- **Key:** `rl:hold:{userId}`. A Lua script (atomic in Redis) runs:
383	  1. `TIME` → `now_ms`.
384	  2. `ZREMRANGEBYSCORE key -inf (now_ms - 60000)`.
385	  3. `n = ZCARD key`.
386	  4. If `n < 10`: `ZADD key now_ms "{now_ms}:{requestUuid}"` (a unique member, so same-millisecond requests aren't merged), `PEXPIRE key 60000`, and allow.
387	  5. Otherwise: `oldest = ZRANGE key 0 0 WITHSCORES`, `retryAfter = max(1, ceil((oldest + 60000 - now_ms) / 1000))`, and answer 429 RATE_LIMITED with `Retry-After`.
388	- 429s are not added to the window.
389	- **Redis down:** 503 on POST /holds (fail closed). This is assumption A21 below.
390	
391	### 4.8 Waitlist and reads
392	
393	- **Join:**
394	  - `INSERT waitlist_entries`; 23505 → 409 ALREADY_ON_WAITLIST.
395	  - Section must be A–E and count 1–6, else 400.
396	  - Position = `count(*)` of waiting entries in the section with `seq <= mine`.
397	  - Joining does not trigger matching.
398	- **Cancel:**
399	  - `UPDATE waitlist_entries SET status='cancelled', cancelled_at=clock_timestamp() WHERE id=$id AND user_id=$u AND status <> 'cancelled'`.
400	  - Not mine or missing → 404; otherwise 204. An already-cancelled entry also returns 204.
401	  - The UPDATE's row lock serializes it against the worker's entry lock.
402	- **Seats:** `held` if `current_hold_id` is set, `booked` if `current_booking_id` is set, `mine` if the current hold is mine, active and not past expiry, otherwise `free`.
403	- **GET /me:**
404	  - activeHold = `status='active' AND expires_at > clock_timestamp()`; `fromWaitlist = waitlist_entry_id IS NOT NULL`.
405	  - bookings = `{ bookingId, seatIds, createdAt }`.
406	  - waitlist = all of my entries; `position` is null unless the entry is waiting.
407	- **GET /events** (added): lists events, so the page finds the seeded fixed-UUID event.
408	- **GET /health:** pings Postgres and Redis and returns 200 with both statuses. Every response carries `X-Instance`.
409	
410	## 5. Rule -> mechanism -> test
411	
412	| Rule                        | Mechanism                                                                                                      | Proof                                                      |
413	| --------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
414	| R1 one owner per seat       | one `current_hold_id` column, `CHECK (hold XOR booking)`, sorted `FOR NO KEY UPDATE` on seats                  | T1; load script DB check                                   |
415	| R2 one active hold per user | `holds_one_active_per_user` partial unique index + lazy expiry in create-hold                                  | T4 (the 9 non-429s after the first get ACTIVE_HOLD_EXISTS) |
416	| R3 all or nothing           | lock all requested seats, check all, roll back, list every unavailable seat                                    | T1 (asserts the `unavailable` list)                        |
417	| R4 10 min, DB clock         | one `clock_timestamp()` for both columns + CHECK constraint                                                    | constraint itself; T5 checks `expiresAt`                   |
418	| R5 confirm vs expiry        | both lock the hold row; decision in a conditional UPDATE using `clock_timestamp()` after the lock              | T2 (50 runs, logs the confirm/expire split)                |
419	| R6 cancel                   | hold cancelled at once; worker releases                                                                        | T3 setup uses cancel                                       |
420	| R7 waitlist offers          | release + offer in one transaction; advisory lock per section; entry locks; adjacency picker                   | T3                                                         |
421	| R8 10/min across instances  | Redis Lua sliding window, Redis `TIME`                                                                         | T4                                                         |
422	| R9 idempotency              | Postgres key row claimed in the business transaction + savepoint; read-only replay before the limiter          | T5 (sequential and concurrent)                             |
423	| R10 2 workers, exactly once | 2 worker containers, `SKIP LOCKED` claim, single transaction, `released_at` guard, `UNIQUE(waitlist_entry_id)` | T3 (throw and SIGKILL variants), T2 (compose workers race too) |
424	
425	### Test notes
426	
427	- Every run generates a random suffix that is appended to every user id and idempotency key (user ids stay within 50 characters). Reruns within 60 s (rate limit) or 24 h (keys) therefore don't collide. The load script does the same.
428	- Each test file creates its own event and 500 seats by direct SQL. Business actions go through http://nginx. The DB is used only for setup, assertions and in-process worker calls.
429	- **T1:** 200 distinct users, `Promise.all` through nginx. Asserts exactly one 201 and 199 × 409 SEAT_UNAVAILABLE, and that both `X-Instance` values were seen.
430	- **T2:**
431	  - For each of 50 runs:
432	    - Create a hold.
433	    - Set its expiry to a random offset between -50 ms and +50 ms from now, shifting both timestamps in one UPDATE.
434	    - Immediately fire the HTTP confirm and `ReleaseService.releaseHold(id)` in the test process, at the same time. The compose workers race too.
435	  - **Past half (offset < 0):** the brief's literal case. Confirm must always get 409 HOLD_EXPIRED, and the seats must end up released.
436	  - **Future half (offset ≥ 0):** the real race. A release that isn't due yet is a no-op, and the compose workers expire the hold later if confirm loses.
437	  - After things settle, each run must end in exactly one of:
438	    - confirmed + booking + all its seats on `current_booking_id`;
439	    - expired + `released_at` + no booking + no seat pointing at the hold.
440	  - Print the confirm/expire split for each half. If the future half is 100% one way, the test isn't racing anything.
441	- **T3 setup (both variants):** section B full except for a user hold on 4 seats; waitlist entries w1(2), w2(2), w3(3); then cancel the hold.
442	- **Invariants (both variants):**
443	  - each seat appears in at most one active hold;
444	  - every entry has at most one offer hold;
445	  - w1 and w2 are offered, w3 is still waiting;
446	  - the seats are consistent with hold_seats;
447	  - the hold has `released_at` set.
448	- **T3, throw variant:**
449	  - Immediately after the cancel, call `releaseHold(id, { afterFirstOffer: throw })` in the test process. Assert the hook fired.
450	  - Call `releaseHold(id)` again: this is the restart. Then check the invariants.
451	- **T3, SIGKILL variant:**
452	  - Immediately after the cancel, spawn `node dist/worker.main.js` with `FAULT_KILL_HOLD_ID=<id>`.
453	  - Assert the child exited with signal SIGKILL. That proves it died after the first offer write and before commit.
454	  - Then wait (up to 5 s) for the compose workers to complete the release, and check the invariants.
455	- **If a compose worker got there first** (the hook didn't fire, or the child exited 0 because the hold was already released), repeat the scenario, up to 5×. This applies to both variants.
456	- **T4:**
457	  - 15 requests from one user via nginx, concurrently.
458	  - Exactly 10 non-429s and 5 × 429 with `Retry-After` between 1 and 60.
459	  - Both instances seen.
460	- **T5:**
461	  - The same body and key, sent twice sequentially, then twice concurrently with a new key.
462	  - Identical status and body, and exactly one hold row in the DB.
463	
464	### Load script
465	
466	- 1,000 users start at random offsets within 10 s.
467	- Each user: GET seats → pick 1–4 random free seats → hold → confirm on 201.
468	- It prints:
469	  - seats booked;
470	  - double bookings, from the DB: `bookings ⋈ hold_seats` grouped by seat with count > 1, plus seats whose `current_booking_id` disagrees with hold_seats;
471	  - failures by error code;
472	  - p95 latency;
473	  - total time.
474	- It uses its own fresh event, so it can be re-run.
475	
476	## 6. Compose services and startup order
477	
478	| Service          | Image / command                                                                            | Depends on                                                  | Host port |
479	| ---------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | --------- |
480	| postgres         | postgres:17-alpine, `-c idle_in_transaction_session_timeout=30s`; healthcheck `pg_isready` | —                                                           | none      |
481	| redis            | redis:7-alpine; healthcheck `redis-cli ping`                                               | —                                                           | none      |
482	| migrate          | backend: `node-pg-migrate up`, then `node dist/seed.js` (idempotent, fixed event UUID); exits 0 | postgres healthy                                            | none      |
483	| api1, api2       | backend: `node dist/main.js`, `INSTANCE_ID=api1/api2`, pg pool 20; healthcheck `/health`   | migrate completed, redis healthy                            | none      |
484	| worker1, worker2 | backend: `node dist/worker.main.js` (Nest application context, no HTTP), `INSTANCE_ID=worker1/worker2`, pg pool 5; no healthcheck (no port); `restart: unless-stopped` | migrate completed | none |
485	| nginx            | nginx:alpine, round robin, keepalive; default `proxy_next_upstream` (does not retry POSTs) | api1 + api2 healthy                                         | 8080      |
486	| web              | web image: `next start`, rewrites `/api/*` → `http://nginx/*`                              | nginx                                                       | 3000      |
487	| tools            | backend, profile `tools`: runs Vitest or the load script                                   | — (checks `/health` first, fails fast with a clear message) | none      |
488	
489	Startup order: postgres + redis → migrate → api ×2 + worker ×2 → nginx → web.
490	
491	Connection budget: 2×20 (api) + 2×5 (worker) + about 20 (tools) is under Postgres's default of 100 connections.
492	
493	`npm test` = `docker compose run --rm tools npm run test -w tests`. `npm run load` = `docker compose run --rm tools npm run load -w load`.
494	
495	## 7. Build order
496	
497	Each step ends with output shown to you, and you commit it.
498	
499	1. **Skeleton.**
500	   - Workspaces, Dockerfile, compose with every service.
501	   - nginx, migration 001 + seed, `/health` + `X-Instance`, a `worker.main.ts` stub (WorkerModule context whose sweeper only logs), a placeholder web page.
502	   - The `tools` service, with a smoke test that sees both instances.
503	   - Verified from clean: `docker compose down -v && docker compose up`.
504	2. **Reads:** GET /events, /events/:id, /events/:id/seats; the error format; the X-User-Id guard.
505	3. **Create hold**, then T1.
506	4. **Confirm, cancel, and the worker release** (no waitlist yet), then T2.
507	5. **Rate limiter**, then T4. Then **idempotency** (lookup before the limiter), then T5.
508	6. **Waitlist** join/cancel, GET /me, offers inside the release transaction, then T3: the throw variant, then the SIGKILL variant.
509	7. **Load script.** I'll ask before the first full run.
510	8. **Web page, time-boxed to 2 hours**, built in this priority order:
511	   1. seat grid with 1 s polling (plus the name field and the event time it needs);
512	   2. hold/confirm/cancel with the countdown;
513	   3. error messages for every code (including the 429 wait);
514	   4. the waitlist and the offer notice (plus the bookings list);
515	   5. EN/AR with RTL.
516	   Whatever doesn't fit in the 2 hours goes into the README's "skipped" section.
517	9. **DESIGN.md and README.**
518	   - "Where the AI was wrong" is kept up to date from step 1. Entries so far:
519	     - `AT TIME ZONE` without the `TIMESTAMP` keyword: you caught it by running it.
520	     - The worker's lock order deadlock: you caught it by reasoning about the lock order.
521	   - NOTIFY goes in DESIGN.md as a later improvement.
522	   - The README documents A27: a section can have free seats and waiting entries at the same time.
523	
524	## 8. Assumptions (go into the README)
525	
526	| #   | Assumption                                                                                                                                                         |
527	| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
528	| A1  | R6/R7 conflict: a cancel ends the hold at once; a worker releases the seats, waitlist first, within the 500 ms poll. Until then they show as "held".               |
529	| A2  | R4: a hold is logically dead at `expires_at` (confirm is rejected from that instant); the seats are physically released within one poll interval.                  |
530	| A3  | A seat bound to a dead hold that hasn't been released yet is not free to the public. It goes to the waitlist first.                                                |
531	| A4  | On release, the worker loops over waiting entries in join order and skips any that don't fit. Large groups can be starved; this follows from the brief's own rule. |
532	| A5  | "Fits the free seats" means all free seats in the section, not only the released ones.                                                                             |
533	| A6  | A waitlisted user who has an active hold (including one past expiry that hasn't been processed yet) is skipped and stays waiting.                                  |
534	| A7  | An entry stays `offered` after its offer expires or is confirmed; it gets no second offer. The user may join again.                                                |
535	| A8  | T4 "accepted" means "not 429": 10 non-429 responses and 5 × 429.                                                                                                   |
536	| A9  | Every POST /holds that passes the X-User-Id check counts toward R8, including ones that end in 400 or 409. Two exceptions: idempotent replays (answered before the limiter) and 429s (not added to the window). A malformed JSON body is rejected by the body parser before the X-User-Id check, so it doesn't count either. |
537	| A10 | 404/409 responses are stored and replayed under an idempotency key for 24 h; 400s, 429s and 500s are not stored.                                                   |
538	| A11 | An idempotency key is scoped to the user; the fingerprint includes the method and path. The 24 h runs from the first request; older keys count as absent.          |
539	| A12 | Confirming or cancelling someone else's hold → 404. Cancelling someone else's waitlist entry → 404. Cancelling an already-cancelled entry → 204.                   |
540	| A13 | A missing or empty X-User-Id, or one over 50 characters (counted as code points), → 400 INVALID_REQUEST. Exact match, not trimmed.                                 |
541	| A14 | Unknown eventId → 404 EVENT_NOT_FOUND (a new code).                                                                                                                |
542	| A15 | `bookings` in GET /me is `[{ bookingId, seatIds, createdAt }]`.                                                                                                    |
543	| A16 | The seed uses a fixed event UUID; GET /events is added so the page can find it.                                                                                    |
544	| A17 | Waitlist position is 1-based among waiting entries in that section, by join order; null once offered or cancelled.                                                 |
545	| A18 | Load script: 1,000 users start at random offsets within 10 s, on a fresh event each run.                                                                           |
546	| A19 | Cancelling a hold that is past expiry but not yet processed → 409 HOLD_NOT_ACTIVE.                                                                                 |
547	| A20 | A hold may span sections. On release, each affected section is matched separately, in alphabetical order.                                                          |
548	| A21 | Redis unavailable → POST /holds returns 503 (fail closed, because R8 is graded); other endpoints keep working.                            |
549	| A22 | Two concurrent first-time requests with the same key both pass the limiter (2 slots used); only one executes.                                                      |
550	| A23 | "Identical responses" means the same status and body; `X-Instance` may differ.                                                                                     |
551	| A24 | Offer seats: the lowest row with enough consecutive seat numbers, lowest numbers first; otherwise the first free seats in (section, row, number) order.            |
552	| A25 | Poison holds: skipped after 3 failed attempts per worker process (so up to 6 in total), logged as errors; the count resets on restart.                             |
553	| A26 | Seat ids in the hold response follow the request order.                                                                                                            |
554	| A27 | Joining a waitlist does not trigger matching; matching runs only when seats are released. A section can therefore have free seats and waiting entries at the same time, until the next release in that section. Also documented in the README. |
555
````

**Tool call: Edit**

```
{
  "replace_all": false,
  "file_path": "/home/own/shlenpower-seat-booking/PLAN.md",
  "old_string": "                          process after the first offer write, and never starts the sweeper. Compose never sets it.",
  "new_string": "                          process after the first offer write, never starts the sweeper, and exits 0 if\n                          releaseHold returns (the hold was already released). Compose never sets it."
}
```

**Tool result:**

```
The file /home/own/shlenpower-seat-booking/PLAN.md has been updated successfully. (file state is current in your context — no need to Read it back)
```

## Claude

All nine fixes are in PLAN.md, and I re-read the whole file once. I've stopped there. Nothing has been built or run in this round; these are plan edits only.

**Two choices I made while applying them that you should check:**
- **The worker now starts the sweeper with an explicit call in `worker.main.ts`,** not automatically when the app boots. That's what lets the SIGKILL test's process (started with `FAULT_KILL_HOLD_ID` set) run only `releaseHold(id)` and never start a sweeper loop of its own. `enableShutdownHooks()` stops the loop on `docker stop` and waits for any transaction in progress.
- **A malformed JSON body is rejected by Nest's body parser before the X-User-Id check, so it doesn't count toward the rate limit.** This is the one exception to "every hold request that passes the X-User-Id check counts". I wrote it into §4.1 and into A9 rather than add custom error handling to make it count.

**What changed for each of your fixes:**
1. **Pipeline order** in §4.1 is now X-User-Id → idempotency lookup → rate limiter → validation → transaction, and A9 is rewritten to match. An over-long Idempotency-Key simply isn't found by the lookup, then gets its 400 at the validation step.
2. **Random suffix:** every test run and load run appends one to every user id and idempotency key, keeping user ids within 50 characters.
3. **T2** sets expiry to a random offset between −50 ms and +50 ms, then fires the confirm and the release at the same moment. When the expiry is already past, the confirm must always get HOLD_EXPIRED and the seats must end up released. The test prints the confirm/expire split separately for the past and future halves.
4. **T3 SIGKILL variant** is now part of step 6. The test spawns the worker with `FAULT_KILL_HOLD_ID` set and asserts it died by SIGKILL. It then waits up to 5 s for the compose workers to finish the release and checks the same invariants as the throw variant. If the hold was already released, the spawned worker exits 0 and the scenario is retried, up to 5 times. The compose workers never get the fault setting.
5. **Sweeper order** is `ORDER BY (status <> 'cancelled'), expires_at`, so cancelled holds are picked first.
6. **A27** says joining a waitlist doesn't trigger matching, so a section can have free seats and waiting entries until the next release. The README task list in step 9 now includes documenting it.
7. **The idempotency key row** is step 0 of the lock order in §3.
8. **`enableShutdownHooks()`** is written into `worker.main.ts` in the layout section.
9. **The web page** is time-boxed to 2 hours with your priority order, and whatever doesn't fit goes into the README's "skipped" section. The old "if time allows" step 10 is gone.

I also removed the "please confirm" marker from A21.

**Re-read for leftovers from the separate worker app:** nothing says `apps/worker`, `packages/db` or plain Node any more. The one gap was that the fault mode didn't say what the process does if the hold is already released, which the retry logic in fix 4 depends on. I added that it exits 0.
