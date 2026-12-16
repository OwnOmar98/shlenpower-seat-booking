# PLAN: Event Seat Booking Service

TASK.md is the source of truth. This file records the agreed design and the build order.
"Done" for any step means it was run against `docker compose up` and the output was shown.

## 1. Repo layout

```
package.json              npm workspaces; scripts: test, load (both: docker compose run --rm --build tools ...)
docker-compose.yml
Dockerfile                multi-stage: "backend" image (api, worker, migrate, tools) and "web" image
nginx/nginx.conf          upstream api1 + api2, round robin, port 80 (host 8080)
apps/backend/             one NestJS project, plain pg (no ORM), two entrypoints:
  migrations/             SQL migrations (node-pg-migrate, .sql files)
  src/seed.ts             idempotent seed (fixed event UUID), run by the migrate service
  src/db/                 DbModule: pg Pool provider (shared by both entrypoints)
  src/config/             ConfigModule: env parsing (shared by both entrypoints)
  src/main.ts             API entrypoint: NestFactory.create(AppModule), HTTP on :3000
  src/app.module.ts       AppModule = ConfigModule + DbModule + RedisModule + the feature modules below;
                          registers the global X-User-Id guard and the error filter
  src/common/             ApiError, HttpErrorFilter, UserIdGuard + @UserId(), the UUID regex
  src/redis/              RedisModule: ioredis client (API only)
  src/health/             HealthModule: GET /health (the guard exempts HealthController)
  src/events/             EventsModule: GET /events, /events/:id, /events/:id/seats; eventNotFound
  src/holds/              HoldsModule: create hold, confirm, cancel (§4.2-4.4) and seat-id validation
  src/idempotency/        (step 5) lookup, claim and stored responses (§4.6)
  src/rate-limit/         (step 5) Redis limiter for POST /holds (§4.7)
  src/waitlist/           (step 6) join and cancel (§4.8)
                          Every feature folder has the same shape: a thin controller (params, user id, status
                          codes), a service that owns the transactions and the SQL, and an errors file. There is
                          no repository layer: each transaction is one function in its service, so the lock
                          order (§3) reads top to bottom in one place.
  src/worker.main.ts      worker entrypoint: NestFactory.createApplicationContext(WorkerModule), no HTTP server;
                          calls app.enableShutdownHooks() so `docker stop` (SIGTERM) stops the sweeper cleanly;
                          normally calls SweeperService.start(). Fault mode for the T3 SIGKILL test only: if
                          FAULT_KILL_HOLD_ID is set, it runs releaseHold(that id) with a hook that SIGKILLs the
                          process after the first offer write, never starts the sweeper, and exits 0 if
                          releaseHold returns (the hold was already released). Compose never sets it.
  src/worker/             WorkerModule = DbModule + ConfigModule + ReleaseService + SweeperService
                          ReleaseService: releaseHold(holdId, hooks?) and the shared release steps
                          SweeperService: start() runs the 500 ms loop; beforeApplicationShutdown stops it and waits
                          for the in-flight transaction (not onApplicationShutdown: Nest runs DbModule's first, which
                          would end the pool under it); also runs the idempotency key cleanup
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

Migration `001_init.sql` is the reviewed schema with only its first comment line changed (it used to say "draft for PLAN.md"):

```sql
-- Initial schema: events, waitlist entries, holds, bookings, seats, hold seats and idempotency keys. Creation order matters: each table references the ones above it.

CREATE TABLE events (
  id         uuid PRIMARY KEY,
  name       varchar(200) NOT NULL,
  starts_at  timestamptz  NOT NULL,           -- UTC; seed: TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman' (= 17:00Z; without TIMESTAMP you get 23:00)
  timezone   varchar(64)  NOT NULL,           -- IANA, e.g. 'Asia/Amman'
  created_at timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE waitlist_entries (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq                  bigserial NOT NULL UNIQUE,   -- join order (allocation order, see PLAN.md note)
  event_id             uuid NOT NULL REFERENCES events(id),
  user_id              varchar(50) NOT NULL,
  section              char(1) NOT NULL CHECK (section IN ('A','B','C','D','E')),
  requested_seat_count smallint NOT NULL CHECK (requested_seat_count BETWEEN 1 AND 6),
  status               varchar(10) NOT NULL DEFAULT 'waiting'
                       CHECK (status IN ('waiting','offered','cancelled')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  offered_at           timestamptz,
  cancelled_at         timestamptz,
  UNIQUE (event_id, id, user_id)                    -- target for the offer FK on holds
);
CREATE UNIQUE INDEX waitlist_one_waiting_per_section
  ON waitlist_entries (event_id, user_id, section) WHERE status = 'waiting';
CREATE INDEX waitlist_queue
  ON waitlist_entries (event_id, section, seq) WHERE status = 'waiting';

CREATE TABLE holds (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id          uuid NOT NULL REFERENCES events(id),
  user_id           varchar(50) NOT NULL,
  status            varchar(10) NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','confirmed','expired','cancelled')),
  waitlist_entry_id uuid UNIQUE,                    -- R7: at most one offer per entry
  -- Both set from one clock_timestamp() at insert, not now() (transaction start):
  --   INSERT INTO holds (event_id, user_id, created_at, expires_at)
  --   SELECT $1, $2, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
  created_at        timestamptz NOT NULL,
  expires_at        timestamptz NOT NULL,
  released_at       timestamptz,                    -- set by the release transaction
  CHECK (expires_at = created_at + interval '10 minutes'),   -- R4 as a constraint
  UNIQUE (event_id, id),                            -- targets for same-event FKs
  UNIQUE (event_id, id, user_id),
  FOREIGN KEY (event_id, waitlist_entry_id, user_id)          -- offer belongs to the entry's event and user
    REFERENCES waitlist_entries (event_id, id, user_id)
);
CREATE UNIQUE INDEX holds_one_active_per_user
  ON holds (event_id, user_id) WHERE status = 'active';      -- R2
CREATE INDEX holds_to_expire  ON holds (expires_at) WHERE status = 'active';
CREATE INDEX holds_to_release ON holds (id)
  WHERE status IN ('expired','cancelled') AND released_at IS NULL;

CREATE TABLE bookings (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   uuid NOT NULL REFERENCES events(id),
  hold_id    uuid NOT NULL UNIQUE,                  -- a hold becomes at most one booking
  user_id    varchar(50) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, id),
  FOREIGN KEY (event_id, hold_id, user_id)          -- same event and same user as the hold
    REFERENCES holds (event_id, id, user_id)
);
CREATE INDEX bookings_by_user ON bookings (event_id, user_id);

CREATE TABLE seats (
  event_id           uuid     NOT NULL REFERENCES events(id),
  section            char(1)  NOT NULL CHECK (section IN ('A','B','C','D','E')),
  row_number         smallint NOT NULL CHECK (row_number BETWEEN 1 AND 10),
  seat_number        smallint NOT NULL CHECK (seat_number BETWEEN 1 AND 10),
  -- explicit ::text casts: a generated column needs an immutable expression, and text || smallint is only stable
  seat_id            text GENERATED ALWAYS AS
                     (section::text || '-' || row_number::text || '-' || seat_number::text) STORED,
  current_hold_id    uuid,
  current_booking_id uuid,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, section, row_number, seat_number),
  UNIQUE (event_id, seat_id),
  CHECK (current_hold_id IS NULL OR current_booking_id IS NULL),             -- R1
  FOREIGN KEY (event_id, current_hold_id)    REFERENCES holds (event_id, id),    -- same event
  FOREIGN KEY (event_id, current_booking_id) REFERENCES bookings (event_id, id)
);
CREATE INDEX seats_by_hold    ON seats (current_hold_id)    WHERE current_hold_id IS NOT NULL;
CREATE INDEX seats_by_booking ON seats (current_booking_id) WHERE current_booking_id IS NOT NULL;

