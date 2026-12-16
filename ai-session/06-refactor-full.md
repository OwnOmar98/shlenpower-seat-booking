## User

This repo is a take-home. TASK.md is the brief, PLAN.md is the agreed design, CLAUDE.md and .claude/rules/ have the working rules. Read PLAN.md (§1 layout, §3 lock order, §4 transactions) and the backend code before anything else.

Steps 1-4 are done and committed. Before step 5, one refactor with no behaviour change: the backend has business logic and SQL inside the controllers. Reorganize apps/backend/src into one folder per feature module, the usual Nest shape: thin controllers (params, user id, status codes), services that own the transactions and SQL.

Target layout (create only these files):
  common/            api-error.ts, http-error.filter.ts, user-id.guard.ts (from http/), uuid.ts (the UUID regex)
  db/                db.module.ts, transaction.ts (unchanged)
  config/            unchanged
  redis/             redis.module.ts
  health/            health.controller.ts, health.module.ts
  events/            events.module.ts, events.controller.ts, events.service.ts, events.errors.ts (eventNotFound)
  holds/             holds.module.ts, holds.controller.ts, holds.service.ts (create, confirm, cancel), holds.errors.ts
  worker/            unchanged (release.service.ts, sweeper.service.ts, worker.module.ts)
  main.ts, worker.main.ts, app.module.ts (imports the feature modules), seed.ts, seed-event.ts

Rules:
- No repository layer. Each transaction (create hold, confirm, cancel, release) stays one readable function in its service, so the lock order in PLAN.md §3 reads top to bottom in one place. Splitting the SQL into repository methods would scatter it.
- Seat-id validation (parseSeatIds) moves with the create-hold logic into holds.service.ts or a small holds/seat-ids.ts, your call; nothing else.
- No DTO classes or class-validator: keep the current validation as is.
- Pure move: same SQL, same error codes and messages, same order of checks. Don't change behaviour, fix bugs or rename routes; if you see a bug, tell me instead.
- The guard's /health exemption must still work after HealthController moves.
- Tests import ReleaseService from the backend source; keep that path working (or update the import).
- Update PLAN.md §1 to the new layout. Step 5 will add idempotency/ and rate-limit/ folders, and step 6 waitlist/; mention that in §1, but don't create them.

Done means: docker compose up -d --build, run all five test files (every one uses code that moved), and show me them passing, `git status` with the moved files, typecheck and format:check. Stop there.

**Tool call: Bash**

```
{
  "command": "cat PLAN.md && ls .claude/rules && cat .claude/rules/*.md && find apps/backend -path '*/node_modules' -prune -o -type f -print | grep -v dist && cat apps/backend/package.json",
  "description": "Read plan, rules, and backend file list"
}
```

**Tool result:**

````
<persisted-output>
Output too large (48.1KB). Full output saved to: /home/own/.claude/projects/-home-own-shlenpower-seat-booking/9ddb496b-bd22-4daf-90ed-5c64be6e1317/tool-results/btfl0pbun.txt

Preview (first 2KB):
# PLAN: Event Seat Booking Service

TASK.md is the source of truth. This file records the agreed design and the build order.
"Done" for any step means it was run against `docker compose up` and the output was shown.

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
  src/worker.main.ts      worker entrypoint: NestFactory.createApplicationContext(WorkerModule), no HTTP server;
                          calls app.enableShutdownHooks() so `docker stop` (SIGTERM) stops the sweeper cleanly;
                          normally calls SweeperService.start(). Fault mode for the T3 SIGKILL test only: if
                          FAULT_KILL_HOLD_ID is set, it runs releaseHold(that id) with a hook that SIGKILLs the
                          process after the first offer write, never starts the sweeper, and exits 0 if
                          releaseHold returns (the hold was already released). Compose never sets it.
  src/worker/             WorkerModule = DbModule + ConfigModule + ReleaseService + SweeperService
...
</persisted-output>
````

**Tool call: Bash**

```
{
  "command": "sed -n 1,200p PLAN.md",
  "description": "Read PLAN.md first part"
}
```

**Tool call: Bash**

```
{
  "command": "find apps/backend tests* -path '*/node_modules' -prune -o -type f -print 2>/dev/null | grep -v dist; cat apps/backend/package.json package.json; ls; cat .claude/rules/*.md",
  "description": "List backend files, package.json, rules"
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
apps/backend/             one NestJS project, plain pg (no ORM), two entrypoints:
  migrations/             SQL migrations (node-pg-migrate, .sql files)
  src/seed.ts             idempotent seed (fixed event UUID), run by the migrate service
  src/db/                 DbModule: pg Pool provider (shared by both entrypoints)
  src/config/             ConfigModule: env parsing (shared by both entrypoints)
  src/main.ts             API entrypoint: NestFactory.create(AppModule), HTTP on :3000
  src/app.module.ts       AppModule = DbModule + ConfigModule + RedisModule + HTTP feature modules
                          (controllers, X-User-Id guard, rate limiter, idempotency)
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
  response_body   jsonb,
  created_at      timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
CREATE INDEX idempotency_cleanup ON idempotency_keys (created_at);
-- Lookups treat rows older than 24 h as absent; the worker cleanup only reclaims space.
```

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
2. **Section advisory locks**: `pg_advisory_xact_lock(hashtext(event_id || ':' || section))`, in alphabetical section order. Only the worker takes these.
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

## 4. Transactions, step by step

All transactions run at READ COMMITTED.

### 4.1 Request pipeline (API), in order
````

**Tool result:**

```
apps/backend/package.json
apps/backend/tsconfig.json
tests/vitest.config.ts
tests/confirm-cancel.test.ts
tests/package.json
tests/global-setup.ts
tests/release.test.ts
tests/helpers.ts
tests/tsconfig.json
tests/holds.test.ts
tests/smoke.test.ts
tests/reads.test.ts
apps/backend/src/seed.ts
apps/backend/src/holds.controller.ts
apps/backend/src/health.controller.ts
apps/backend/src/app.module.ts
apps/backend/src/main.ts
apps/backend/src/worker.main.ts
apps/backend/src/redis.module.ts
apps/backend/src/events.controller.ts
apps/backend/src/seed-event.ts
apps/backend/migrations/001_init.sql
apps/backend/src/config/config.module.ts
apps/backend/src/http/api-error.ts
apps/backend/src/http/http-error.filter.ts
apps/backend/src/http/user-id.guard.ts
apps/backend/src/db/db.module.ts
apps/backend/src/db/transaction.ts
apps/backend/src/worker/sweeper.service.ts
apps/backend/src/worker/worker.module.ts
apps/backend/src/worker/release.service.ts
{
  "name": "backend",
  "private": true,
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "migrate": "node-pg-migrate up -m migrations"
  },
  "dependencies": {
    "@nestjs/common": "^12.7.1",
    "@nestjs/core": "^12.7.1",
    "@nestjs/platform-express": "^12.7.1",
    "ioredis": "^6.2.0",
    "node-pg-migrate": "^9.0.1",
    "pg": "^8.23.1",
    "reflect-metadata": "^0.2.2",
    "rxjs": "^7.8.2"
  },
  "devDependencies": {
    "@types/node": "^22.20.8",
    "@types/pg": "^8.23.1",
    "typescript": "^7.0.2"
  }
}
{
  "name": "shlenpower-seat-booking",
  "private": true,
  "workspaces": [
    "apps/backend",
    "apps/web",
    "tests"
  ],
  "scripts": {
    "test": "docker compose run --rm --build tools npm run test -w tests",
    "format": "prettier --write .",
    "format:check": "prettier --check .",
    "typecheck": "tsc --noEmit -p apps/backend && tsc --noEmit -p apps/web && tsc --noEmit -p tests"
  },
  "devDependencies": {
    "prettier": "^3.10.3"
  }
}
ai-session/
apps/
nginx/
tests/
CLAUDE.local.md  349B
CLAUDE.md  1.3K
Dockerfile  540B
PLAN.md  45.3K
README.md  645B
TASK.md  11.0K
docker-compose.yml  2.2K
package-lock.json  148.6K
package.json  458B
... (1 filtered)
[+1 hidden: rtk recall 6d55025d6531]
---
paths:
  - 'apps/backend/**'
---

# Database rules

- Schema changes go through a new migration file. Never edit an applied migration, and never let code create or alter tables.
- Plain `pg` with parameterized queries only. Never build SQL by joining strings that contain request values.
- Hold timestamps: set `created_at` and `expires_at` together in SQL from one `clock_timestamp()`, never from JS. The CHECK constraint rejects anything else.
- Expiry decisions use `clock_timestamp()` in a separate statement that runs after the row lock is held, not `now()`.
- Follow the lock order in PLAN.md §3. Lock every seat a transaction will touch in one `SELECT ... ORDER BY section, row_number, seat_number FOR NO KEY UPDATE` before writing any seat.
- Use `FOR NO KEY UPDATE`, not `FOR UPDATE`: the composite foreign keys take key-share locks that `FOR UPDATE` would conflict with.
- Every `UPDATE seats` sets `updated_at = clock_timestamp()`; there is no trigger.
---
paths:
  - 'tests/**'
  - 'load/**'
---

# Testing rules

- Tests and the load script run in the `tools` container against the `docker compose up` stack. Never mock Postgres or Redis.
- Each test file creates its own event. Every user id and idempotency key gets a per-run random suffix, so reruns within 60 s or 24 h still pass.
- Assert invariants on database state (seats, holds, bookings, hold_seats), not only on HTTP responses.
- A race test prints how each side won. If one side always wins, say so: the race may not be real.
- After changing backend code, run `docker compose up -d --build` before running tests, so the APIs and workers run the new code too.
```

**Tool call: Bash**