CREATE TABLE hold_seats (
  hold_id  uuid NOT NULL,
  event_id uuid NOT NULL,
  seat_id  text NOT NULL,
  PRIMARY KEY (hold_id, seat_id),
  FOREIGN KEY (event_id, hold_id) REFERENCES holds (event_id, id),          -- same event
  FOREIGN KEY (event_id, seat_id) REFERENCES seats (event_id, seat_id)
);
CREATE INDEX hold_seats_by_seat ON hold_seats (event_id, seat_id);

CREATE TABLE idempotency_keys (
  user_id         varchar(50)  NOT NULL,
  key             varchar(255) NOT NULL,
  request_hash    varchar(64)  NOT NULL,
  response_status smallint,                         -- NULL until the response is stored (savepoint flow)
  response_body   jsonb,                            -- text since migration 002 (below)
  created_at      timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
CREATE INDEX idempotency_cleanup ON idempotency_keys (created_at);
-- Lookups treat rows older than 24 h as absent; the worker cleanup only reclaims space.
```

Migration `002_idempotency_response_text.sql` (step 5) changes one column:

```sql
ALTER TABLE idempotency_keys
  ALTER COLUMN response_body TYPE text USING response_body #>> '{}';
```

A stored response must replay byte for byte, and jsonb reorders object keys (`{"holdId","seatIds","status","expiresAt"}`
comes back as `holdId, status, seatIds, expiresAt`). The column holds the response's exact JSON text.

### Review notes (the schema stays as is; these rules go into the code)

I checked it on postgres:17-alpine. It applies cleanly; `seat_id` generates as `B-10-7`; the 10-minute CHECK passes when both values come from one `clock_timestamp()`; the offer FK rejects an offer to a different user than the entry's; the seed expression gives 17:00Z.

1. **Compute `created_at` and `expires_at` in SQL only.** A JS `Date` has millisecond precision, Postgres has microseconds. I checked that a JS-derived value breaks the CHECK.
2. **Tests that "reach expiry" must shift both columns in one UPDATE**, otherwise the CHECK rejects it:
   `UPDATE holds SET created_at = t - interval '10 minutes', expires_at = t FROM (SELECT clock_timestamp() + $delay AS t) c WHERE id = $1`.
3. **Use the seat lock order key: the PK `(section, row_number, seat_number)`**, everywhere. Sorting `seat_id` as text would put `B-10-1` before `B-2-1`. That would still be consistent, but there must be exactly one order, and the PK is it.
4. **Lock rows with `FOR NO KEY UPDATE`, never `FOR UPDATE`.** Every FK check (hold_seats→seats, seats→holds, bookings→holds, holds→waitlist_entries) takes `FOR KEY SHARE` on the row it references. `FOR UPDATE` conflicts with that lock; `FOR NO KEY UPDATE` does not. Every update we make changes non-key columns only.
5. **`seats.updated_at` has no trigger.** Every seat UPDATE sets it to `clock_timestamp()` in code.
6. **Composite FKs are MATCH SIMPLE.** When `waitlist_entry_id` is NULL, the offer FK is not checked. That is intended for user holds.
7. **Nothing ties `seats.current_hold_id` to `hold_seats`.** That consistency is a code invariant: confirm asserts the row count, and the load script's consistency query checks it.
8. **The double-booking check is meaningful.** `bookings ⋈ hold_seats GROUP BY event_id, seat_id HAVING count(*) > 1` is not protected by any constraint, so it can actually find something.
9. **`idempotency_keys.created_at` defaults to `now()`.** The code always sets `clock_timestamp()` explicitly.

## 3. Lock order (global)

Every transaction acquires locks in this order, skipping the steps it doesn't need:

0. **Idempotency key row**: the claim INSERT (§4.6) is the first statement of the API transactions that take a key. Only requests with the same user and key contend on it.
1. **Hold row(s)**: `SELECT ... FROM holds ... FOR NO KEY UPDATE`.
2. **Section advisory locks**: `pg_advisory_xact_lock(hashtext(event_id::text || ':' || section))`, in alphabetical section order.
   Taken by the worker's release (§4.5 step 3) and by waitlist join (§4.8), always with exactly this key.
3. **Seat rows**: one `SELECT ... ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`, which locks every seat the transaction will touch, before any seat UPDATE.
4. **Waitlist entry rows**: `FOR NO KEY UPDATE`, in `seq` order. Only the worker and waitlist cancel take these.
5. **INSERT of new hold rows.** This takes the `holds_one_active_per_user` index entry.

The rules that follow from this order:

- **A seat UPDATE never comes before the sorted seat SELECT of the same transaction.**
  - The earlier design (update the released seats, then lock the free seats) deadlocks.
  - Scenario: create-hold holds B-1-1 and waits on B-9-1. The worker holds B-9-1 from its release UPDATE and waits on B-1-1.
- **A hold INSERT always comes after the seat locks.**
  - Otherwise create-hold for user U holds U's pending entry in the unique index and waits on a seat, while the worker holds that seat and waits on U's index entry to create U's offer.
- **Create-hold lazily expires the user's own old hold before it locks any seat.** That puts the hold row first, matching the order above.
- **The only hold row the worker locks after seats is the offer user's active hold, with `NOWAIT`, so it never waits.**
  Otherwise U's create-hold (U's old hold row locked by lazy expiry, waiting on seats) and a release (seats locked, U's offer
  INSERT waiting on that row through the one-active-hold index) deadlock. A row found, or 55P03 locked, skips U (A6).

## 4. Transactions, step by step

All transactions run at READ COMMITTED.

### 4.1 Request pipeline (API), in order

1. **X-User-Id:** a global guard, so it runs only on routes that exist; GET /health is exempt (Docker's healthcheck and graders call it without a user).
   - Node reads header values as latin1 and has already trimmed spaces at both ends. The guard decodes the bytes as UTF-8
     (`TextDecoder` with `fatal: true, ignoreBOM: true`, so a leading BOM is kept); if they are not valid UTF-8, the raw latin1 value is kept.
   - The decoded value must be 1–50 code points, otherwise 400 INVALID_REQUEST. Not counted toward R8.
   - The guard puts the decoded value on the request; controllers read it with `@UserId()`, never from the raw header.
2. **Idempotency lookup** (POST /holds and POST /holds/:id/confirm, only when an Idempotency-Key is present): the read-only lookup in §4.6. It either replays the stored response, returns 422, or lets the request continue.
3. **Rate limiter** (POST /holds only, §4.7). Every hold request that gets here counts, including ones that later end in 400. A replay never gets here.
4. **Request validation**, before the business transaction, in this order (A40):
   - eventId is a uuid, else 404 EVENT_NOT_FOUND.
   - seatIds: 1–6 items, no duplicates, each matching `^[A-E]-(10|[1-9])-(10|[1-9])$`, else 400.
   - eventId exists, else 404 EVENT_NOT_FOUND.
   - every seat id is a seat of this event, else 400.
   - holdId is a uuid, else 404.
   - Idempotency-Key, if present, is 1–255 characters, else 400. An over-long key simply isn't found by the lookup in step 2.
   - No 400 is ever stored under an idempotency key.
   - A malformed JSON body is rejected by Nest's body parser before step 1, so it doesn't count toward R8.
5. **Business transaction**, which includes the idempotency claim when a key is present.

### 4.2 Create hold — `POST /events/:eventId/holds`

```
BEGIN
  [key] claim idempotency row (§4.6); SAVEPOINT biz
  1. UPDATE holds SET status='expired'
       WHERE event_id=$e AND user_id=$u AND status='active' AND expires_at <= clock_timestamp()
     -- lazy expiry of the user's own dead hold; locks that hold row before any seat
  2. SELECT 1 FROM holds WHERE event_id=$e AND user_id=$u AND status='active'
     -> found: 409 ACTIVE_HOLD_EXISTS
  3. SELECT seat_id, current_hold_id, current_booking_id FROM seats
       WHERE event_id=$e AND seat_id = ANY($ids)
       ORDER BY section, row_number, seat_number FOR NO KEY UPDATE
     -> any row with current_hold_id or current_booking_id set:
        409 SEAT_UNAVAILABLE, "unavailable" = every such seat
        (a seat bound to a dead, unreleased hold counts as unavailable: it belongs to the waitlist first)
  4. INSERT INTO holds (event_id, user_id, created_at, expires_at)
       SELECT $e, $u, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
       RETURNING id, expires_at
     -> 23505 on holds_one_active_per_user: 409 ACTIVE_HOLD_EXISTS (step 2 raced)
  5. INSERT INTO hold_seats (hold_id, event_id, seat_id) ...one row per seat
  6. UPDATE seats SET current_hold_id=$h, updated_at=clock_timestamp()
       WHERE event_id=$e AND seat_id = ANY($ids)          -- assert rowcount = n
  [key] store response (success, or the 409 after ROLLBACK TO SAVEPOINT biz)
COMMIT -> 201 { holdId, seatIds, status: "active", expiresAt }
```

Without a key, a business error is a plain ROLLBACK.

### 4.3 Confirm — `POST /holds/:holdId/confirm`

```
BEGIN
  [key] claim; SAVEPOINT biz
  1. SELECT user_id, status FROM holds WHERE id=$h FOR NO KEY UPDATE
     -> missing or user_id <> $u: 404 HOLD_NOT_FOUND
     -> status 'expired': 409 HOLD_EXPIRED
     -> status 'confirmed' or 'cancelled': 409 HOLD_NOT_ACTIVE
  2. UPDATE holds SET status='confirmed'
       WHERE id=$h AND status='active' AND expires_at > clock_timestamp()
     -> 0 rows: 409 HOLD_EXPIRED
  3. INSERT INTO bookings (event_id, hold_id, user_id) RETURNING id
  4. SELECT s.seat_id, s.current_hold_id FROM seats s JOIN hold_seats hs USING (event_id, seat_id)
       WHERE hs.hold_id=$h
       ORDER BY s.section, s.row_number, s.seat_number FOR NO KEY UPDATE OF s
     -- the sorted seat lock (§3) before the seat write: an UPDATE alone locks the seats in scan
     -- order, and a create-hold asking for the same seats (it locks them sorted) would deadlock with it
  5. UPDATE seats SET current_booking_id=$b, current_hold_id=NULL, updated_at=clock_timestamp()
       WHERE event_id=$e AND current_hold_id=$h
     -> rowcount <> step-4 rows, or a step-4 seat not on $h: throw (500, full rollback; an invariant broke)
  [key] store response
COMMIT -> 200 { bookingId, seatIds }
```

**The expiry decision is made in the step-2 UPDATE, a separate statement that runs after the lock is held.** This means `clock_timestamp()` is read after any lock wait, not before it. The lock serializes confirm against the worker on the same hold row: whichever transaction locks the row first wins, and the other one sees the winner's committed status.

### 4.4 Cancel — `DELETE /holds/:holdId`

```
BEGIN
  1. SELECT user_id FROM holds WHERE id=$h FOR NO KEY UPDATE
     -> missing or not mine: 404 HOLD_NOT_FOUND
  2. UPDATE holds SET status='cancelled'
       WHERE id=$h AND status='active' AND expires_at > clock_timestamp()
     -> 0 rows: 409 HOLD_NOT_ACTIVE (already confirmed, cancelled, expired, or past expiry)
COMMIT -> 204
```

Seats are not touched. This is how the R6/R7 conflict is resolved: the hold ends at once, and the worker releases the seats, waitlist first, within one poll interval of 500 ms. Until then the seats show as "held".

### 4.5 Worker: release + offer (one transaction per hold)

**Sweeper loop**, running in each of the 2 worker processes:

```
loop:
  BEGIN
  SELECT id FROM holds
    WHERE ((status='active' AND expires_at <= clock_timestamp())
        OR (status IN ('expired','cancelled') AND released_at IS NULL))
      AND id <> ALL($poisoned)
    ORDER BY (status <> 'cancelled'), expires_at LIMIT 1   -- cancelled first: they don't queue behind overdue expiries
    FOR NO KEY UPDATE SKIP LOCKED
  none -> COMMIT, sleep 500 ms
  else -> releaseSteps(id); COMMIT
  error -> ROLLBACK; attempts[id]++; on the 3rd failure add id to $poisoned and log an error
```

**Poison rows:** attempts are counted in memory, per worker process. Excluding a poisoned id from the claim stops it from being picked first forever. There is no counter table.

**`ReleaseService.releaseHold(holdId, hooks?)`** is used by T2, T3 and the worker's fault mode. It runs the same steps in its own transaction, but claims the hold by id with a blocking lock instead of `SKIP LOCKED`.

**`releaseSteps`**, run with the hold row already locked:

```
1. UPDATE holds SET status='expired'
     WHERE id=$h AND status='active' AND expires_at <= clock_timestamp()
   SELECT status, released_at FROM holds WHERE id=$h
   -> status 'active' (not due) or 'confirmed', or released_at set: no-op, return
2. sections = SELECT DISTINCT s.section FROM hold_seats hs JOIN seats s USING (event_id, seat_id)
              WHERE hs.hold_id=$h ORDER BY 1
3. pg_advisory_xact_lock(hashtext(event_id::text || ':' || section)) per section, in order
   -- the same key as waitlist join (§4.8); keep the two identical
   -- Serializes two releases in the same section. Without it, the second worker's seat SELECT
   -- could start before the first commits, miss the seats the first returned to sale, and
   -- under-count what fits. The second release must see the first one's result.
4. SELECT ... FROM seats
     WHERE event_id=$e AND section = ANY($sections)
       AND (current_hold_id=$h OR (current_hold_id IS NULL AND current_booking_id IS NULL))
     ORDER BY section, row_number, seat_number FOR NO KEY UPDATE
   -- ONE sorted lock over the released seats and the free seats, before any seat write
5. UPDATE seats SET current_hold_id=NULL, updated_at=clock_timestamp()
     WHERE event_id=$e AND current_hold_id=$h
6. for each section s (in order):
     free = locked seats in s that are now free (in memory)
     SELECT id, user_id, requested_seat_count FROM waitlist_entries
       WHERE event_id=$e AND section=s AND status='waiting'
       ORDER BY seq FOR NO KEY UPDATE                       -- serializes against waitlist cancel
     for each entry, in seq order:
       if count > |free|: skip (a later, smaller entry may still fit)
       seats = lowest row that has `count` consecutive free seat numbers (lowest numbers first),
               else the first `count` free seats in lock order
       SAVEPOINT offer
         SELECT 1 FROM holds WHERE event_id=$e AND user_id=$entryUser AND status='active' FOR NO KEY UPDATE NOWAIT
           -> a row, or 55P03 (locked): ROLLBACK TO SAVEPOINT offer; skip (A6; §3: never wait on a hold row after seats)
         INSERT holds (event_id, user_id, waitlist_entry_id, created_at, expires_at)  -- clock_timestamp() pattern
           -> 23505 on holds_one_active_per_user (an active hold committed after the check): ROLLBACK TO SAVEPOINT offer; skip
         INSERT hold_seats ...
         UPDATE seats SET current_hold_id=$offer, updated_at=clock_timestamp() WHERE ...
         UPDATE waitlist_entries SET status='offered', offered_at=clock_timestamp() WHERE id=$entry
       RELEASE SAVEPOINT offer
       hooks.afterFirstOffer?.()        -- awaited, once per release, before commit. T3: throws (throw variant) or SIGKILLs
                                        -- the process (kill variant); the R5 and cancel-race tests pause in it
       free -= seats
7. UPDATE holds SET released_at=clock_timestamp() WHERE id=$h
```

Any seats still free at commit are back on sale.

**Why each piece happens exactly once:**

- Everything above is one transaction, so a throw or a crash at any line rolls all of it back.
- `released_at` is the guard: a second run on the same hold is a no-op.
- `UNIQUE(holds.waitlist_entry_id)` stops a second offer to the same entry, even if the code is wrong.
- The single seat column stops a seat from going to two entries.
- Delivery is at least once (the sweeper picks up anything left behind). The effects happen exactly once.

**Postgres setting:** `idle_in_transaction_session_timeout=30s`. Without it, a worker that hangs mid-transaction, instead of dying, keeps the hold row locked, `SKIP LOCKED` skips the row, and its seats stay held until TCP gives up on the connection.

**Other worker duty:** every 10 minutes, `DELETE FROM idempotency_keys WHERE created_at < clock_timestamp() - interval '24 hours'`. Both workers may run it; that's harmless.

### 4.6 Idempotency (POST /holds, POST /holds/:id/confirm)

- **Hash:** `request_hash = sha256(method + ' ' + path-with-ids + '\n' + canonicalJSON(body))`.
  - The ids in the path are lowercased, so the same id in capitals is the same request.
  - canonicalJSON sorts object keys and keeps arrays as sent, so seat order matters.
  - A missing body counts as `{}`.
- **Lookup (read-only, before the limiter, outside any transaction):**
  `SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE user_id=$u AND key=$k AND created_at > clock_timestamp() - interval '24 hours'`
  - same hash: replay the stored status and body text as is (no rate limit, no business logic).
  - different hash: 422 IDEMPOTENCY_KEY_REUSED.
  - not found (keys older than 24 h count as absent): continue.
- **Claim, the first statement of the business transaction:**
  ```
  INSERT INTO idempotency_keys (user_id, key, request_hash, created_at)
  VALUES ($u, $k, $hash, clock_timestamp())
  ON CONFLICT (user_id, key) DO UPDATE
    SET request_hash=EXCLUDED.request_hash, response_status=NULL, response_body=NULL, created_at=EXCLUDED.created_at
    WHERE idempotency_keys.created_at <= clock_timestamp() - interval '24 hours'
  RETURNING 1
  ```

  - No row returned means a concurrent request with the same key committed first; this INSERT waited on its lock. It wrote nothing, so the transaction commits; then run the lookup again, and replay or return 422.
- **`SAVEPOINT biz`, then the business steps:**
  - success: `UPDATE idempotency_keys SET response_status=$s, response_body=$text`, where `$text` is `JSON.stringify(body)`, the exact bytes the response sends.
  - domain error (404/409): `ROLLBACK TO SAVEPOINT biz`, then store the error response the same way.
  - unexpected error (500): full ROLLBACK, nothing stored, so a retry with the same key executes again.
- **"Identical"** means the same status code and the same body. The `X-Instance` header may differ between the two responses.

### 4.7 Rate limiter (POST /holds)

- **Key:** `rl:hold:{userId}`. A Lua script (atomic in Redis) runs:
  1. `TIME` → `now_ms`.
  2. `ZREMRANGEBYSCORE key -inf (now_ms - 60000)`.
  3. `n = ZCARD key`.
  4. If `n < 10`: `ZADD key now_ms "{now_ms}:{requestUuid}"` (a unique member, so same-millisecond requests aren't merged), `PEXPIRE key 60000`, and allow.
  5. Otherwise: `oldest = ZRANGE key 0 0 WITHSCORES`, `retryAfter = max(1, ceil((oldest + 60000 - now_ms) / 1000))`, and answer 429 RATE_LIMITED with `Retry-After`.
- 429s are not added to the window.
- **Redis down:** 503 on POST /holds (fail closed). This is assumption A21 below.

### 4.8 Waitlist and reads

- **Join:**
  - Section must be A–E and count 1–6, else 400.
  - One transaction: `pg_advisory_xact_lock(hashtext($eventId::uuid::text || ':' || section))` (the worker's key, §4.5 step 3)
    first, then one statement: `INSERT waitlist_entries ... RETURNING seq` in a CTE, and the position from it.
  - The `::uuid` cast makes the key the stored lowercase form: the path id is accepted in any case, and `hashtext` of the raw
    text would give an id in capitals a different lock.
  - 23505 → 409 ALREADY_ON_WAITLIST.
  - Position = `count(*)` of waiting entries in the section with `seq <= mine`.
  - Why the lock: under READ COMMITTED the count can't see a concurrent join that hasn't committed, and seq order
    can differ from commit order, so concurrent joins got duplicate positions. The lock serializes joins per section.
  - Lock order (§3): advisory lock, then the entry INSERT. The worker takes the advisory lock, then seats, then entries.
  - Joining does not trigger matching.
- **Cancel:**
  - `UPDATE waitlist_entries SET status='cancelled', cancelled_at=clock_timestamp() WHERE id=$id AND user_id=$u AND status = 'waiting'`.
  - 0 rows: read the entry's status. Not mine or missing → 404 WAITLIST_ENTRY_NOT_FOUND; `offered` → 409 WAITLIST_ENTRY_OFFERED;
    already `cancelled` → 204.
  - The UPDATE's row lock serializes it against the worker's entry lock. A cancel that waited on the worker rechecks
    `status = 'waiting'` after the wait, so an entry offered meanwhile stays offered and the cancel gets 409.
- **Seats:** `held` if `current_hold_id` is set, `booked` if `current_booking_id` is set, `mine` if the current hold is mine, active and not past expiry, otherwise `free`.
- **GET /me:**
  - activeHold = `status='active' AND expires_at > clock_timestamp()`; `fromWaitlist = waitlist_entry_id IS NOT NULL`.
  - bookings = `{ bookingId, seatIds, createdAt }`.
  - waitlist = all of my entries; `position` is null unless the entry is waiting.
- **GET /events** (added): lists events, so the page finds the seeded fixed-UUID event.
- **GET /health:** pings Postgres and Redis and returns 200 with both statuses. Every response carries `X-Instance`.

## 5. Rule -> mechanism -> test

| Rule                        | Mechanism                                                                                                      | Proof                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| R1 one owner per seat       | one `current_hold_id` column, `CHECK (hold XOR booking)`, sorted `FOR NO KEY UPDATE` on seats                  | T1; load script DB check                                   |
| R2 one active hold per user | `holds_one_active_per_user` partial unique index + lazy expiry in create-hold                                  | T4 (the 9 non-429s after the first get ACTIVE_HOLD_EXISTS) |
| R3 all or nothing           | lock all requested seats, check all, roll back, list every unavailable seat                                    | T1 (asserts the `unavailable` list)                        |
| R4 10 min, DB clock         | one `clock_timestamp()` for both columns + CHECK constraint                                                    | constraint itself; T5 checks `expiresAt`                   |
| R5 confirm vs expiry        | both lock the hold row; decision in a conditional UPDATE using `clock_timestamp()` after the lock              | T2 (50 runs, logs the confirm/expire split)                |
| R6 cancel                   | hold cancelled at once; worker releases                                                                        | T3 setup uses cancel                                       |
| R7 waitlist offers          | release + offer in one transaction; advisory lock per section; entry locks; adjacency picker                   | T3                                                         |
| R8 10/min across instances  | Redis Lua sliding window, Redis `TIME`                                                                         | T4                                                         |
| R9 idempotency              | Postgres key row claimed in the business transaction + savepoint; read-only replay before the limiter          | T5 (sequential and concurrent)                             |
| R10 2 workers, exactly once | 2 worker containers, `SKIP LOCKED` claim, single transaction, `released_at` guard, `UNIQUE(waitlist_entry_id)` | T3 (throw and SIGKILL variants), T2 (compose workers race too) |

### Test notes

- Every run generates a random suffix that is appended to every user id and idempotency key (user ids stay within 50 characters). Reruns within 60 s (rate limit) or 24 h (keys) therefore don't collide. The load script does the same.
- Each test file creates its own event and 500 seats by direct SQL. Business actions go through http://nginx. The DB is used only for setup, assertions and in-process worker calls.
- **T1:** 200 distinct users, `Promise.all` through nginx. Asserts exactly one 201 and 199 × 409 SEAT_UNAVAILABLE, and that both `X-Instance` values were seen.
- **T2:**
  - For each of 50 runs:
    - Create a hold.
    - Set its expiry to a random offset between -50 ms and +50 ms from now, shifting both timestamps in one UPDATE.
    - Immediately fire the HTTP confirm and `ReleaseService.releaseHold(id)` in the test process, at the same time. The compose workers race too.
  - **Past half (offset < 0):** the brief's literal case. Confirm must always get 409 HOLD_EXPIRED, and the seats must end up released.
  - **Future half (offset ≥ 0):** the real race. A release that isn't due yet is a no-op, and the compose workers expire the hold later if confirm loses.
  - After things settle, each run must end in exactly one of:
    - confirmed + booking + all its seats on `current_booking_id`;
    - expired + `released_at` + no booking + no seat pointing at the hold.
  - Print the confirm/expire split for each half. If the future half is 100% one way, the test isn't racing anything.
- **T3 setup (both variants):** section B full except for a user hold on 4 seats; waitlist entries w1(2), w2(2), w3(3); then cancel the hold.
- **Invariants (both variants):**
  - each seat appears in at most one active hold;
  - every entry has at most one offer hold;
  - w1 and w2 are offered, w3 is still waiting;
  - the seats are consistent with hold_seats;
  - the hold has `released_at` set.
- **T3, throw variant:**
  - Immediately after the cancel, call `releaseHold(id, { afterFirstOffer: throw })` in the test process. Assert the hook fired.
  - Call `releaseHold(id)` again: this is the restart. Then check the invariants.
- **T3, SIGKILL variant:**
  - The child needs about 600 ms to boot, longer than the 500 ms poll: spawned plainly after the cancel, it lost to the
    compose workers 5 times out of 5. So the test gates the hold row:
    - Immediately after the cancel, the test takes `FOR SHARE` on the hold row (the workers' `SKIP LOCKED` claim passes it by).
    - It spawns `node dist/worker.main.js` with `FAULT_KILL_HOLD_ID=<id>`, waits until `pg_blocking_pids` shows the child
      queued behind the gate, then rolls back. The child, first in the lock queue, gets the row.
  - Assert the child exited with signal SIGKILL. That proves it died after the first offer write and before commit.
  - Then wait (up to 5 s) for the compose workers to complete the release, and check the invariants.
- **If a compose worker got there first** (the hook didn't fire, or the child exited 0 because the hold was already released), repeat the scenario, up to 5×. This applies to both variants.
- **T3 uses a fresh event per attempt**, so its seats and entries never meet other test files' data.
- **R5, the release first (deterministic):** a hold past expiry and a waiting entry that fits. `releaseHold` pauses in
  `afterFirstOffer` (hold row locked); during the pause the test sends the HTTP confirm and sees it waiting on a lock in
  `pg_stat_activity`. The confirm must get 409 HOLD_EXPIRED, taking at least the pause.
- **Cancel vs offer:** the same pause, with DELETE /waitlist/:entryId of the entry just offered. It must wait, then get
  409 WAITLIST_ENTRY_OFFERED; the entry stays offered and the offer hold active.
- **A25 skip path:** broken data makes the release fail for real: a waiting entry that already has an old offer hold, so the
  offer INSERT hits `UNIQUE(holds.waitlist_entry_id)` (not the one-active-hold 23505) and the release rolls back. A
  `SweeperService` runs in the test process (no fault hook; a wrapper only counts `releaseSteps` calls). The hold is first
  in claim order, so without the skip it would be claimed on every poll. Asserts exactly 3 attempts, still 3 after four more
  polls, and nothing changed. The compose workers hit the same failure and skip it after their own 3 attempts, so other
  expired holds can wait about a second; afterwards the test marks the hold released, so restarted workers don't retry it.
- **Picker and offers:** compose workers release a cancelled hold in a section booked except chosen seats; checks the picker
  (A24), skipping (A4, A6), cancelled entries, and the offer in GET /me (`fromWaitlist: true`) being confirmable.
- **T4:**
  - 15 requests from one user via nginx, concurrently.
  - Exactly 10 non-429s and 5 × 429 with `Retry-After` between 1 and 60.
  - Both instances seen.
- **T5:**
  - The same body and key, sent twice sequentially, then twice concurrently with a new key.
  - Identical status and body, and exactly one hold row in the DB.

### Load script

- `load/load.ts`, its own workspace, run by Node's built-in type stripping (no build step).
  `npm run load -- [--users N] [--window SECONDS]`; defaults 1,000 users and 10 s.
- Users start at random offsets within the window.
- Each user: GET seats → pick 1–4 random free seats → hold → confirm on 201. User ids `load-{i}-{run suffix}`.
- It prints:
  - seats booked (from the DB; the sum from confirm responses beside it);
  - double bookings, from the DB: `bookings ⋈ hold_seats` grouped by seat with count > 1;
  - three more DB invariant checks, in the same snapshot: a seat in more than one active hold or booking (R1); a seat whose
    `current_hold_id`/`current_booking_id` points at a hold or booking whose hold_seats lacks it; a seat of an active hold or
    booking that doesn't point at it;
  - failures by request type and error code (A52);
  - p95 latency per request type and overall;
  - total time.
- Exits 1 if any check finds a violation.
- It uses its own fresh event, so it can be re-run.

## 6. Compose services and startup order

| Service          | Image / command                                                                            | Depends on                                                  | Host port |
| ---------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | --------- |
| postgres         | postgres:17-alpine, `-c idle_in_transaction_session_timeout=30s`; healthcheck `pg_isready` | —                                                           | none      |
| redis            | redis:7-alpine; healthcheck `redis-cli ping`                                               | —                                                           | none      |
| migrate          | backend: `node-pg-migrate up`, then `node dist/seed.js` (idempotent, fixed event UUID); exits 0 | postgres healthy                                            | none      |
| api1, api2       | backend: `node dist/main.js`, `INSTANCE_ID=api1/api2`, pg pool 20; healthcheck `/health`   | migrate completed, redis healthy                            | none      |
| worker1, worker2 | backend: `node dist/worker.main.js` (Nest application context, no HTTP), `INSTANCE_ID=worker1/worker2`, pg pool 5; no healthcheck (no port) | migrate completed | none |
| nginx            | nginx:1.31-alpine, round robin (shared `zone`), keepalive (`keepalive_timeout 4s`, below Node's 5 s); upstreams re-resolved through Docker DNS (`resolver 127.0.0.11`, `server ... resolve`) so a recreated API container's new IP is picked up; default `proxy_next_upstream` (does not retry POSTs) | api1 + api2 healthy                                         | 8080      |
| web              | web image: `next start`, rewrites `/api/*` → `http://nginx/*`                              | nginx                                                       | 3000      |
| tools            | backend, profile `tools`: runs Vitest or the load script                                   | — (checks `/health` first, fails fast with a clear message) | none      |

Startup order: postgres + redis → migrate → api ×2 + worker ×2 → nginx → web.

Restart policy: every long-running service (postgres, redis, api1, api2, worker1, worker2, nginx, web) has `restart: unless-stopped`, so the whole stack comes back after a Docker restart. migrate (one-shot) and tools have none.

Connection budget: 2×20 (api) + 2×5 (worker) + about 20 (tools) is under Postgres's default of 100 connections.

`npm test` = `docker compose run --rm --build tools npm run test -w tests`. `npm run load` = `docker compose run --rm --build tools npm run load -w load --` (`--build` as for tests, so the image has the current script; `--` passes `--users`/`--window` through).

## 7. Build order

Each step ends with output shown to you, and you commit it.

1. **Skeleton.**
   - Workspaces, Dockerfile, compose with every service.
   - nginx, migration 001 + seed, `/health` + `X-Instance`, a `worker.main.ts` stub (WorkerModule context whose sweeper only logs), a placeholder web page.
   - The `tools` service, with a smoke test that sees both instances.
   - Verified from clean: `docker compose down -v && docker compose up`.
2. **Reads:** GET /events, /events/:id, /events/:id/seats; the error format; the X-User-Id guard.
3. **Create hold**, then T1.
4. **Confirm, cancel, and the worker release** (no waitlist yet), then T2.
5. **Rate limiter**, then T4. Then **idempotency** (lookup before the limiter), then T5.
   - `ApiError` carries no headers yet, and `HttpErrorFilter` turns any 5xx that is not an `ApiError` into 500 INTERNAL_ERROR.
     Let the filter set headers from the error, and throw the 429 (with `Retry-After`) and the 503 (Redis down, A21) as `ApiError`.
   - Built: `db/withTransaction(pool, fn)` stays plain BEGIN/COMMIT/ROLLBACK and knows nothing of idempotency.
     `idempotency/withIdempotentTransaction(pool, fn, req)` runs `withTransaction(pool, c => claimAndRun(c, fn, req))`:
     claim the key, SAVEPOINT biz, run fn. Success: store the response. An ApiError (4xx): ROLLBACK TO SAVEPOINT biz, store the
     error response. Both commit, and the ApiError is rethrown after COMMIT. Any other error: the whole transaction rolls back
     and nothing is stored. A lost claim wrote nothing, so it commits, then the lookup runs again (replay or 422).
     HoldsService picks `withIdempotentTransaction` when the request has a key. This applies to every 404/409 decided inside
     the transaction (confirm's 404 HOLD_NOT_FOUND too).
   - The response body is stored as `JSON.stringify(body)` text (`expiresAt` is a `Date` until serialized), so a replay is
     byte-identical (migration 002).
   - A replay is thrown as `common/Replay(status, body)` and written by `HttpErrorFilter` unchanged: a handler's return value
     always gets the route's own status, and a stored 409 must replay as 409. A replay is not an error; logging must not treat it as one.
6. **Waitlist** join/cancel, GET /me, offers inside the release transaction, then T3: the throw variant, then the SIGKILL variant.
   - The release's lock order becomes hold row -> section advisory locks (sorted) -> seats (§4.5 steps 2-4). Build step 4's release locks
     only the hold's own seats; build step 6 adds §4.5 steps 2-4: the section locks, then the released and free seats.
   - The 3-attempt skip path (A25) gets its own test (§5 test notes).
7. **Load script.** I'll ask before the first full run.
8. **Web page, time-boxed to 2 hours**, built in this priority order:
   1. seat grid with 1 s polling (plus the name field and the event time it needs);
   2. hold/confirm/cancel with the countdown;
   3. error messages for every code (including the 429 wait);
   4. the waitlist and the offer notice (plus the bookings list);
   5. EN/AR with RTL.
   Notes for the page:
   - It loads the event by the seeded id, kept as a constant in the page, never "the first event": GET /events grows with every test run.
   - It sends the name as X-User-Id encoded as its UTF-8 bytes in a latin1 string (`fetch` refuses other header values);
     the API's X-User-Id guard decodes it back.
   - It copes with non-JSON error bodies: nginx answers malformed URLs, 502 and 504 with HTML.
   Whatever doesn't fit in the 2 hours goes into the README's "skipped" section.
9. **DESIGN.md and README.**
   - The README gets a "Where the AI was wrong" section in step 9; you keep the list and will provide it.
   - NOTIFY goes in DESIGN.md as a later improvement.
   - The README documents A27: a section can have free seats and waiting entries at the same time.

## 8. Assumptions (go into the README)

| #   | Assumption                                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A1  | R6/R7 conflict: a cancel ends the hold at once; a worker releases the seats, waitlist first, within the 500 ms poll. Until then they show as "held".               |
| A2  | R4: a hold is logically dead at `expires_at` (confirm is rejected from that instant); the seats are physically released within one poll interval.                  |
| A3  | A seat bound to a dead hold that hasn't been released yet is not free to the public. It goes to the waitlist first.                                                |
| A4  | On release, the worker loops over waiting entries in join order and skips any that don't fit. Large groups can be starved; this follows from the brief's own rule. |
| A5  | "Fits the free seats" means all free seats in the section, not only the released ones.                                                                             |
| A6  | A waitlisted user who has an active hold (including one past expiry that hasn't been processed yet) is skipped and stays waiting. If the user's hold row is locked at the moment the release reaches them (they are confirming or cancelling it, or another worker is releasing it), the entry is skipped and stays waiting, even if they end up with no hold; the next release in that section will reach them again.                                  |
| A7  | An entry stays `offered` after its offer expires or is confirmed; it gets no second offer. The user may join again. An offered entry can't be cancelled (409 WAITLIST_ENTRY_OFFERED): the user has an offer, and drops it by cancelling the hold. |
| A8  | T4 "accepted" means "not 429": 10 non-429 responses and 5 × 429.                                                                                                   |
| A9  | Every POST /holds that passes the X-User-Id check counts toward R8, including ones that end in 400 or 409. Two exceptions: idempotent replays (answered before the limiter) and 429s (not added to the window). A malformed JSON body is rejected by the body parser before the X-User-Id check, so it doesn't count either. |
| A10 | 404/409 responses decided inside the business transaction are stored and replayed under an idempotency key for 24 h. EVENT_NOT_FOUND and the 400s are decided before it and are not stored (A40); neither are 429s and 500s. |
| A11 | An idempotency key is scoped to the user; the fingerprint includes the method and path. The 24 h runs from the first request; older keys count as absent.          |
| A12 | Confirming or cancelling someone else's hold → 404. Cancelling someone else's waitlist entry → 404. Cancelling an already-cancelled entry → 204.                   |
| A13 | X-User-Id is decoded from latin1 bytes to UTF-8 (the raw value is kept when the bytes are not valid UTF-8; a leading BOM is kept), after Node has trimmed spaces at both ends. Missing, empty, or over 50 code points of the decoded value → 400 INVALID_REQUEST. |
| A14 | Unknown eventId → 404 EVENT_NOT_FOUND (a new code).                                                                                                                |
| A15 | `bookings` in GET /me is `[{ bookingId, seatIds, createdAt }]`.                                                                                                    |
| A16 | The seed uses the fixed event id `00000000-0000-4000-8000-000000000001`; the page uses it as a constant. GET /events is added to list events. |
| A17 | Waitlist position is 1-based among waiting entries in that section, by join order; null once offered or cancelled.                                                 |
| A18 | Load script: 1,000 users start at random offsets within 10 s (the brief says "within the same minute"; 10 s is inside it and keeps the contention high), on a fresh event each run. Both are parameters (`--users`, `--window`). |
| A19 | Cancelling a hold that is past expiry but not yet processed → 409 HOLD_NOT_ACTIVE.                                                                                 |
| A20 | A hold may span sections. On release, each affected section is matched separately, in alphabetical order.                                                          |
| A21 | Redis unavailable → POST /holds returns 503 SERVICE_UNAVAILABLE (a new code; fail closed, because R8 is graded); other endpoints keep working. |
| A22 | Two concurrent first-time requests with the same key both pass the limiter (2 slots used); only one executes.                                                      |
| A23 | "Identical responses" means the same status and body; `X-Instance` may differ.                                                                                     |
| A24 | Offer seats: the lowest row with enough consecutive seat numbers, lowest numbers first; otherwise the first free seats in (section, row, number) order.            |
| A25 | Poison holds: skipped after 3 failed attempts per worker process (so up to 6 in total), logged as errors; the count resets on restart.                             |
| A26 | Seat ids in the hold response follow the request order.                                                                                                            |
| A27 | Joining a waitlist does not trigger matching; matching runs only when seats are released. A section can therefore have free seats and waiting entries at the same time, until the next release in that section. Also documented in the README. |
| A28 | GET /health always answers 200, reports each connection (Postgres, Redis) in the body, and needs no X-User-Id. |
| A29 | A29 merged into A16. |
| A30 | Required env vars, checked at startup: INSTANCE_ID, DATABASE_URL and PG_POOL_SIZE for every process; REDIS_URL only for the API (the worker doesn't load RedisModule). |
| A31 | The X-User-Id check runs only on routes that exist: an unknown route is 404 even without the header. |
| A32 | Errors Nest raises itself use the same format with these codes: 404 → NOT_FOUND (unknown route), any other 4xx → INVALID_REQUEST (malformed JSON; a 413 body too large), anything else → 500 INTERNAL_ERROR. |
| A33 | An event id that is not a UUID → 404 EVENT_NOT_FOUND, never 400. |
| A34 | An event's `sections` come from its seats in the database, not from a fixed list. |
| A35 | Two X-User-Id headers are merged by Node into "a, b" and accepted as that one user id. |
| A36 | The same name sent as UTF-8 or as latin1 bytes is the same user ("José" either way). A name that mixes valid UTF-8 with an invalid byte is kept whole as raw latin1, so its non-ASCII part looks garbled. |
| A37 | The page sends the name as its UTF-8 bytes in a latin1 string, because `fetch` refuses other header values. |
| A38 | nginx's own errors (malformed URL, 502, 504) are HTML from nginx, not the JSON error format. |
| A39 | SEAT_UNAVAILABLE puts `unavailable` inside the error object: `{ "error": { "code", "message", "unavailable": [...] } }`, in request order. |
| A40 | Create-hold checks in this order: event id not a UUID → 404; body (1–6 well-formed, distinct seat ids) → 400; event missing → 404; a well-formed id that isn't a seat of this event → 400. All of these run before the transaction, so none is ever stored under an idempotency key. |
| A41 | Two concurrent hold requests by one user for the same seat: the second waits on the seat lock and gets SEAT_UNAVAILABLE, not ACTIVE_HOLD_EXISTS. With different seats, the partial unique index answers ACTIVE_HOLD_EXISTS. |
| A42 | The confirm response lists `seatIds` in seat order (section, row, number). hold_seats keeps no request order, so the order of the hold response (A26) can't be repeated. |
| A43 | The hold rate limit is per user across all events (key `rl:hold:{userId}`), not per event. Retry-After is the whole seconds until the oldest counted request leaves the 60 s window, rounded up, at least 1. |
| A44 | Redis commands time out after 1 s (a hanging Redis gives a 503 in about 1 s, and /health reports it down). A hold request that timed out may still be counted in the window once Redis catches up, although it got a 503. |
| A45 | The Idempotency-Key is used exactly as sent (it is not UTF-8 decoded like X-User-Id), and its 1–255 limit counts characters as Node reads them, one per byte. An empty Idempotency-Key header counts as present, so it gets 400. A request with an invalid key still counts toward R8, because the limiter runs before validation (A9). |
| A46 | GET /me has no event in its path, so it covers all of the user's events (there is one in production). If the user has active holds in several events, `activeHold` is the newest. Seat ids are in seat order (as A42); bookings are oldest first, waitlist entries in join order. The three reads share one snapshot (a read-only REPEATABLE READ transaction, the one exception to "all transactions run at READ COMMITTED"). |
| A47 | Cancelling a waitlist entry: only a `waiting` entry is cancelled (204). Already cancelled → 204; `offered` → 409 WAITLIST_ENTRY_OFFERED (a new code, A7); missing or someone else's → 404 WAITLIST_ENTRY_NOT_FOUND (a new code). |
| A48 | Waitlist join validates like create-hold (A40): event id not a UUID → 404; section not exactly one of "A"–"E", or count not a whole JSON number 1–6 → 400; event missing → 404. |
| A49 | Load script: each user makes one hold attempt and does not retry after a 409; the brief says each user "tries to hold" and confirms "if the hold succeeds". So not every seat need be sold, and no user comes near the rate limit. |
| A50 | Load script: a user who sees fewer free seats than its random count (1–4) holds all the free ones; a user who sees none sends no hold, and the script prints how many did so. |
| A51 | Load script: a request times out after 30 s. p95 is nearest-rank over every request of that type, failures and timeouts included. Total run time runs from the first user's start to the last user's end; event setup and the DB checks are excluded. p95 is measured by the client, in one Node process, so it includes the load generator's own work: parsing the 500-seat JSON for every user, and the client connection pool. |
| A52 | Load script: any response other than the expected status (200 seats, 201 hold, 200 confirm) is a failed request, 409 SEAT_UNAVAILABLE included. It is labelled with the request type, the status and the error code, or `NGINX_HTML` (an nginx HTML error page), `NON_JSON_BODY`, `UNEXPECTED_STATUS` (JSON without an error code), `TIMEOUT`, or `NETWORK_ERROR` with the socket error code. |
| A53 | The page's countdowns (hold, offer, 429 wait) compare the server's `expiresAt` (or Retry-After) with the browser's clock. Skew between the browser and the database clock is not corrected, so a skewed browser shows the wrong time left; the server's answer still decides. |
| A54 | The page sends no Idempotency-Key. Double clicks are stopped by disabling every action button while a request is in flight, so IDEMPOTENCY_KEY_REUSED has a message but the page can't trigger it. |
| A55 | The page polls GET /events/:id/seats and GET /me once a second (the next poll starts 1 s after the previous one ends), plus GET /events/:id until it loads. Only POST /holds is rate limited, so polling never counts toward R8. |
| A56 | At zero the countdown shows "Expired" and Confirm/Cancel are disabled until a poll removes the hold. When the hold leaves GET /me and this tab did not confirm or cancel it, the page compares no clocks: if all its seats are in the user's bookings it says the hold was booked (e.g. confirmed in another tab), otherwise "Your hold ended" (expired, or cancelled elsewhere). A Confirm or Cancel sent by this tab shows only its own result. |
| A57 | Selected seats that stop being free are dropped from the selection at the next poll. Cancelled waitlist entries are not shown. An offered entry (A7) shows "offer active, see above" when the active hold is from the waitlist, in that entry's section, and the entry is the section's last offered one in GET /me (join order, A46); otherwise "offer ended". That is exact: a user has at most one waiting entry per section and is skipped while holding (A6), so a newer entry in the section can only be offered after the older offer ended. The page lists waitlist entries and bookings from GET /me, so across all events (A46). |
| A58 | The page trims the name and checks 1-50 code points with JS `trim()`, which trims more kinds of whitespace than Node does, so the page is slightly stricter than the API. |
| A59 | In Arabic the whole layout is mirrored, the seat grid included (seat 1 of a row is on the right). Seat ids, section letters, the event timezone and the countdowns are in `<bdi dir="ltr">`; dates use Arabic month names with Latin digits (`ar-JO-u-nu-latn`). |
| A60 | Page-side error codes: NETWORK_ERROR (no response), TIMEOUT (a GET with no answer in 5 s; POSTs and DELETEs get no timeout, because without an Idempotency-Key a timed-out one may still have happened), GATEWAY_ERROR (a 5xx whose body is not the JSON error format: nginx's HTML 502/504, or Next's proxy failing), BAD_RESPONSE (any other non-JSON body, e.g. nginx's HTML 400). An unknown code shows "Unexpected error (CODE)". |
| A61 | While the user has an active hold or offer, the page disables Hold and seat selection and says why, so it never spends a rate-limit slot (A9) on a certain ACTIVE_HOLD_EXISTS. "Use this name" is disabled while a request is in flight. |
| A62 | The user's own booked seats (from GET /me's bookings) get their own look, "Booked (yours)"; other booked seats look the same for everyone. The waitlist form shows the chosen section's free seats from the last poll (A63). Seat ids repeat across events and GET /me covers all of them (A46), so a name reused on a test event can see that event's booking as "Booked (yours)" on the seeded event, or that event's hold in the panel; tests and the load script use random names, so this only happens when a person types a name a test used. |
| A63 | The page offers a waitlist join only when holding directly can't serve it: the section list has only sections with fewer than 6 free seats, and the count list only counts above the section's free seats (free + 1 to 6; 0 free gives 1-6). Free seats come from the last poll. When a poll changes the options, the chosen section and count stay if still offered, otherwise move to the first offered one; the join sends what is shown. With no section offered, the form is replaced by one line. Existing entries stay listed whatever the free seats. This rule is in the page only: the API still accepts any valid join (A27). |