```
{
  "command": "sed -n 200,420p PLAN.md",
  "description": "Read PLAN.md section 4"
}
```

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking/apps/backend/src && for f in app.module.ts main.ts worker.main.ts redis.module.ts health.controller.ts events.controller.ts holds.controller.ts http/*.ts db/*.ts worker/*.ts seed.ts seed-event.ts config/config.module.ts; do echo \"=== $f\"; cat -n $f; done",
  "description": "Print all backend source files"
}
```

**Tool result:**

````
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
3. pg_advisory_xact_lock per section, in order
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
         INSERT holds (event_id, user_id, waitlist_entry_id, created_at, expires_at)  -- clock_timestamp() pattern
           -> 23505 on holds_one_active_per_user: ROLLBACK TO SAVEPOINT offer; skip (entry stays waiting)
         INSERT hold_seats ...
         UPDATE seats SET current_hold_id=$offer, updated_at=clock_timestamp() WHERE ...
         UPDATE waitlist_entries SET status='offered', offered_at=clock_timestamp() WHERE id=$entry
       RELEASE SAVEPOINT offer
       hooks.afterFirstOffer?.()        -- T3: throws (throw variant) or SIGKILLs the process (kill variant), before commit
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
  - canonicalJSON sorts object keys and keeps arrays as sent, so seat order matters.
  - A missing body counts as `{}`.
- **Lookup (read-only, before the limiter, outside any transaction):**
  `SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE user_id=$u AND key=$k AND created_at > clock_timestamp() - interval '24 hours'`
  - same hash: replay the stored status and body (no rate limit, no business logic).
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

  - No row returned means a concurrent request with the same key committed first; this INSERT waited on its lock. ROLLBACK, run the lookup again, then replay or return 422.
- **`SAVEPOINT biz`, then the business steps:**
  - success: `UPDATE idempotency_keys SET response_status, response_body`.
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
  - `INSERT waitlist_entries`; 23505 → 409 ALREADY_ON_WAITLIST.
  - Section must be A–E and count 1–6, else 400.
  - Position = `count(*)` of waiting entries in the section with `seq <= mine`.
  - Joining does not trigger matching.
- **Cancel:**
  - `UPDATE waitlist_entries SET status='cancelled', cancelled_at=clock_timestamp() WHERE id=$id AND user_id=$u AND status <> 'cancelled'`.
  - Not mine or missing → 404; otherwise 204. An already-cancelled entry also returns 204.
  - The UPDATE's row lock serializes it against the worker's entry lock.
- **Seats:** `held` if `current_hold_id` is set, `booked` if `current_booking_id` is set, `mine` if the current hold is mine, active and not past expiry, otherwise `free`.
- **GET /me:**
  - activeHold = `status='active' AND expires_at > clock_timestamp()`; `fromWaitlist = waitlist_entry_id IS NOT NULL`.
  - bookings = `{ bookingId, seatIds, createdAt }`.
  - waitlist = all of my entries; `position` is null unless the entry is waiting.
- **GET /events** (added): lists events, so the page finds the seeded fixed-UUID event.
````

**Tool result:**

```
<persisted-output>
Output too large (33.3KB). Full output saved to: /home/own/.claude/projects/-home-own-shlenpower-seat-booking/9ddb496b-bd22-4daf-90ed-5c64be6e1317/tool-results/b9xqxb5kt.txt

Preview (first 2KB):
=== app.module.ts
 1 │ import { Module } from '@nestjs/common';
 2 │ import { APP_FILTER, APP_GUARD } from '@nestjs/core';
 3 │ import { ConfigModule } from './config/config.module';
 4 │ import { DbModule } from './db/db.module';
 5 │ import { EventsController } from './events.controller';
 6 │ import { HealthController } from './health.controller';
 7 │ import { HoldsController } from './holds.controller';
 8 │ import { HttpErrorFilter } from './http/http-error.filter';
 9 │ import { UserIdGuard } from './http/user-id.guard';
10 │ import { RedisModule } from './redis.module';
11 │ 
12 │ @Module({
13 │   imports: [ConfigModule, DbModule, RedisModule],
14 │   controllers: [HealthController, EventsController, HoldsController],
15 │   providers: [
16 │     { provide: APP_GUARD, useClass: UserIdGuard },
17 │     { provide: APP_FILTER, useClass: HttpErrorFilter },
18 │   ],
19 │ })
20 │ export class AppModule {}
=== main.ts
 1 │ import 'reflect-metadata';
 2 │ import { NestFactory } from '@nestjs/core';
 3 │ import type { IncomingMessage, ServerResponse } from 'node:http';
 4 │ import { AppModule } from './app.module';
 5 │ import { Config } from './config/config.module';
 6 │ 
 7 │ async function bootstrap() {
 8 │   const app = await NestFactory.create(AppModule);
 9 │   const { instanceId } = app.get(Config);
10 │   app.use((_req: IncomingMessage, res: ServerResponse, next: () => void) => {
11 │     res.setHeader('X-Instance', instanceId);
12 │     next();
13 │   });
14 │   app.enableShutdownHooks();
15 │   await app.listen(3000);
16 │ }
17 │ 
18 │ void bootstrap();
=== worker.main.ts
 1 │ import 'reflect-metadata';
 2 │ import { NestFactory } from '@nestjs/core';
 3 │ import { SweeperService } from './worker/sweeper.service';
 4 │ import { WorkerModule } from './worker/worker.module';
 5 │ 
 6 │ async function bootstrap() {
 7 │   const app = await NestFactory.createApplicationContext(WorkerModule);
 8 │   app.enableShutdownHooks();
...
</persisted-output>
```

**Tool call: Read**

```
{
  "file_path": "/home/own/.claude/projects/-home-own-shlenpower-seat-booking/9ddb496b-bd22-4daf-90ed-5c64be6e1317/tool-results/b9xqxb5kt.txt"
}
```

**Tool result:**

```
1	=== app.module.ts
2	 1 │ import { Module } from '@nestjs/common';
3	 2 │ import { APP_FILTER, APP_GUARD } from '@nestjs/core';
4	 3 │ import { ConfigModule } from './config/config.module';
5	 4 │ import { DbModule } from './db/db.module';
6	 5 │ import { EventsController } from './events.controller';
7	 6 │ import { HealthController } from './health.controller';
8	 7 │ import { HoldsController } from './holds.controller';
9	 8 │ import { HttpErrorFilter } from './http/http-error.filter';
10	 9 │ import { UserIdGuard } from './http/user-id.guard';
11	10 │ import { RedisModule } from './redis.module';
12	11 │ 
13	12 │ @Module({
14	13 │   imports: [ConfigModule, DbModule, RedisModule],
15	14 │   controllers: [HealthController, EventsController, HoldsController],
16	15 │   providers: [
17	16 │     { provide: APP_GUARD, useClass: UserIdGuard },
18	17 │     { provide: APP_FILTER, useClass: HttpErrorFilter },
19	18 │   ],
20	19 │ })
21	20 │ export class AppModule {}
22	=== main.ts
23	 1 │ import 'reflect-metadata';
24	 2 │ import { NestFactory } from '@nestjs/core';
25	 3 │ import type { IncomingMessage, ServerResponse } from 'node:http';
26	 4 │ import { AppModule } from './app.module';
27	 5 │ import { Config } from './config/config.module';
28	 6 │ 
29	 7 │ async function bootstrap() {
30	 8 │   const app = await NestFactory.create(AppModule);
31	 9 │   const { instanceId } = app.get(Config);
32	10 │   app.use((_req: IncomingMessage, res: ServerResponse, next: () => void) => {
33	11 │     res.setHeader('X-Instance', instanceId);
34	12 │     next();
35	13 │   });
36	14 │   app.enableShutdownHooks();
37	15 │   await app.listen(3000);
38	16 │ }
39	17 │ 
40	18 │ void bootstrap();
41	=== worker.main.ts
42	 1 │ import 'reflect-metadata';
43	 2 │ import { NestFactory } from '@nestjs/core';
44	 3 │ import { SweeperService } from './worker/sweeper.service';
45	 4 │ import { WorkerModule } from './worker/worker.module';
46	 5 │ 
47	 6 │ async function bootstrap() {
48	 7 │   const app = await NestFactory.createApplicationContext(WorkerModule);
49	 8 │   app.enableShutdownHooks();
50	 9 │   app.get(SweeperService).start();
51	10 │ }
52	11 │ 
53	12 │ void bootstrap();
54	=== redis.module.ts
55	 1 │ import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
56	 2 │ import Redis from 'ioredis';
57	 3 │ import { required } from './config/config.module';
58	 4 │ 
59	 5 │ @Global()
60	 6 │ @Module({
61	 7 │   providers: [
62	 8 │     {
63	 9 │       provide: Redis,
64	10 │       // fail a command after one reconnect attempt instead of queueing it forever
65	11 │       useFactory: () => new Redis(required('REDIS_URL'), { maxRetriesPerRequest: 1 }),
66	12 │     },
67	13 │   ],
68	14 │   exports: [Redis],
69	15 │ })
70	16 │ export class RedisModule implements OnApplicationShutdown {
71	17 │   constructor(@Inject(Redis) private readonly redis: Redis) {}
72	18 │ 
73	19 │   onApplicationShutdown() {
74	20 │     this.redis.disconnect();
75	21 │   }
76	22 │ }
77	=== health.controller.ts
78	 1 │ import { Controller, Get, Inject } from '@nestjs/common';
79	 2 │ import Redis from 'ioredis';
80	 3 │ import { Pool } from 'pg';
81	 4 │ 
82	 5 │ @Controller()
83	 6 │ export class HealthController {
84	 7 │   constructor(
85	 8 │     @Inject(Pool) private readonly pool: Pool,
86	 9 │     @Inject(Redis) private readonly redis: Redis,
87	10 │   ) {}
88	11 │ 
89	12 │   // Always 200, as the API spec requires; the body says which connection is down.
90	13 │   @Get('health')
91	14 │   async health() {
92	15 │     const [postgres, redis] = await Promise.all([
93	16 │       this.pool.query('SELECT 1').then(
94	17 │         () => 'ok',
95	18 │         () => 'down',
96	19 │       ),
97	20 │       this.redis.ping().then(
98	21 │         () => 'ok',
99	22 │         () => 'down',
100	23 │       ),
101	24 │     ]);
102	25 │     return { postgres, redis };
103	26 │   }
104	27 │ }
105	=== events.controller.ts
106	 1 │ import { Controller, Get, Inject, Param } from '@nestjs/common';
107	 2 │ import { Pool } from 'pg';
108	 3 │ import { ApiError } from './http/api-error';
109	 4 │ import { UserId } from './http/user-id.guard';
110	 5 │ 
111	 6 │ export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
112	 7 │ 
113	 8 │ const EVENT_COLUMNS = `
114	 9 │   e.id, e.name, e.starts_at AS "startsAt", e.timezone,
115	10 │   ARRAY(SELECT DISTINCT section::text FROM seats WHERE event_id = e.id ORDER BY 1) AS sections`;
116	11 │ 
117	12 │ @Controller('events')
118	13 │ export class EventsController {
119	14 │   constructor(@Inject(Pool) private readonly pool: Pool) {}
120	15 │ 
121	16 │   @Get()
122	17 │   async list() {
123	18 │     const { rows } = await this.pool.query(
124	19 │       `SELECT ${EVENT_COLUMNS} FROM events e ORDER BY e.starts_at, e.id`,
125	20 │     );
126	21 │     return rows;
127	22 │   }
128	23 │ 
129	24 │   @Get(':eventId')
130	25 │   async get(@Param('eventId') eventId: string) {
131	26 │     return this.findEvent(eventId);
132	27 │   }
133	28 │ 
134	29 │   // Status rules: PLAN.md §4.8. A hold past its expiry shows as "held" even to its owner.
135	30 │   // statement_timestamp(), not clock_timestamp(): one time for every row, so a hold expiring
136	31 │   // mid-scan can't show as "mine" on some seats and "held" on others.
137	32 │   @Get(':eventId/seats')
138	33 │   async seats(@Param('eventId') eventId: string, @UserId() userId: string) {
139	34 │     if (!UUID.test(eventId)) throw eventNotFound();
140	35 │     const { rows } = await this.pool.query(
141	36 │       `SELECT s.seat_id AS "seatId", s.section, s.row_number AS "row", s.seat_number AS "number",
142	37 │               CASE
143	38 │                 WHEN s.current_booking_id IS NOT NULL THEN 'booked'
144	39 │                 WHEN h.user_id = $2 AND h.status = 'active' AND h.expires_at > statement_timestamp() THEN 'mine'
145	40 │                 WHEN s.current_hold_id IS NOT NULL THEN 'held'
146	41 │                 ELSE 'free'
147	42 │               END AS status
148	43 │          FROM seats s
149	44 │          LEFT JOIN holds h ON h.id = s.current_hold_id
150	45 │         WHERE s.event_id = $1
151	46 │         ORDER BY s.section, s.row_number, s.seat_number`,
152	47 │       [eventId, userId],
153	48 │     );
154	49 │     // An event always has seats, so only an empty result needs the existence check.
155	50 │     if (rows.length === 0) await this.findEvent(eventId);
156	51 │     return rows;
157	52 │   }
158	53 │ 
159	54 │   private async findEvent(eventId: string) {
160	55 │     if (!UUID.test(eventId)) throw eventNotFound();
161	56 │     const { rows } = await this.pool.query(
162	57 │       `SELECT ${EVENT_COLUMNS} FROM events e WHERE e.id = $1`,
163	58 │       [eventId],
164	59 │     );
165	60 │     if (rows.length === 0) throw eventNotFound();
166	61 │     return rows[0];
167	62 │   }
168	63 │ }
169	64 │ 
170	65 │ export function eventNotFound() {
171	66 │   return new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found');
172	67 │ }
173	=== holds.controller.ts
174	  1 │ import { Body, Controller, Delete, HttpCode, Inject, Param, Post } from '@nestjs/common';
175	  2 │ import { DatabaseError, Pool, PoolClient } from 'pg';
176	  3 │ import { withTransaction } from './db/transaction';
177	  4 │ import { UUID, eventNotFound } from './events.controller';
178	  5 │ import { ApiError } from './http/api-error';
179	  6 │ import { UserId } from './http/user-id.guard';
180	  7 │ 
181	  8 │ const SEAT_ID = /^[A-E]-(10|[1-9])-(10|[1-9])$/;
182	  9 │ const MAX_SEATS = 6;
183	 10 │ 
184	 11 │ @Controller()
185	 12 │ export class HoldsController {
186	 13 │   constructor(@Inject(Pool) private readonly pool: Pool) {}
187	 14 │ 
188	 15 │   // Pipeline: PLAN.md §4.1. The X-User-Id guard has already run.
189	 16 │   @Post('events/:eventId/holds')
190	 17 │   @HttpCode(201)
191	 18 │   async create(
192	 19 │     @Param('eventId') eventId: string,
193	 20 │     @Body() body: { seatIds?: unknown },
194	 21 │     @UserId() userId: string,
195	 22 │   ) {
196	 23 │     // Step 5: idempotency lookup (§4.6), then the rate limiter (§4.7), go here.
197	 24 │     if (!UUID.test(eventId)) throw eventNotFound();
198	 25 │     const seatIds = parseSeatIds(body?.seatIds);
199	 26 │     await this.checkSeatsExist(eventId, seatIds);
200	 27 │     // Every 400/404 is decided above, outside the transaction: none is stored under a key.
201	 28 │     return withTransaction(this.pool, (client) => {
202	 29 │       // Step 5: [key] claim the idempotency row and SAVEPOINT biz here (§4.6).
203	 30 │       return createHold(client, eventId, userId, seatIds);
204	 31 │     });
205	 32 │   }
206	 33 │ 
207	 34 │   // PLAN.md §4.3. Step 5 adds the idempotency lookup before, and the claim inside, the transaction.
208	 35 │   @Post('holds/:holdId/confirm')
209	 36 │   @HttpCode(200)
210	 37 │   async confirm(@Param('holdId') holdId: string, @UserId() userId: string) {
211	 38 │     if (!UUID.test(holdId)) throw holdNotFound();
212	 39 │     return withTransaction(this.pool, (client) => confirmHold(client, holdId, userId));
213	 40 │   }
214	 41 │ 
215	 42 │   // PLAN.md §4.4. Seats are left to the worker (A1).
216	 43 │   @Delete('holds/:holdId')
217	 44 │   @HttpCode(204)
218	 45 │   async cancel(@Param('holdId') holdId: string, @UserId() userId: string) {
219	 46 │     if (!UUID.test(holdId)) throw holdNotFound();
220	 47 │     await withTransaction(this.pool, async (client) => {
221	 48 │       await lockOwnHold(client, holdId, userId);
222	 49 │       const { rowCount } = await client.query(
223	 50 │         `UPDATE holds SET status = 'cancelled'
224	 51 │           WHERE id = $1 AND status = 'active' AND expires_at > clock_timestamp()`,
225	 52 │         [holdId],
226	 53 │       );
227	 54 │       if (rowCount === 0) throw holdNotActive(); // A19: past expiry counts as not active
228	 55 │     });
229	 56 │   }
230	 57 │ 
231	 58 │   private async checkSeatsExist(eventId: string, seatIds: string[]) {
232	 59 │     const { rows } = await this.pool.query<{ known: string[] }>(
233	 60 │       `SELECT ARRAY(SELECT seat_id FROM seats WHERE event_id = e.id AND seat_id = ANY($2)) AS known
234	 61 │          FROM events e WHERE e.id = $1`,
235	 62 │       [eventId, seatIds],
236	 63 │     );
237	 64 │     if (rows.length === 0) throw eventNotFound();
238	 65 │     const unknown = seatIds.filter((id) => !rows[0].known.includes(id));
239	 66 │     if (unknown.length > 0) {
240	 67 │       throw invalid(`Not seats of this event: ${unknown.join(', ')}`);
241	 68 │     }
242	 69 │   }
243	 70 │ }
244	 71 │ 
245	 72 │ // PLAN.md §4.2, lock order §3: own hold row, then the sorted seat rows, then the hold INSERT.
246	 73 │ async function createHold(client: PoolClient, eventId: string, userId: string, seatIds: string[]) {
247	 74 │   // 1. Lazy expiry of the caller's own dead hold; locks that row before any seat.
248	 75 │   await client.query(
249	 76 │     `UPDATE holds SET status = 'expired'
250	 77 │       WHERE event_id = $1 AND user_id = $2 AND status = 'active' AND expires_at <= clock_timestamp()`,
251	 78 │     [eventId, userId],
252	 79 │   );
253	 80 │   // 2.
254	 81 │   const active = await client.query(
255	 82 │     `SELECT 1 FROM holds WHERE event_id = $1 AND user_id = $2 AND status = 'active'`,
256	 83 │     [eventId, userId],
257	 84 │   );
258	 85 │   if (active.rowCount) throw activeHoldExists();
259	 86 │   // 3. A seat bound to any hold, even a dead unreleased one, is not free (A3).
260	 87 │   const { rows } = await client.query<{ seat_id: string; taken: boolean }>(
261	 88 │     `SELECT seat_id, (current_hold_id IS NOT NULL OR current_booking_id IS NOT NULL) AS taken
262	 89 │        FROM seats WHERE event_id = $1 AND seat_id = ANY($2)
263	 90 │       ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`,
264	 91 │     [eventId, seatIds],
265	 92 │   );
266	 93 │   const taken = new Set(rows.filter((r) => r.taken).map((r) => r.seat_id));
267	 94 │   if (taken.size > 0) {
268	 95 │     const unavailable = seatIds.filter((id) => taken.has(id));
269	 96 │     throw new ApiError(409, 'SEAT_UNAVAILABLE', notFreeMessage(unavailable), { unavailable });
270	 97 │   }
271	 98 │   // 4. Both timestamps from one clock_timestamp() (R4, and the CHECK on holds).
272	 99 │   const hold = await client
273	100 │     .query<{ id: string; expires_at: Date }>(
274	101 │       `INSERT INTO holds (event_id, user_id, created_at, expires_at)
275	102 │        SELECT $1, $2, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
276	103 │        RETURNING id, expires_at`,
277	104 │       [eventId, userId],
278	105 │     )
279	106 │     .then(
280	107 │       (res) => res.rows[0],
281	108 │       (err) => {
282	109 │         // Another request of this user got past step 2 at the same time and inserted first.
283	110 │         if (err instanceof DatabaseError && err.constraint === 'holds_one_active_per_user') {
284	111 │           throw activeHoldExists();
285	112 │         }
286	113 │         throw err;
287	114 │       },
288	115 │     );
289	116 │   // 5.
290	117 │   await client.query(
291	118 │     `INSERT INTO hold_seats (hold_id, event_id, seat_id) SELECT $1, $2, unnest($3::text[])`,
292	119 │     [hold.id, eventId, seatIds],
293	120 │   );
294	121 │   // 6.
295	122 │   const updated = await client.query(
296	123 │     `UPDATE seats SET current_hold_id = $3, updated_at = clock_timestamp()
297	124 │       WHERE event_id = $1 AND seat_id = ANY($2)`,
298	125 │     [eventId, seatIds, hold.id],
299	126 │   );
300	127 │   if (updated.rowCount !== seatIds.length) {
301	128 │     throw new Error(
302	129 │       `hold ${hold.id}: updated ${updated.rowCount} seats, expected ${seatIds.length}`,
303	130 │     );
304	131 │   }
305	132 │   return { holdId: hold.id, seatIds, status: 'active', expiresAt: hold.expires_at };
306	133 │ }
307	134 │ 
308	135 │ // 1. Lock the hold row first (§3); someone else's hold is reported as missing (A12).
309	136 │ async function lockOwnHold(client: PoolClient, holdId: string, userId: string) {
310	137 │   const { rows } = await client.query<{ event_id: string; user_id: string; status: string }>(
311	138 │     'SELECT event_id, user_id, status FROM holds WHERE id = $1 FOR NO KEY UPDATE',
312	139 │     [holdId],
313	140 │   );
314	141 │   if (rows.length === 0 || rows[0].user_id !== userId) throw holdNotFound();
315	142 │   return rows[0];
316	143 │ }
317	144 │ 
318	145 │ // PLAN.md §4.3, lock order §3: the hold row, then its seats sorted, then the seat write.
319	146 │ async function confirmHold(client: PoolClient, holdId: string, userId: string) {
320	147 │   const hold = await lockOwnHold(client, holdId, userId);
321	148 │   if (hold.status === 'expired') throw holdExpired();
322	149 │   if (hold.status !== 'active') throw holdNotActive();
323	150 │   // 2. The expiry decision, in its own statement after the lock wait (R5).
324	151 │   const confirmed = await client.query(
325	152 │     `UPDATE holds SET status = 'confirmed'
326	153 │       WHERE id = $1 AND status = 'active' AND expires_at > clock_timestamp()`,
327	154 │     [holdId],
328	155 │   );
329	156 │   if (confirmed.rowCount === 0) throw holdExpired();
330	157 │   // 3.
331	158 │   const {
332	159 │     rows: [booking],
333	160 │   } = await client.query<{ id: string }>(
334	161 │     'INSERT INTO bookings (event_id, hold_id, user_id) VALUES ($1, $2, $3) RETURNING id',
335	162 │     [hold.event_id, holdId, userId],
336	163 │   );
337	164 │   // 4. Lock the hold's seats in the one sorted SELECT (§3) before writing them: without it this
338	165 │   // UPDATE and a create-hold on the same seats can deadlock.
339	166 │   const { rows: seats } = await client.query<{ seat_id: string; current_hold_id: string | null }>(
340	167 │     `SELECT s.seat_id, s.current_hold_id FROM seats s
341	168 │        JOIN hold_seats hs ON hs.event_id = s.event_id AND hs.seat_id = s.seat_id
342	169 │       WHERE hs.hold_id = $1
343	170 │       ORDER BY s.section, s.row_number, s.seat_number FOR NO KEY UPDATE OF s`,
344	171 │     [holdId],
345	172 │   );
346	173 │   const updated = await client.query(
347	174 │     `UPDATE seats SET current_booking_id = $3, current_hold_id = NULL, updated_at = clock_timestamp()
348	175 │       WHERE event_id = $1 AND current_hold_id = $2`,
349	176 │     [hold.event_id, holdId, booking.id],
350	177 │   );
351	178 │   // Every seat of an active hold points at it (PLAN.md §2 note 7); anything else is a bug: 500.
352	179 │   if (updated.rowCount !== seats.length || seats.some((s) => s.current_hold_id !== holdId)) {
353	180 │     throw new Error(
354	181 │       `hold ${holdId}: updated ${updated.rowCount} seats, hold_seats has ${seats.length}`,
355	182 │     );
356	183 │   }
357	184 │   return { bookingId: booking.id, seatIds: seats.map((s) => s.seat_id) };
358	185 │ }
359	186 │ 
360	187 │ function parseSeatIds(value: unknown): string[] {
361	188 │   if (!Array.isArray(value) || value.length === 0) {
362	189 │     throw invalid('seatIds must be a non-empty array of seat ids');
363	190 │   }
364	191 │   if (value.length > MAX_SEATS) throw invalid(`At most ${MAX_SEATS} seats per hold`);
365	192 │   const bad = value.filter((id) => typeof id !== 'string' || !SEAT_ID.test(id));
366	193 │   if (bad.length > 0) throw invalid(`Invalid seat ids: ${bad.map(String).join(', ')}`);
367	194 │   if (new Set(value).size !== value.length) throw invalid('seatIds contains duplicates');
368	195 │   return value;
369	196 │ }
370	197 │ 
371	198 │ function notFreeMessage(ids: string[]) {
372	199 │   if (ids.length === 1) return `Seat ${ids[0]} is not free`;
373	200 │   return `Seats ${ids.slice(0, -1).join(', ')} and ${ids.at(-1)} are not free`;
374	201 │ }
375	202 │ 
376	203 │ function invalid(message: string) {
377	204 │   return new ApiError(400, 'INVALID_REQUEST', message);
378	205 │ }
379	206 │ 
380	207 │ function activeHoldExists() {
381	208 │   return new ApiError(409, 'ACTIVE_HOLD_EXISTS', 'You already have an active hold for this event');
382	209 │ }
383	210 │ 
384	211 │ function holdNotFound() {
385	212 │   return new ApiError(404, 'HOLD_NOT_FOUND', 'Hold not found');
386	213 │ }
387	214 │ 
388	215 │ function holdExpired() {
389	216 │   return new ApiError(409, 'HOLD_EXPIRED', 'The hold has expired');
390	217 │ }
391	218 │ 
392	219 │ function holdNotActive() {
393	220 │   return new ApiError(409, 'HOLD_NOT_ACTIVE', 'The hold is no longer active');
394	221 │ }
395	=== http/api-error.ts
396	 1 │ import { HttpException } from '@nestjs/common';
397	 2 │ 
398	 3 │ // A domain error with one of the API's error codes; HttpErrorFilter renders it.
399	 4 │ // `details` are extra fields inside the error object, e.g. SEAT_UNAVAILABLE's `unavailable`.
400	 5 │ export class ApiError extends HttpException {
401	 6 │   constructor(
402	 7 │     status: number,
403	 8 │     readonly code: string,
404	 9 │     message: string,
405	10 │     readonly details?: Record<string, unknown>,
406	11 │   ) {
407	12 │     super(message, status);
408	13 │   }
409	14 │ }
410	=== http/http-error.filter.ts
411	 1 │ import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
412	 2 │ import { HttpAdapterHost } from '@nestjs/core';
413	 3 │ import { ApiError } from './api-error';
414	 4 │ 
415	 5 │ // Every error leaves the API as { error: { code, message } }, including Nest's own
416	 6 │ // (unknown route) and the body parser's (malformed JSON).
417	 7 │ @Catch()
418	 8 │ export class HttpErrorFilter implements ExceptionFilter {
419	 9 │   private readonly logger = new Logger(HttpErrorFilter.name);
420	10 │ 
421	11 │   constructor(private readonly adapterHost: HttpAdapterHost) {}
422	12 │ 
423	13 │   catch(exception: unknown, host: ArgumentsHost) {
424	14 │     const { status, code, message, details } = this.describe(exception);
425	15 │     const res = host.switchToHttp().getResponse();
426	16 │     this.adapterHost.httpAdapter.reply(res, { error: { ...details, code, message } }, status);
427	17 │   }
428	18 │ 
429	19 │   private describe(exception: unknown) {
430	20 │     if (exception instanceof ApiError) {
431	21 │       const { code, message, details } = exception;
432	22 │       return { status: exception.getStatus(), code, message, details };
433	23 │     }
434	24 │     // Nest's own exceptions, and body-parser errors (they carry a 4xx `status`)
435	25 │     const status =
436	26 │       exception instanceof HttpException
437	27 │         ? exception.getStatus()
438	28 │         : ((exception as { status?: unknown })?.status ?? 500);
439	29 │     if (typeof status === 'number' && status >= 400 && status < 500) {
440	30 │       const code = status === 404 ? 'NOT_FOUND' : 'INVALID_REQUEST';
441	31 │       return { status, code, message: (exception as Error).message };
442	32 │     }
443	33 │     this.logger.error(exception);
444	34 │     return { status: 500, code: 'INTERNAL_ERROR', message: 'Internal server error' };
445	35 │   }
446	36 │ }
447	=== http/user-id.guard.ts
448	 1 │ import { CanActivate, ExecutionContext, Injectable, createParamDecorator } from '@nestjs/common';
449	 2 │ import type { IncomingMessage } from 'node:http';
450	 3 │ import { HealthController } from '../health.controller';
451	 4 │ import { ApiError } from './api-error';
452	 5 │ 
453	 6 │ type UserRequest = IncomingMessage & { userId?: string };
454	 7 │ 
455	 8 │ // ignoreBOM keeps a leading BOM: stripping it would make "\uFEFFa" the same user as "a".
456	 9 │ const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
457	10 │ 
458	11 │ // PLAN.md §4.1 step 1: X-User-Id is 1-50 code points after decoding. Node has already trimmed
459	12 │ // spaces at both ends of the value.
460	13 │ // /health is exempt: Docker's healthcheck calls it without a user.
461	14 │ @Injectable()
462	15 │ export class UserIdGuard implements CanActivate {
463	16 │   canActivate(context: ExecutionContext) {
464	17 │     if (context.getClass() === HealthController) return true;
465	18 │     const req = context.switchToHttp().getRequest<UserRequest>();
466	19 │     const userId = decode(req.headers['x-user-id']);
467	20 │     const length = userId === undefined ? 0 : [...userId].length;
468	21 │     if (length < 1 || length > 50) {
469	22 │       throw new ApiError(400, 'INVALID_REQUEST', 'X-User-Id header must be 1 to 50 characters');
470	23 │     }
471	24 │     req.userId = userId;
472	25 │     return true;
473	26 │   }
474	27 │ }
475	28 │ 
476	29 │ // Node reads header values as latin1, so a UTF-8 name arrives as one char per byte.
477	30 │ // Recover the UTF-8 text; bytes that are not valid UTF-8 keep their latin1 reading.
478	31 │ function decode(raw: string | string[] | undefined) {
479	32 │   if (typeof raw !== 'string') return raw?.join(', ');
480	33 │   try {
481	34 │     return utf8.decode(Buffer.from(raw, 'latin1'));
482	35 │   } catch {
483	36 │     return raw;
484	37 │   }
485	38 │ }
486	39 │ 
487	40 │ // The validated, decoded X-User-Id. Controllers read it here, never from the raw header.
488	41 │ export const UserId = createParamDecorator(
489	42 │   (_: unknown, context: ExecutionContext) =>
490	43 │     context.switchToHttp().getRequest<UserRequest>().userId!,
491	44 │ );
492	=== db/db.module.ts
493	 1 │ import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
494	 2 │ import { Pool } from 'pg';
495	 3 │ import { Config } from '../config/config.module';
496	 4 │ 
497	 5 │ @Global()
498	 6 │ @Module({
499	 7 │   providers: [
500	 8 │     {
501	 9 │       provide: Pool,
502	10 │       inject: [Config],
503	11 │       useFactory: (config: Config) => {
504	12 │         const pool = new Pool({
505	13 │           connectionString: config.databaseUrl,
506	14 │           max: config.pgPoolSize,
507	15 │           connectionTimeoutMillis: 2000,
508	16 │         });
509	17 │         // An idle client that loses its connection emits 'error'; unhandled, it kills the process.
510	18 │         pool.on('error', (err) => new Logger('DbModule').error(`idle pg client: ${err.message}`));
511	19 │         return pool;
512	20 │       },
513	21 │     },
514	22 │   ],
515	23 │   exports: [Pool],
516	24 │ })
517	25 │ export class DbModule implements OnApplicationShutdown {
518	26 │   constructor(@Inject(Pool) private readonly pool: Pool) {}
519	27 │ 
520	28 │   onApplicationShutdown() {
521	29 │     return this.pool.end();
522	30 │   }
523	31 │ }
524	=== db/transaction.ts
525	 1 │ import { Pool, PoolClient } from 'pg';
526	 2 │ 
527	 3 │ // Runs fn in one READ COMMITTED transaction: COMMIT on success, ROLLBACK on any throw.
528	 4 │ export async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>) {
529	 5 │   const client = await pool.connect();
530	 6 │   try {
531	 7 │     await client.query('BEGIN');
532	 8 │     const result = await fn(client);
533	 9 │     await client.query('COMMIT');
534	10 │     client.release();
535	11 │     return result;
536	12 │   } catch (err) {
537	13 │     // A client whose ROLLBACK fails is broken: destroy it instead of returning it to the pool.
538	14 │     await client.query('ROLLBACK').then(
539	15 │       () => client.release(),
540	16 │       (rollbackErr: Error) => client.release(rollbackErr),
541	17 │     );
542	18 │     throw err;
543	19 │   }
544	20 │ }
545	=== worker/release.service.ts
546	 1 │ import { Inject, Injectable } from '@nestjs/common';
547	 2 │ import { Pool, PoolClient } from 'pg';
548	 3 │ import { withTransaction } from '../db/transaction';
549	 4 │ 
550	 5 │ // PLAN.md §4.5. Waitlist offers (sections, advisory locks, free-seat locks) arrive in build step 6.
551	 6 │ @Injectable()
552	 7 │ export class ReleaseService {
553	 8 │   constructor(@Inject(Pool) private readonly pool: Pool) {}
554	 9 │ 
555	10 │   // Used by T2 (and T3 later): claims the hold by id with a blocking lock, not SKIP LOCKED.
556	11 │   // Returns true if this call released it.
557	12 │   releaseHold(holdId: string) {
558	13 │     return withTransaction(this.pool, async (client) => {
559	14 │       const { rowCount } = await client.query(
560	15 │         'SELECT 1 FROM holds WHERE id = $1 FOR NO KEY UPDATE',
561	16 │         [holdId],
562	17 │       );
563	18 │       return rowCount === 1 && this.releaseSteps(client, holdId);
564	19 │     });
565	20 │   }
566	21 │ 
567	22 │   // Sweeper claim: the next due hold another worker hasn't locked. Cancelled holds first, so
568	23 │   // they don't queue behind overdue expiries.
569	24 │   async claimNext(client: PoolClient, skip: string[]): Promise<string | undefined> {
570	25 │     const { rows } = await client.query<{ id: string }>(
571	26 │       `SELECT id FROM holds
572	27 │         WHERE ((status = 'active' AND expires_at <= clock_timestamp())
573	28 │             OR (status IN ('expired', 'cancelled') AND released_at IS NULL))
574	29 │           AND id <> ALL($1::uuid[])
575	30 │         ORDER BY (status <> 'cancelled'), expires_at
576	31 │         LIMIT 1
577	32 │           FOR NO KEY UPDATE SKIP LOCKED`,
578	33 │       [skip],
579	34 │     );
580	35 │     return rows[0]?.id;
581	36 │   }
582	37 │ 
583	38 │   // Runs with the hold row already locked. Returns false (a no-op) if the hold isn't due,
584	39 │   // is confirmed, or was already released: released_at makes a second run harmless.
585	40 │   async releaseSteps(client: PoolClient, holdId: string) {
586	41 │     // 1. The expiry decision, made after the lock is held (R5).
587	42 │     await client.query(
588	43 │       `UPDATE holds SET status = 'expired'
589	44 │         WHERE id = $1 AND status = 'active' AND expires_at <= clock_timestamp()`,
590	45 │       [holdId],
591	46 │     );
592	47 │     const {
593	48 │       rows: [hold],
594	49 │     } = await client.query<{ event_id: string; status: string; released_at: Date | null }>(
595	50 │       'SELECT event_id, status, released_at FROM holds WHERE id = $1',
596	51 │       [holdId],
597	52 │     );
598	53 │     if (!['expired', 'cancelled'].includes(hold.status) || hold.released_at) return false;
599	54 │     // Lock order §3: hold row, then the seats in one sorted SELECT, before any seat write.
600	55 │     await client.query(
601	56 │       `SELECT 1 FROM seats WHERE event_id = $1 AND current_hold_id = $2
602	57 │         ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`,
603	58 │       [hold.event_id, holdId],
604	59 │     );
605	60 │     await client.query(
606	61 │       `UPDATE seats SET current_hold_id = NULL, updated_at = clock_timestamp()
607	62 │         WHERE event_id = $1 AND current_hold_id = $2`,
608	63 │       [hold.event_id, holdId],
609	64 │     );
610	65 │     await client.query('UPDATE holds SET released_at = clock_timestamp() WHERE id = $1', [holdId]);
611	66 │     return true;
612	67 │   }
613	68 │ }
614	=== worker/sweeper.service.ts
615	 1 │ import { BeforeApplicationShutdown, Inject, Injectable, Logger } from '@nestjs/common';
616	 2 │ import { Pool } from 'pg';
617	 3 │ import { Config } from '../config/config.module';
618	 4 │ import { withTransaction } from '../db/transaction';
619	 5 │ import { ReleaseService } from './release.service';
620	 6 │ 
621	 7 │ const POLL_MS = 500;
622	 8 │ const MAX_ATTEMPTS = 3;
623	 9 │ 
624	10 │ // PLAN.md §4.5 sweeper loop: one hold per transaction, SKIP LOCKED so the two workers never
625	11 │ // wait on each other. A hold that fails 3 times is skipped by this process (A25).
626	12 │ @Injectable()
627	13 │ export class SweeperService implements BeforeApplicationShutdown {
628	14 │   private readonly logger = new Logger(SweeperService.name);
629	15 │   private readonly attempts = new Map<string, number>();
630	16 │   private readonly poisoned = new Set<string>();
631	17 │   private stopped = false;
632	18 │   private running?: Promise<void>;
633	19 │   private wake?: () => void;
634	20 │ 
635	21 │   constructor(
636	22 │     private readonly config: Config,
637	23 │     private readonly release: ReleaseService,
638	24 │     @Inject(Pool) private readonly pool: Pool,
639	25 │   ) {}
640	26 │ 
641	27 │   start() {
642	28 │     this.logger.log(`${this.config.instanceId}: sweeper started`);
643	29 │     this.running = this.loop();
644	30 │   }
645	31 │ 
646	32 │   // Not onApplicationShutdown: Nest runs that on DbModule first, which would end the pool
647	33 │   // under an in-flight release.
648	34 │   async beforeApplicationShutdown() {
649	35 │     this.stopped = true;
650	36 │     this.wake?.();
651	37 │     await this.running;
652	38 │   }
653	39 │ 
654	40 │   private async loop() {
655	41 │     while (!this.stopped) {
656	42 │       // Keep draining while there is work; sleep only when idle or after an error.
657	43 │       if (!(await this.tick()) && !this.stopped) await this.sleep(POLL_MS);
658	44 │     }
659	45 │   }
660	46 │ 
661	47 │   private async tick() {
662	48 │     let id: string | undefined;
663	49 │     try {
664	50 │       const released = await withTransaction(this.pool, async (client) => {
665	51 │         id = await this.release.claimNext(client, [...this.poisoned]);
666	52 │         return id !== undefined && this.release.releaseSteps(client, id);
667	53 │       });
668	54 │       if (id !== undefined) this.attempts.delete(id);
669	55 │       // Logged after COMMIT, so each line is a release that happened.
670	56 │       if (released) this.logger.log(`${this.config.instanceId}: released hold ${id}`);
671	57 │       return id !== undefined;
672	58 │     } catch (err) {
673	59 │       if (id === undefined) {
674	60 │         this.logger.error(`${this.config.instanceId}: sweep failed: ${(err as Error).message}`);
675	61 │         return false;
676	62 │       }
677	63 │       const n = (this.attempts.get(id) ?? 0) + 1;
678	64 │       this.attempts.set(id, n);
679	65 │       if (n >= MAX_ATTEMPTS) this.poisoned.add(id);
680	66 │       this.logger.error(
681	67 │         `${this.config.instanceId}: release of hold ${id} failed (attempt ${n}` +
682	68 │           `${n >= MAX_ATTEMPTS ? ', skipping it from now on' : ''}): ${(err as Error).message}`,
683	69 │       );
684	70 │       return false;
685	71 │     }
686	72 │   }
687	73 │ 
688	74 │   private sleep(ms: number) {
689	75 │     return new Promise<void>((resolve) => {
690	76 │       const timer = setTimeout(resolve, ms);
691	77 │       this.wake = () => {
692	78 │         clearTimeout(timer);
693	79 │         resolve();
694	80 │       };
695	81 │     });
696	82 │   }
697	83 │ }
698	=== worker/worker.module.ts
699	 1 │ import { Module } from '@nestjs/common';
700	 2 │ import { ConfigModule } from '../config/config.module';
701	 3 │ import { DbModule } from '../db/db.module';
702	 4 │ import { ReleaseService } from './release.service';
703	 5 │ import { SweeperService } from './sweeper.service';
704	 6 │ 
705	 7 │ @Module({
706	 8 │   imports: [ConfigModule, DbModule],
707	 9 │   providers: [ReleaseService, SweeperService],
708	10 │ })
709	11 │ export class WorkerModule {}
710	=== seed.ts
711	 1 │ import { Client } from 'pg';
712	 2 │ import { SEED_EVENT_ID } from './seed-event';
713	 3 │ 
714	 4 │ async function seed() {
715	 5 │   const client = new Client({ connectionString: process.env.DATABASE_URL });
716	 6 │   await client.connect();
717	 7 │   try {
718	 8 │     await client.query('BEGIN');
719	 9 │     await client.query(
720	10 │       `INSERT INTO events (id, name, starts_at, timezone)
721	11 │        VALUES ($1, 'Summer Concert', TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman', 'Asia/Amman')
722	12 │        ON CONFLICT (id) DO NOTHING`,
723	13 │       [SEED_EVENT_ID],
724	14 │     );
725	15 │     const seats = await client.query(
726	16 │       `INSERT INTO seats (event_id, section, row_number, seat_number)
727	17 │        SELECT $1, s, r, n
728	18 │        FROM unnest(ARRAY['A','B','C','D','E']) s, generate_series(1, 10) r, generate_series(1, 10) n
729	19 │        ON CONFLICT DO NOTHING`,
730	20 │       [SEED_EVENT_ID],
731	21 │     );
732	22 │     await client.query('COMMIT');
733	23 │     console.log(`seed: event ${SEED_EVENT_ID}, ${seats.rowCount} seats inserted`);
734	24 │   } finally {
735	25 │     await client.end();
736	26 │   }
737	27 │ }
738	28 │ 
739	29 │ seed().catch((err) => {
740	30 │   console.error(err);
741	31 │   process.exit(1);
742	32 │ });
743	=== seed-event.ts
744	1 │ // Fixed id so the seed is idempotent and the page can find the event (PLAN.md A16).
745	2 │ export const SEED_EVENT_ID = '00000000-0000-4000-8000-000000000001';
746	=== config/config.module.ts
747	 1 │ import { Global, Module } from '@nestjs/common';
748	 2 │ 
749	 3 │ export function required(name: string): string {
750	 4 │   const value = process.env[name];
751	 5 │   if (!value) throw new Error(`Missing environment variable ${name}`);
752	 6 │   return value;
753	 7 │ }
754	 8 │ 
755	 9 │ export class Config {
756	10 │   readonly instanceId = required('INSTANCE_ID');
757	11 │   readonly databaseUrl = required('DATABASE_URL');
758	12 │   readonly pgPoolSize = positiveInt('PG_POOL_SIZE');
759	13 │ }
760	14 │ 
761	15 │ function positiveInt(name: string): number {
762	16 │   const value = Number(required(name));
763	17 │   if (!Number.isInteger(value) || value < 1) {
764	18 │     throw new Error(`${name} must be a positive integer, got "${process.env[name]}"`);
765	19 │   }
766	20 │   return value;
767	21 │ }
768	22 │ 
769	23 │ @Global()
770	24 │ @Module({ providers: [Config], exports: [Config] })
771	25 │ export class ConfigModule {}
772
```

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking && grep -rn \"backend/src\\|from '\\.\\./apps\\|dist/\" tests/*.ts tests/*.json Dockerfile docker-compose.yml apps/backend/tsconfig.json README.md .prettierignore 2>/dev/null; cat apps/backend/tsconfig.json; git status --short",
  "description": "Find references to backend source paths"
}
```

**Tool result:**

```
tests/release.test.ts:2:import { ReleaseService } from '../apps/backend/src/worker/release.service';
Dockerfile:20:CMD ["node", "/app/node_modules/next/dist/bin/next", "start", "-p", "3000"]
docker-compose.yml:31:    command: sh -c "npm run migrate && node dist/seed.js"
docker-compose.yml:38:    command: node dist/main.js
docker-compose.yml:54:    command: node dist/worker.main.js
.prettierignore:2:dist/
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "commonjs",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true,
    "types": ["node"]
  },
  "include": ["src"]
}
```

## Claude

Read the plan and all backend code; now moving files into feature folders.

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking/apps/backend/src && mkdir common redis health events holds && mv http/api-error.ts http/http-error.filter.ts http/user-id.guard.ts common/ && rmdir http && mv redis.module.ts redis/ && mv health.controller.ts health/ && sed -i \"s#'./config/config.module'#'../config/config.module'#\" redis/redis.module.ts && sed -i \"s#'../health.controller'#'../health/health.controller'#\" common/user-id.guard.ts && grep -n \"import\" redis/redis.module.ts common/user-id.guard.ts",
  "description": "Move unchanged files into new folders and fix imports"
}
```

**Tool result:**

```
Exit code 1
mkdir: common: File exists
mkdir: redis: File exists
mkdir: health: File exists
mkdir: events: File exists
mkdir: holds: File exists
```

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking/apps/backend/src && ls -la . common redis health events holds",
  "description": "Inspect existing folders"
}
```

**Tool result:**

```
775  common/
775  config/
775  db/
775  events/
775  health/
775  holds/
775  http/
775  redis/
775  worker/
664  app.module.ts  804B
664  events.controller.ts  2.4K
664  health.controller.ts  668B
664  holds.controller.ts  9.0K
664  main.ts  568B
664  redis.module.ts  616B
664  seed-event.ts  154B
664  seed.ts  1.0K
664  worker.main.ts  372B
... (6 filtered)
[+6 hidden: rtk recall b6a82f64860c]
```

**Tool call: Bash**

```
{
  "command": "rtk bypass ls -la common redis health events holds",
  "description": "Confirm pre-existing folders are empty"
}
```

**Tool result:**

```
common:
total 8
drwxrwxr-x  2 own own 4096 Dec 16 18:37 .
drwxrwxr-x 11 own own 4096 Dec 16 18:37 ..

events:
total 8
drwxrwxr-x  2 own own 4096 Dec 16 18:37 .
drwxrwxr-x 11 own own 4096 Dec 16 18:37 ..

health:
total 8
drwxrwxr-x  2 own own 4096 Dec 16 18:37 .
drwxrwxr-x 11 own own 4096 Dec 16 18:37 ..

holds:
total 8
drwxrwxr-x  2 own own 4096 Dec 16 18:37 .
drwxrwxr-x 11 own own 4096 Dec 16 18:37 ..

redis:
total 8
drwxrwxr-x  2 own own 4096 Dec 16 18:37 .
drwxrwxr-x 11 own own 4096 Dec 16 18:37 ..
```

## Claude

Empty folders were already there; proceeding.

**Tool call: Bash**

```
{
  "command": "mv http/api-error.ts http/http-error.filter.ts http/user-id.guard.ts common/ && rmdir http && mv redis.module.ts redis/ && mv health.controller.ts health/ && sed -i \"s#'./config/config.module'#'../config/config.module'#\" redis/redis.module.ts && sed -i \"s#'../health.controller'#'../health/health.controller'#\" common/user-id.guard.ts && grep -n \"import\" redis/redis.module.ts common/user-id.guard.ts",
  "description": "Move unchanged files into new folders and fix imports"
}
```

**Tool result:**

```
redis/redis.module.ts:1:import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
redis/redis.module.ts:2:import Redis from 'ioredis';
redis/redis.module.ts:3:import { required } from '../config/config.module';
common/user-id.guard.ts:1:import { CanActivate, ExecutionContext, Injectable, createParamDecorator } from '@nestjs/common';
common/user-id.guard.ts:2:import type { IncomingMessage } from 'node:http';
common/user-id.guard.ts:3:import { HealthController } from '../health/health.controller';
common/user-id.guard.ts:4:import { ApiError } from './api-error';
```

## Claude

Now the new files: common/uuid, health module, events, holds.

**Tool call: Bash**

```
{
  "command": "cat > common/uuid.ts <<'EOF'\nexport const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;\nEOF\ncat > health/health.module.ts <<'EOF'\nimport { Module } from '@nestjs/common';\nimport { HealthController } from './health.controller';\n\n@Module({ controllers: [HealthController] })\nexport class HealthModule {}\nEOF\ncat > events/events.errors.ts <<'EOF'\nimport { ApiError } from '../common/api-error';\n\nexport function eventNotFound() {\n  return new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found');\n}\nEOF\ncat > events/events.module.ts <<'EOF'\nimport { Module } from '@nestjs/common';\nimport { EventsController } from './events.controller';\nimport { EventsService } from './events.service';\n\n@Module({ controllers: [EventsController], providers: [EventsService] })\nexport class EventsModule {}\nEOF\ncat > events/events.controller.ts <<'EOF'\nimport { Controller, Get, Param } from '@nestjs/common';\nimport { UserId } from '../common/user-id.guard';\nimport { EventsService } from './events.service';\n\n@Controller('events')\nexport class EventsController {\n  constructor(private readonly events: EventsService) {}\n\n  @Get()\n  list() {\n    return this.events.list();\n  }\n\n  @Get(':eventId')\n  get(@Param('eventId') eventId: string) {\n    return this.events.findEvent(eventId);\n  }\n\n  @Get(':eventId/seats')\n  seats(@Param('eventId') eventId: string, @UserId() userId: string) {\n    return this.events.seats(eventId, userId);\n  }\n}\nEOF\ncat > events/events.service.ts <<'EOF'\nimport { Inject, Injectable } from '@nestjs/common';\nimport { Pool } from 'pg';\nimport { UUID } from '../common/uuid';\nimport { eventNotFound } from './events.errors';\n\nconst EVENT_COLUMNS = `\n  e.id, e.name, e.starts_at AS \"startsAt\", e.timezone,\n  ARRAY(SELECT DISTINCT section::text FROM seats WHERE event_id = e.id ORDER BY 1) AS sections`;\n\n@Injectable()\nexport class EventsService {\n  constructor(@Inject(Pool) private readonly pool: Pool) {}\n\n  async list() {\n    const { rows } = await this.pool.query(\n      `SELECT ${EVENT_COLUMNS} FROM events e ORDER BY e.starts_at, e.id`,\n    );\n    return rows;\n  }\n\n  // Status rules: PLAN.md §4.8. A hold past its expiry shows as \"held\" even to its owner.\n  // statement_timestamp(), not clock_timestamp(): one time for every row, so a hold expiring\n  // mid-scan can't show as \"mine\" on some seats and \"held\" on others.\n  async seats(eventId: string, userId: string) {\n    if (!UUID.test(eventId)) throw eventNotFound();\n    const { rows } = await this.pool.query(\n      `SELECT s.seat_id AS \"seatId\", s.section, s.row_number AS \"row\", s.seat_number AS \"number\",\n              CASE\n                WHEN s.current_booking_id IS NOT NULL THEN 'booked'\n                WHEN h.user_id = $2 AND h.status = 'active' AND h.expires_at > statement_timestamp() THEN 'mine'\n                WHEN s.current_hold_id IS NOT NULL THEN 'held'\n                ELSE 'free'\n              END AS status\n         FROM seats s\n         LEFT JOIN holds h ON h.id = s.current_hold_id\n        WHERE s.event_id = $1\n        ORDER BY s.section, s.row_number, s.seat_number`,\n      [eventId, userId],\n    );\n    // An event always has seats, so only an empty result needs the existence check.\n    if (rows.length === 0) await this.findEvent(eventId);\n    return rows;\n  }\n\n  async findEvent(eventId: string) {\n    if (!UUID.test(eventId)) throw eventNotFound();\n    const { rows } = await this.pool.query(\n      `SELECT ${EVENT_COLUMNS} FROM events e WHERE e.id = $1`,\n      [eventId],\n    );\n    if (rows.length === 0) throw eventNotFound();\n    return rows[0];\n  }\n}\nEOF\nrm events.controller.ts",
  "description": "Create common/uuid, health module, events module files"
}
```

**Tool result:**

```
(Bash completed with no output)
```

**Tool call: Bash**

```
{
  "command": "cat > holds/holds.errors.ts <<'EOF'\nimport { ApiError } from '../common/api-error';\n\nexport function invalid(message: string) {\n  return new ApiError(400, 'INVALID_REQUEST', message);\n}\n\nexport function seatUnavailable(unavailable: string[]) {\n  return new ApiError(409, 'SEAT_UNAVAILABLE', notFreeMessage(unavailable), { unavailable });\n}\n\nfunction notFreeMessage(ids: string[]) {\n  if (ids.length === 1) return `Seat ${ids[0]} is not free`;\n  return `Seats ${ids.slice(0, -1).join(', ')} and ${ids.at(-1)} are not free`;\n}\n\nexport function activeHoldExists() {\n  return new ApiError(409, 'ACTIVE_HOLD_EXISTS', 'You already have an active hold for this event');\n}\n\nexport function holdNotFound() {\n  return new ApiError(404, 'HOLD_NOT_FOUND', 'Hold not found');\n}\n\nexport function holdExpired() {\n  return new ApiError(409, 'HOLD_EXPIRED', 'The hold has expired');\n}\n\nexport function holdNotActive() {\n  return new ApiError(409, 'HOLD_NOT_ACTIVE', 'The hold is no longer active');\n}\nEOF\ncat > holds/holds.module.ts <<'EOF'\nimport { Module } from '@nestjs/common';\nimport { HoldsController } from './holds.controller';\nimport { HoldsService } from './holds.service';\n\n@Module({ controllers: [HoldsController], providers: [HoldsService] })\nexport class HoldsModule {}\nEOF\ncat > holds/holds.controller.ts <<'EOF'\nimport { Body, Controller, Delete, HttpCode, Param, Post } from '@nestjs/common';\nimport { UserId } from '../common/user-id.guard';\nimport { HoldsService } from './holds.service';\n\n@Controller()\nexport class HoldsController {\n  constructor(private readonly holds: HoldsService) {}\n\n  // Pipeline: PLAN.md §4.1. The X-User-Id guard has already run.\n  @Post('events/:eventId/holds')\n  @HttpCode(201)\n  create(\n    @Param('eventId') eventId: string,\n    @Body() body: { seatIds?: unknown },\n    @UserId() userId: string,\n  ) {\n    // Step 5: idempotency lookup (§4.6), then the rate limiter (§4.7), go here.\n    return this.holds.create(eventId, body?.seatIds, userId);\n  }\n\n  // PLAN.md §4.3. Step 5 adds the idempotency lookup before, and the claim inside, the transaction.\n  @Post('holds/:holdId/confirm')\n  @HttpCode(200)\n  confirm(@Param('holdId') holdId: string, @UserId() userId: string) {\n    return this.holds.confirm(holdId, userId);\n  }\n\n  // PLAN.md §4.4. Seats are left to the worker (A1).\n  @Delete('holds/:holdId')\n  @HttpCode(204)\n  cancel(@Param('holdId') holdId: string, @UserId() userId: string) {\n    return this.holds.cancel(holdId, userId);\n  }\n}\nEOF\ncat > holds/holds.service.ts <<'EOF'\nimport { Inject, Injectable } from '@nestjs/common';\nimport { DatabaseError, Pool, PoolClient } from 'pg';\nimport { UUID } from '../common/uuid';\nimport { withTransaction } from '../db/transaction';\nimport { eventNotFound } from '../events/events.errors';\nimport {\n  activeHoldExists,\n  holdExpired,\n  holdNotActive,\n  holdNotFound,\n  invalid,\n  seatUnavailable,\n} from './holds.errors';\n\nconst SEAT_ID = /^[A-E]-(10|[1-9])-(10|[1-9])$/;\nconst MAX_SEATS = 6;\n\n@Injectable()\nexport class HoldsService {\n  constructor(@Inject(Pool) private readonly pool: Pool) {}\n\n  // Validation order: PLAN.md §4.1 step 4.\n  async create(eventId: string, rawSeatIds: unknown, userId: string) {\n    if (!UUID.test(eventId)) throw eventNotFound();\n    const seatIds = parseSeatIds(rawSeatIds);\n    await this.checkSeatsExist(eventId, seatIds);\n    // Every 400/404 is decided above, outside the transaction: none is stored under a key.\n    return withTransaction(this.pool, (client) => {\n      // Step 5: [key] claim the idempotency row and SAVEPOINT biz here (§4.6).\n      return createHold(client, eventId, userId, seatIds);\n    });\n  }\n\n  async confirm(holdId: string, userId: string) {\n    if (!UUID.test(holdId)) throw holdNotFound();\n    return withTransaction(this.pool, (client) => confirmHold(client, holdId, userId));\n  }\n\n  // PLAN.md §4.4.\n  async cancel(holdId: string, userId: string) {\n    if (!UUID.test(holdId)) throw holdNotFound();\n    await withTransaction(this.pool, async (client) => {\n      await lockOwnHold(client, holdId, userId);\n      const { rowCount } = await client.query(\n        `UPDATE holds SET status = 'cancelled'\n          WHERE id = $1 AND status = 'active' AND expires_at > clock_timestamp()`,\n        [holdId],\n      );\n      if (rowCount === 0) throw holdNotActive(); // A19: past expiry counts as not active\n    });\n  }\n\n  private async checkSeatsExist(eventId: string, seatIds: string[]) {\n    const { rows } = await this.pool.query<{ known: string[] }>(\n      `SELECT ARRAY(SELECT seat_id FROM seats WHERE event_id = e.id AND seat_id = ANY($2)) AS known\n         FROM events e WHERE e.id = $1`,\n      [eventId, seatIds],\n    );\n    if (rows.length === 0) throw eventNotFound();\n    const unknown = seatIds.filter((id) => !rows[0].known.includes(id));\n    if (unknown.length > 0) {\n      throw invalid(`Not seats of this event: ${unknown.join(', ')}`);\n    }\n  }\n}\n\nEOF\n# append the unchanged transaction functions + parseSeatIds from git HEAD\ngit show HEAD:apps/backend/src/holds.controller.ts | sed -n '72,196p' >> holds/holds.service.ts\nsed -i 's/    throw new ApiError(409, .SEAT_UNAVAILABLE., notFreeMessage(unavailable), { unavailable });/    throw seatUnavailable(unavailable);/' holds/holds.service.ts\nrm holds.controller.ts\nsed -n 60,80p holds/holds.service.ts; tail -15 holds/holds.service.ts; grep -n \"ApiError\\|seatUnavailable\" holds/holds.service.ts",
  "description": "Create holds module, controller, service, errors"
}
```

**Tool result:**

```
    const unknown = seatIds.filter((id) => !rows[0].known.includes(id));
    if (unknown.length > 0) {
      throw invalid(`Not seats of this event: ${unknown.join(', ')}`);
    }
  }
}

// PLAN.md §4.2, lock order §3: own hold row, then the sorted seat rows, then the hold INSERT.
async function createHold(client: PoolClient, eventId: string, userId: string, seatIds: string[]) {
  // 1. Lazy expiry of the caller's own dead hold; locks that row before any seat.
  await client.query(
    `UPDATE holds SET status = 'expired'
      WHERE event_id = $1 AND user_id = $2 AND status = 'active' AND expires_at <= clock_timestamp()`,
    [eventId, userId],
  );
  // 2.
  const active = await client.query(
    `SELECT 1 FROM holds WHERE event_id = $1 AND user_id = $2 AND status = 'active'`,
    [eventId, userId],
  );
  if (active.rowCount) throw activeHoldExists();
    );
  }
  return { bookingId: booking.id, seatIds: seats.map((s) => s.seat_id) };
}

function parseSeatIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw invalid('seatIds must be a non-empty array of seat ids');
  }
  if (value.length > MAX_SEATS) throw invalid(`At most ${MAX_SEATS} seats per hold`);
  const bad = value.filter((id) => typeof id !== 'string' || !SEAT_ID.test(id));
  if (bad.length > 0) throw invalid(`Invalid seat ids: ${bad.map(String).join(', ')}`);
  if (new Set(value).size !== value.length) throw invalid('seatIds contains duplicates');
  return value;
}
12:  seatUnavailable,
91:    throw seatUnavailable(unavailable);
```

## Claude

Now app.module and PLAN.md §1.

**Tool call: Write**

```
{
  "file_path": "/home/own/shlenpower-seat-booking/apps/backend/src/app.module.ts",
  "content": "import { Module } from '@nestjs/common';\nimport { APP_FILTER, APP_GUARD } from '@nestjs/core';\nimport { HttpErrorFilter } from './common/http-error.filter';\nimport { UserIdGuard } from './common/user-id.guard';\nimport { ConfigModule } from './config/config.module';\nimport { DbModule } from './db/db.module';\nimport { EventsModule } from './events/events.module';\nimport { HealthModule } from './health/health.module';\nimport { HoldsModule } from './holds/holds.module';\nimport { RedisModule } from './redis/redis.module';\n\n@Module({\n  imports: [ConfigModule, DbModule, RedisModule, HealthModule, EventsModule, HoldsModule],\n  providers: [\n    { provide: APP_GUARD, useClass: UserIdGuard },\n    { provide: APP_FILTER, useClass: HttpErrorFilter },\n  ],\n})\nexport class AppModule {}\n"
}
```

**Tool result:**

```
The file /home/own/shlenpower-seat-booking/apps/backend/src/app.module.ts has been updated successfully. (file state is current in your context — no need to Read it back)
```

**Tool call: Edit**

```
{
  "replace_all": false,
  "file_path": "/home/own/shlenpower-seat-booking/PLAN.md",
  "old_string": "  src/app.module.ts       AppModule = DbModule + ConfigModule + RedisModule + HTTP feature modules\n                          (controllers, X-User-Id guard, rate limiter, idempotency)\n",
  "new_string": "  src/app.module.ts       AppModule = ConfigModule + DbModule + RedisModule + the feature modules below;\n                          registers the global X-User-Id guard and the error filter\n  src/common/             ApiError, HttpErrorFilter, UserIdGuard + @UserId(), the UUID regex\n  src/redis/              RedisModule: ioredis client (API only)\n  src/health/             HealthModule: GET /health (the guard exempts HealthController)\n  src/events/             EventsModule: GET /events, /events/:id, /events/:id/seats; eventNotFound\n  src/holds/              HoldsModule: create hold, confirm, cancel (§4.2-4.4) and seat-id validation\n  src/idempotency/        (step 5) lookup, claim and stored responses (§4.6)\n  src/rate-limit/         (step 5) Redis limiter for POST /holds (§4.7)\n  src/waitlist/           (step 6) join and cancel (§4.8)\n                          Every feature folder has the same shape: a thin controller (params, user id, status\n                          codes), a service that owns the transactions and the SQL, and an errors file. There is\n                          no repository layer: each transaction is one function in its service, so the lock\n                          order (§3) reads top to bottom in one place.\n"
}
```

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking && npm run -s typecheck && npm run -s format:check; echo EXIT $?",
  "description": "Run typecheck and format check"
}
```

**Tool result:**

```
The file /home/own/shlenpower-seat-booking/PLAN.md has been updated successfully.
```

**Tool result:**

```
Checking formatting...
All matched files use Prettier code style!
EXIT 0
```

## Claude

Typecheck and format pass. Rebuilding the stack and running all five test files.

**Tool call: Bash**

```
{
  "command": "docker compose up -d --build 2>&1 | tail -15 && docker compose ps --format '{{.Service}} {{.Status}}'",
  "description": "Rebuild and start the compose stack",
  "timeout": 600000
}
```

**Tool result:**

```
 Container shlenpower-seat-booking-api1-1 Starting 
 Container shlenpower-seat-booking-migrate-1 Exited 
 Container shlenpower-seat-booking-worker1-1 Starting 
 Container shlenpower-seat-booking-migrate-1 Exited 
 Container shlenpower-seat-booking-api2-1 Starting 
 Container shlenpower-seat-booking-migrate-1 Exited 
 Container shlenpower-seat-booking-worker2-1 Starting 
 Container shlenpower-seat-booking-api1-1 Started 
 Container shlenpower-seat-booking-worker1-1 Started 
 Container shlenpower-seat-booking-api2-1 Started 
 Container shlenpower-seat-booking-api1-1 Waiting 
 Container shlenpower-seat-booking-api2-1 Waiting 
 Container shlenpower-seat-booking-worker2-1 Started 
 Container shlenpower-seat-booking-api1-1 Healthy 
 Container shlenpower-seat-booking-api2-1 Healthy 
api1 Up 5 seconds (healthy)
api2 Up 4 seconds (healthy)
nginx Up 4 minutes
postgres Up 4 minutes (healthy)
redis Up 4 minutes (healthy)
web Up 4 minutes
worker1 Up 5 seconds
worker2 Up 4 seconds
```

## Claude

Healthy APIs already show /health passes the guard without a user id. Running the tests:

**Tool call: Bash**

```
{
  "command": "npm test 2>&1 | tail -40",
  "description": "Run all five test files in the tools container",
  "timeout": 600000
}
```

**Tool result:**

```
[90mstdout[2m | release.test.ts[2m > [22m[2mT2: confirm vs expiry, 50 runs, each ends in exactly one consistent result
[22m[39mT2 future run 37: offset 38 ms, confirm finished first; confirm 200 at -28 ms, release no-op at -5 ms; confirmed, winner's last DB write at -31 ms

[90mstdout[2m | release.test.ts[2m > [22m[2mT2: confirm vs expiry, 50 runs, each ends in exactly one consistent result
[22m[39mT2 future run 39: offset 46 ms, confirm finished first; confirm 200 at -33 ms, release no-op at -6 ms; confirmed, winner's last DB write at -37 ms

[90mstdout[2m | release.test.ts[2m > [22m[2mT2: confirm vs expiry, 50 runs, each ends in exactly one consistent result
[22m[39mT2 future run 41: offset  7 ms, release finished first; confirm 409 at 2 ms, release no-op at 0 ms; expired, winner's last DB write at 216 ms (by a compose worker)

[90mstdout[2m | release.test.ts[2m > [22m[2mT2: confirm vs expiry, 50 runs, each ends in exactly one consistent result
[22m[39mT2 future run 43: offset 31 ms, confirm finished first; confirm 200 at -18 ms, release no-op at -5 ms; confirmed, winner's last DB write at -22 ms

[90mstdout[2m | release.test.ts[2m > [22m[2mT2: confirm vs expiry, 50 runs, each ends in exactly one consistent result
[22m[39mT2 future run 45: offset 29 ms, confirm finished first; confirm 200 at -18 ms, release no-op at -5 ms; confirmed, winner's last DB write at -21 ms

[90mstdout[2m | release.test.ts[2m > [22m[2mT2: confirm vs expiry, 50 runs, each ends in exactly one consistent result
[22m[39mT2 future run 47: offset 30 ms, confirm finished first; confirm 200 at -12 ms, release no-op at -1 ms; confirmed, winner's last DB write at -15 ms

[90mstdout[2m | release.test.ts[2m > [22m[2mT2: confirm vs expiry, 50 runs, each ends in exactly one consistent result
[22m[39mT2 future run 49: offset 24 ms, confirm finished first; confirm 200 at -14 ms, release no-op at -5 ms; confirmed, winner's last DB write at -16 ms
T2 past half (offset -50..-1 ms):  confirmed 0, expired 25, released by the test's releaseHold 25 (the rest by compose workers)
T2 future half (offset 0..49 ms): confirmed 18, expired 7, released by the test's releaseHold 4 (the rest by compose workers)
T2 future half: the test's release committed before the confirm's response in 2 of 25 runs

[90mstdout[2m | release.test.ts[2m > [22m[2mT2: confirm vs expiry, 50 runs, each ends in exactly one consistent result
[22m[39mT2 final state: [{"status":"confirmed","released":false,"bookings":18,"seats_on_hold":0,"seats_on_booking":36,"holds":18},{"status":"expired","released":true,"bookings":0,"seats_on_hold":0,"seats_on_booking":0,"holds":32}]

[90mstdout[2m | release.test.ts[2m > [22m[2m100 holds cancelled at once: every one released, seats free, within a few seconds
[22m[39mrace: 100 cancelled holds released in 517 ms; hold ids start with a34f0c7e-9bde-40af-a67b-43904639e967, d2109f27-38ab-47fc-b51c-a341179ab31c, 579a5c8c-8d45-4754-9f78-9ac17eb2329a

 [32m✓[39m release.test.ts [2m([22m[2m2 tests[22m[2m)[22m[33m 4705[2mms[22m[39m
   [33m[2m✓[22m[39m T2: confirm vs expiry, 50 runs, each ends in exactly one consistent result[33m 3283[2mms[22m[39m
   [33m[2m✓[22m[39m 100 holds cancelled at once: every one released, seats free, within a few seconds[33m 1164[2mms[22m[39m

[2m Test Files [22m [1m[32m5 passed[39m[22m[90m (5)[39m
[2m      Tests [22m [1m[32m51 passed[39m[22m[90m (51)[39m
[2m   Start at [22m 15:40:05
[2m   Duration [22m 6.77s[2m (tests 82%, import 11%, transform 6%, worker 1%)[22m
```

**Tool call: Bash**

```
{
  "command": "npm test 2>&1 | grep -E \"✓|✗|×|FAIL\" | grep -E \"\\.test\\.ts\" ; git status; find apps/backend/src -type f | sort",
  "description": "Show per-file results, git status, new tree",
  "timeout": 600000
}
```

**Tool result:**

```
 [32m✓[39m smoke.test.ts [2m([22m[2m1 test[22m[2m)[22m[33m 405[2mms[22m[39m
 [32m✓[39m reads.test.ts [2m([22m[2m12 tests[22m[2m)[22m[33m 2642[2mms[22m[39m
 [32m✓[39m holds.test.ts [2m([22m[2m22 tests[22m[2m)[22m[33m 3180[2mms[22m[39m
 [32m✓[39m confirm-cancel.test.ts [2m([22m[2m14 tests[22m[2m)[22m[33m 3335[2mms[22m[39m
 [32m✓[39m release.test.ts [2m([22m[2m2 tests[22m[2m)[22m[33m 4923[2mms[22m[39m
* main...origin/main
 M PLAN.md
 M apps/backend/src/app.module.ts
 D apps/backend/src/events.controller.ts
 D apps/backend/src/health.controller.ts
 D apps/backend/src/holds.controller.ts
 D apps/backend/src/http/api-error.ts
 D apps/backend/src/http/http-error.filter.ts
 D apps/backend/src/http/user-id.guard.ts
 D apps/backend/src/redis.module.ts
?? apps/backend/src/common/
?? apps/backend/src/events/
?? apps/backend/src/health/
?? apps/backend/src/holds/
?? apps/backend/src/redis/
apps/backend/src/app.module.ts
apps/backend/src/common/api-error.ts
apps/backend/src/common/http-error.filter.ts
apps/backend/src/common/user-id.guard.ts
apps/backend/src/common/uuid.ts
apps/backend/src/config/config.module.ts
apps/backend/src/db/db.module.ts
apps/backend/src/db/transaction.ts
apps/backend/src/events/events.controller.ts
apps/backend/src/events/events.errors.ts
apps/backend/src/events/events.module.ts
apps/backend/src/events/events.service.ts
apps/backend/src/health/health.controller.ts
apps/backend/src/health/health.module.ts
apps/backend/src/holds/holds.controller.ts
apps/backend/src/holds/holds.errors.ts
apps/backend/src/holds/holds.module.ts
apps/backend/src/holds/holds.service.ts
apps/backend/src/main.ts
apps/backend/src/redis/redis.module.ts
apps/backend/src/seed-event.ts
apps/backend/src/seed.ts
apps/backend/src/worker.main.ts
apps/backend/src/worker/release.service.ts
apps/backend/src/worker/sweeper.service.ts
apps/backend/src/worker/worker.module.ts
```

## Claude

The refactor is done and nothing changed behaviour: all five test files pass against the rebuilt stack, and typecheck and format:check are clean. I stopped there and committed nothing.

**Tests** (`docker compose up -d --build`, then `npm test`):
```
✓ smoke.test.ts           (1 test)
✓ reads.test.ts           (12 tests)
✓ holds.test.ts           (22 tests)
✓ confirm-cancel.test.ts  (14 tests)
✓ release.test.ts         (2 tests)
Test Files  5 passed (5)
Tests       51 passed (51)
```
api1 and api2 came up `healthy`. Docker's healthcheck calls `/health` without an X-User-Id, so the guard still lets HealthController through after the move.

**Typecheck / format:** `npm run typecheck` printed no errors, and format:check printed "All matched files use Prettier code style!" (exit 0).

**`git status`:**
```
 M PLAN.md
 M apps/backend/src/app.module.ts
 D apps/backend/src/events.controller.ts
 D apps/backend/src/health.controller.ts
 D apps/backend/src/holds.controller.ts
 D apps/backend/src/http/api-error.ts
 D apps/backend/src/http/http-error.filter.ts
 D apps/backend/src/http/user-id.guard.ts
 D apps/backend/src/redis.module.ts
?? apps/backend/src/common/
?? apps/backend/src/events/
?? apps/backend/src/health/
?? apps/backend/src/holds/
?? apps/backend/src/redis/
```
I moved the files with plain `mv`, not `git mv`, so I didn't touch the git index. Git will show them as renames once you stage them. The empty `common/ events/ health/ holds/ redis/` folders were already there before I started.

**Choices I made:**
- **Seat-id validation:** `parseSeatIds` went into `holds/holds.service.ts`, not a separate `seat-ids.ts`.
- **ID checks:** the checks that eventId and holdId are UUIDs moved into the services with the rest of the validation, in the same order. Controllers now only pass params, the user id and status codes. The "Step 5: idempotency lookup, then rate limiter, go here" comment stays in the controller, before the service call.
- **Transactions:** `createHold`, `confirmHold`, `lockOwnHold` and the cancel transaction moved over unchanged. Each is still one function, so the §3 lock order reads top to bottom.
- **Error factory:** I added `seatUnavailable(unavailable)` in `holds/holds.errors.ts`. It builds the same 409 `SEAT_UNAVAILABLE` error with the same message and the same `unavailable` list as the old inline code.
- **Unchanged paths:** the worker didn't move, so the tests' `ReleaseService` import still works. The entry points still compile to `dist/main.js` and `dist/worker.main.js`, so compose needed no change.
- **PLAN.md §1:** it now lists the new folders and notes that step 5 adds `idempotency/` and `rate-limit/`, and step 6 adds `waitlist/`. I didn't create those folders. I also added a short note there on how each feature folder is laid out, and why there is no repository layer.

I didn't spot any bugs during the move.
