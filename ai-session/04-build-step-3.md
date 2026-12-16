## User

This repo is a take-home. TASK.md is the brief, PLAN.md is the agreed design, CLAUDE.md and .claude/rules/ have the working rules. Read TASK.md and PLAN.md fully before anything else, then look at the code from steps 1 and 2 (see git log).

Steps 1 and 2 are done, reviewed and committed. Assumptions so far are in PLAN.md §8 (A1-A38); add new ones there as you go, never in your memory.

First, a small tooling fix: nothing type-checks tests/ today (Vitest strips types without checking, and there is no tests/tsconfig.json). Add a strict tests/tsconfig.json and a root "typecheck" script that runs tsc --noEmit with an explicit -p for every workspace that has TypeScript (backend, web, tests). From now on, run typecheck and format:check before every report.

Then build step 3 from PLAN.md: create hold, POST /events/:eventId/holds, exactly as §4.2 describes (lock order from §3, clock_timestamp() for both timestamps, all-or-nothing, the lazy expiry of the caller's own dead hold). Rate limiting and idempotency come in step 5: leave clear places for them in the pipeline but don't build them now.

- 201 { holdId, seatIds (request order), status: "active", expiresAt }.
- 400 INVALID_REQUEST: no seats, more than 6, duplicates, an id that isn't a seat of this event. 404 EVENT_NOT_FOUND for an unknown event.
- 409 SEAT_UNAVAILABLE with "unavailable": every requested seat that isn't free, not just the first. 409 ACTIVE_HOLD_EXISTS, including when the partial unique index catches a race.

Tests:

- T1 exactly as TASK.md §7 says: 200 different users, one seat, at the same moment, through nginx. Exactly one 201 and 199 × 409 SEAT_UNAVAILABLE listing that seat; both X-Instance values seen. Then assert in the database: one hold for that seat, the seat points at it, one hold_seats row.
- Also: all-or-nothing (one of three requested seats taken: 409 listing only that seat, nothing held, the two free seats still free in the database), each 400 case, ACTIVE_HOLD_EXISTS for a second hold, a user whose own hold is past expiry can hold again, and the response shape.

Done means: docker compose up -d --build, run only the new test files, and show me T1's result (count of 201/409 and the instances seen), the other tests passing, typecheck and format:check. Stop there.

**Tool call: Bash**

```
{
  "command": "cat TASK.md && echo ======== && cat PLAN.md",
  "description": "Read the brief and the agreed design"
}
```

**Tool result:**

```
<persisted-output>
Output too large (53.9KB). Full output saved to: /home/own/.claude/projects/-home-own-shlenpower-seat-booking/7593d3ba-dffa-4a2e-b90b-a69878cee392/tool-results/bkklyvbnc.txt

Preview (first 2KB):
# Practical task: Event Seat Booking Service

Shlenpower Group, Full-Stack Engineer application. Read the whole file before you start.

## 1. The task in short

Expected time: 6 to 8 hours. Use AI coding tools (Claude Code, Codex, Cursor or others). We expect you to.

Everything runs on your own computer with Docker. No paid services, accounts, API keys or third-party APIs are needed.

**The situation**
... (26 more lines)
```

**Tool call: Read**

```
{
  "file_path": "/home/own/shlenpower-seat-booking/TASK.md"
}
```

**Tool result:**

```
1	# Practical task: Event Seat Booking Service
2	
3	Shlenpower Group, Full-Stack Engineer application. Read the whole file before you start.
4	
5	## 1. The task in short
6	
7	Expected time: 6 to 8 hours. Use AI coding tools (Claude Code, Codex, Cursor or others). We expect you to.
8	
9	Everything runs on your own computer with Docker. No paid services, accounts, API keys or third-party APIs are needed.
10	
11	**The situation**
12	
13	A venue sells seats for one popular event. When sales open, many people try to get the same seats at the same moment.
14	
15	- A person first HOLDS seats. A hold reserves the seats for 10 minutes while the person decides.
... (177 more lines)
```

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
... (565 more lines)
````

**Tool call: Bash**

```
{
  "command": "git log --stat --oneline | head -80 && cat package.json && ls -a tests apps/backend apps/web && cat .claude/rules/*.md && cat .claude/settings.json",
  "description": "Show commit history, root config and rules"
}
```

**Tool result:**

```
f22c6c4 docs: step 2 build session transcript
 ai-session/03-build-step-2-full.md | 2415 ++++++++++++++++++++++++++++++++++++
 ai-session/03-build-step-2.md      |  866 +++++++++++++
 2 files changed, 3281 insertions(+)
f4c4105 feat: X-User-Id guard, error format, event and seat read endpoints
 PLAN.md                                    |  28 +++-
 README.md                                  |   2 +
 apps/backend/src/app.module.ts             |  10 +-
 apps/backend/src/events.controller.ts      |  67 +++++++++
 apps/backend/src/http/api-error.ts         |  12 ++
 apps/backend/src/http/http-error.filter.ts |  35 +++++
 apps/backend/src/http/user-id.guard.ts     |  44 ++++++
 package-lock.json                          |   1 +
 tests/helpers.ts                           |  31 ++++
 tests/package.json                         |   1 +
... (151 more lines)
```

**Tool call: Bash**

```
{
  "command": "for f in apps/backend/package.json apps/backend/tsconfig.json apps/web/package.json apps/web/tsconfig.json tests/package.json tests/vitest.config.ts tests/global-setup.ts tests/helpers.ts tests/smoke.test.ts apps/backend/src/app.module.ts apps/backend/src/events.controller.ts apps/backend/src/http/*.ts apps/backend/src/db/db.module.ts apps/backend/src/main.ts Dockerfile docker-compose.yml .prettierignore; do echo \"=== $f\"; cat $f; done",
  "description": "Read existing backend, test and build files"
}
```

**Tool result:**

```
=== apps/backend/package.json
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
... (503 more lines)
```

**Tool call: Bash**

```
{
  "command": "cat tests/reads.test.ts | head -60 && ls node_modules/.bin | grep -E 'tsc|vitest|prettier' && ls node_modules/@types && node_modules/.bin/tsc -v && cat apps/web/next-env.d.ts && cat nginx/nginx.conf",
  "description": "Inspect read tests, tool binaries and types"
}
```

**Tool result:**

```
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import pg from 'pg';
import { RUN, api, createEvent, db } from './helpers';

const owner = `owner-${RUN}`;
const other = `other-${RUN}`;
const late = `late-${RUN}`;
const quitter = `quitter-${RUN}`;
// The page sends UTF-8 bytes as a latin1 string; the guard decodes them back.
const arabic = 'م'.repeat(42) + RUN; // 50 code points, 92 bytes
const asHeader = (name: string) => Buffer.from(name, 'utf8').toString('latin1');
const latin1 = `Jos\u00e9-${RUN}`; // é sent as the single byte 0xE9: not UTF-8, kept as is
let eventId: string;

// Holds the row locks on the dead holds for the whole file: the sweeper claims with SKIP LOCKED,
... (84 more lines)
```

## Claude

Read the brief, plan and existing code. Now doing the tooling fix: tests/tsconfig.json plus a root typecheck script.

**Tool call: Bash**

```
{
  "command": "cat > tests/tsconfig.json <<'EOF'\n{\n  \"compilerOptions\": {\n    \"target\": \"ES2022\",\n    \"module\": \"esnext\",\n    \"moduleResolution\": \"bundler\",\n    \"strict\": true,\n    \"noEmit\": true,\n    \"skipLibCheck\": true,\n    \"isolatedModules\": true,\n    \"types\": [\"node\"]\n  },\n  \"include\": [\"**/*.ts\"],\n  \"exclude\": [\"node_modules\"]\n}\nEOF\nnpm pkg set scripts.typecheck=\"tsc --noEmit -p apps/backend && tsc --noEmit -p apps/web && tsc --noEmit -p tests\"\nnpm install -D -w tests @types/node@^22.20.8 2>&1 | tail -3\ncat tests/package.json; git diff --stat; npm run typecheck",
  "description": "Add tests tsconfig, typecheck script, run it"
}
```

**Tool result:**

```
  run `npm fund` for details

found 0 vulnerabilities
{
  "name": "tests",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest run"
  },
  "devDependencies": {
    "@types/node": "^22.20.8",
    "pg": "^8.23.1",
    "vitest": "^5.1.2"
  }
... (8 more lines)
```

**Tool call: Bash**

```
{
  "command": "git diff package-lock.json | head -40; ls tests/node_modules 2>/dev/null",
  "description": "Check what the lockfile change contains"
}
```

**Tool result:**

```
package-lock.json | 18 ++++++++++++++++++
 1 file changed, 18 insertions(+)

Changes:

package-lock.json
@@ -4467,9 +4467,27 @@
     },
     "tests": {
       "devDependencies": {
+        "@types/node": "^22.20.8",
         "pg": "^8.23.1",
         "vitest": "^5.1.2"
       }
+    },
... (22 more lines)
```

**Tool call: Bash**

```
{
  "command": "node -p \"require('./node_modules/@types/node/package.json').version\" && npm ls @types/node 2>&1 | head",
  "description": "Check which @types/node versions are installed"
}
```

**Tool result:**

```
26.6.12
shlenpower-seat-booking@ /home/own/shlenpower-seat-booking
├─┬ backend@ -> ./apps/backend
│ ├── @types/node@22.20.8
│ └─┬ @types/pg@8.23.1
│   └── @types/node@26.6.12
├─┬ tests@ -> ./tests
│ ├── @types/node@22.20.8
│ └─┬ vitest@5.1.2
│   ├── @types/node@26.6.12 deduped
│   └─┬ vite@8.4.4
```

## Claude

Typecheck passes for all three workspaces (tests now pins `@types/node` 22 like backend, matching the node:22 runtime). Now the create-hold endpoint.

**Tool call: Bash**

```
{
  "command": "cat apps/backend/src/config/config.module.ts apps/backend/src/worker/sweeper.service.ts && grep -n \"unavailable\\|SEAT_UNAVAILABLE\" -r README.md PLAN.md apps tests --include=*.ts --include=*.md | grep -v node_modules",
  "description": "Read config and sweeper, search for unavailable field spec"
}
```

**Tool result:**

```
import { Global, Module } from '@nestjs/common';

export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export class Config {
  readonly instanceId = required('INSTANCE_ID');
  readonly databaseUrl = required('DATABASE_URL');
  readonly pgPoolSize = positiveInt('PG_POOL_SIZE');
}

function positiveInt(name: string): number {
... (38 more lines)
```

## Claude

Now the code: `ApiError` gets optional extra error fields (for `unavailable`), a small transaction helper, and the holds controller.

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking/apps/backend/src && cat > http/api-error.ts <<'EOF'\nimport { HttpException } from '@nestjs/common';\n\n// A domain error with one of the API's error codes; HttpErrorFilter renders it.\n// `details` are extra fields inside the error object, e.g. SEAT_UNAVAILABLE's `unavailable`.\nexport class ApiError extends HttpException {\n  constructor(\n    status: number,\n    readonly code: string,\n    message: string,\n    readonly details?: Record<string, unknown>,\n  ) {\n    super(message, status);\n  }\n}\nEOF\npython3 - <<'EOF'\np='http/http-error.filter.ts'\ns=open(p).read()\ns=s.replace(\"\"\"    const { status, code, message } = this.describe(exception);\n    const res = host.switchToHttp().getResponse();\n    this.adapterHost.httpAdapter.reply(res, { error: { code, message } }, status);\"\"\",\"\"\"    const { status, code, message, details } = this.describe(exception);\n    const res = host.switchToHttp().getResponse();\n    this.adapterHost.httpAdapter.reply(res, { error: { code, message, ...details } }, status);\"\"\")\ns=s.replace(\"\"\"      return { status: exception.getStatus(), code: exception.code, message: exception.message };\"\"\",\"\"\"      const { code, message, details } = exception;\n      return { status: exception.getStatus(), code, message, details };\"\"\")\nopen(p,'w').write(s)\nEOF\ncat > db/transaction.ts <<'EOF'\nimport { Pool, PoolClient } from 'pg';\n\n// Runs fn in one READ COMMITTED transaction: COMMIT on success, ROLLBACK on any throw.\nexport async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>) {\n  const client = await pool.connect();\n  try {\n    await client.query('BEGIN');\n    const result = await fn(client);\n    await client.query('COMMIT');\n    client.release();\n    return result;\n  } catch (err) {\n    // A client whose ROLLBACK fails is broken: destroy it instead of returning it to the pool.\n    await client.query('ROLLBACK').then(\n      () => client.release(),\n      (rollbackErr: Error) => client.release(rollbackErr),\n    );\n    throw err;\n  }\n}\nEOF\ngit diff http/",
  "description": "Add error details, transaction helper"
}
```

**Tool result:**

```
diff --git a/apps/backend/src/http/api-error.ts b/apps/backend/src/http/api-error.ts
index 18a60ce..ce1c04e 100644
--- a/apps/backend/src/http/api-error.ts
+++ b/apps/backend/src/http/api-error.ts
@@ -1,11 +1,13 @@
 import { HttpException } from '@nestjs/common';
 
 // A domain error with one of the API's error codes; HttpErrorFilter renders it.
+// `details` are extra fields inside the error object, e.g. SEAT_UNAVAILABLE's `unavailable`.
 export class ApiError extends HttpException {
   constructor(
     status: number,
     readonly code: string,
     message: string,
+    readonly details?: Record<string, unknown>,
... (26 more lines)
```

**Tool call: Bash**

```
{
  "command": "sed -i 's/^const UUID = /export const UUID = /; s/^function eventNotFound()/export function eventNotFound()/' events.controller.ts && cat > holds.controller.ts <<'EOF'\nimport { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';\nimport { DatabaseError, Pool } from 'pg';\nimport { withTransaction } from './db/transaction';\nimport { UUID, eventNotFound } from './events.controller';\nimport { ApiError } from './http/api-error';\nimport { UserId } from './http/user-id.guard';\n\nconst SEAT_ID = /^[A-E]-(10|[1-9])-(10|[1-9])$/;\nconst MAX_SEATS = 6;\n\n@Controller()\nexport class HoldsController {\n  constructor(@Inject(Pool) private readonly pool: Pool) {}\n\n  // Pipeline: PLAN.md §4.1. The X-User-Id guard has already run.\n  @Post('events/:eventId/holds')\n  @HttpCode(201)\n  async create(\n    @Param('eventId') eventId: string,\n    @Body() body: { seatIds?: unknown },\n    @UserId() userId: string,\n  ) {\n    // Step 5: idempotency lookup (§4.6), then the rate limiter (§4.7), go here.\n    if (!UUID.test(eventId)) throw eventNotFound();\n    const seatIds = parseSeatIds(body?.seatIds);\n    await this.checkSeatsExist(eventId, seatIds);\n    // Every 400/404 is decided above, outside the transaction: none is stored under a key.\n    return withTransaction(this.pool, (client) => {\n      // Step 5: [key] claim the idempotency row and SAVEPOINT biz here (§4.6).\n      return createHold(client, eventId, userId, seatIds);\n    });\n  }\n\n  private async checkSeatsExist(eventId: string, seatIds: string[]) {\n    const { rows } = await this.pool.query<{ known: string[] }>(\n      `SELECT ARRAY(SELECT seat_id FROM seats WHERE event_id = e.id AND seat_id = ANY($2)) AS known\n         FROM events e WHERE e.id = $1`,\n      [eventId, seatIds],\n    );\n    if (rows.length === 0) throw eventNotFound();\n    const unknown = seatIds.filter((id) => !rows[0].known.includes(id));\n    if (unknown.length > 0) {\n      throw invalid(`Not seats of this event: ${unknown.join(', ')}`);\n    }\n  }\n}\n\n// PLAN.md §4.2, lock order §3: own hold row, then the sorted seat rows, then the hold INSERT.\nasync function createHold(\n  client: { query: Pool['query'] },\n  eventId: string,\n  userId: string,\n  seatIds: string[],\n) {\n  // 1. Lazy expiry of the caller's own dead hold; locks that row before any seat.\n  await client.query(\n    `UPDATE holds SET status = 'expired'\n      WHERE event_id = $1 AND user_id = $2 AND status = 'active' AND expires_at <= clock_timestamp()`,\n    [eventId, userId],\n  );\n  // 2.\n  const active = await client.query(\n    `SELECT 1 FROM holds WHERE event_id = $1 AND user_id = $2 AND status = 'active'`,\n    [eventId, userId],\n  );\n  if (active.rowCount) throw activeHoldExists();\n  // 3. A seat bound to any hold, even a dead unreleased one, is not free (A3).\n  const { rows } = await client.query<{ seat_id: string; taken: boolean }>(\n    `SELECT seat_id, (current_hold_id IS NOT NULL OR current_booking_id IS NOT NULL) AS taken\n       FROM seats WHERE event_id = $1 AND seat_id = ANY($2)\n      ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`,\n    [eventId, seatIds],\n  );\n  const taken = new Set(rows.filter((r) => r.taken).map((r) => r.seat_id));\n  if (taken.size > 0) {\n    const unavailable = seatIds.filter((id) => taken.has(id));\n    throw new ApiError(409, 'SEAT_UNAVAILABLE', notFreeMessage(unavailable), { unavailable });\n  }\n  // 4. Both timestamps from one clock_timestamp() (R4, and the CHECK on holds).\n  let hold: { id: string; expires_at: Date };\n  try {\n    ({\n      rows: [hold],\n    } = await client.query(\n      `INSERT INTO holds (event_id, user_id, created_at, expires_at)\n       SELECT $1, $2, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c\n       RETURNING id, expires_at`,\n      [eventId, userId],\n    ));\n  } catch (err) {\n    // Another request of this user got past step 2 at the same time and inserted first.\n    if (err instanceof DatabaseError && err.constraint === 'holds_one_active_per_user') {\n      throw activeHoldExists();\n    }\n    throw err;\n  }\n  // 5.\n  await client.query(\n    `INSERT INTO hold_seats (hold_id, event_id, seat_id) SELECT $1, $2, unnest($3::text[])`,\n    [hold.id, eventId, seatIds],\n  );\n  // 6.\n  const updated = await client.query(\n    `UPDATE seats SET current_hold_id = $3, updated_at = clock_timestamp()\n      WHERE event_id = $1 AND seat_id = ANY($2)`,\n    [eventId, seatIds, hold.id],\n  );\n  if (updated.rowCount !== seatIds.length) {\n    throw new Error(`hold ${hold.id}: updated ${updated.rowCount} seats, expected ${seatIds.length}`);\n  }\n  return { holdId: hold.id, seatIds, status: 'active', expiresAt: hold.expires_at };\n}\n\nfunction parseSeatIds(value: unknown): string[] {\n  if (!Array.isArray(value) || value.length === 0) {\n    throw invalid('seatIds must be a non-empty array of seat ids');\n  }\n  if (value.length > MAX_SEATS) throw invalid(`At most ${MAX_SEATS} seats per hold`);\n  const bad = value.filter((id) => typeof id !== 'string' || !SEAT_ID.test(id));\n  if (bad.length > 0) throw invalid(`Invalid seat ids: ${bad.map(String).join(', ')}`);\n  if (new Set(value).size !== value.length) throw invalid('seatIds contains duplicates');\n  return value;\n}\n\nfunction notFreeMessage(ids: string[]) {\n  if (ids.length === 1) return `Seat ${ids[0]} is not free`;\n  return `Seats ${ids.slice(0, -1).join(', ')} and ${ids.at(-1)} are not free`;\n}\n\nfunction invalid(message: string) {\n  return new ApiError(400, 'INVALID_REQUEST', message);\n}\n\nfunction activeHoldExists() {\n  return new ApiError(409, 'ACTIVE_HOLD_EXISTS', 'You already have an active hold for this event');\n}\nEOF\nsed -i \"s/import { HealthController } from '.\\/health.controller';/import { HealthController } from '.\\/health.controller';\\nimport { HoldsController } from '.\\/holds.controller';/; s/controllers: \\[HealthController, EventsController\\]/controllers: [HealthController, EventsController, HoldsController]/\" app.module.ts && cat app.module.ts | head -16 && cd /home/own/shlenpower-seat-booking && npm run typecheck 2>&1 | tail -20",
  "description": "Write holds controller, register it, typecheck"
}
```

**Tool result:**

```
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ConfigModule } from './config/config.module';
import { DbModule } from './db/db.module';
import { EventsController } from './events.controller';
import { HealthController } from './health.controller';
import { HoldsController } from './holds.controller';
import { HttpErrorFilter } from './http/http-error.filter';
import { UserIdGuard } from './http/user-id.guard';
import { RedisModule } from './redis.module';

@Module({
  imports: [ConfigModule, DbModule, RedisModule],
  controllers: [HealthController, EventsController, HoldsController],
  providers: [
... (4 more lines)
```

## Claude

Typecheck is clean. Tidying two awkward spots (client type, the destructured INSERT) before writing tests.

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking/apps/backend/src && python3 - <<'EOF'\np='holds.controller.ts'\ns=open(p).read()\ns=s.replace(\"import { DatabaseError, Pool } from 'pg';\",\"import { DatabaseError, Pool, PoolClient } from 'pg';\")\ns=s.replace(\"\"\"async function createHold(\n  client: { query: Pool['query'] },\n  eventId\"\"\",\"\"\"async function createHold(\n  client: PoolClient,\n  eventId\"\"\")\ns=s.replace(\"\"\"  let hold: { id: string; expires_at: Date };\n  try {\n    ({\n      rows: [hold],\n    } = await client.query(\n      `INSERT INTO holds (event_id, user_id, created_at, expires_at)\n       SELECT $1, $2, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c\n       RETURNING id, expires_at`,\n      [eventId, userId],\n    ));\n  } catch (err) {\n    // Another request of this user got past step 2 at the same time and inserted first.\n    if (err instanceof DatabaseError && err.constraint === 'holds_one_active_per_user') {\n      throw activeHoldExists();\n    }\n    throw err;\n  }\n\"\"\",\"\"\"  const hold = await client\n    .query<{ id: string; expires_at: Date }>(\n      `INSERT INTO holds (event_id, user_id, created_at, expires_at)\n       SELECT $1, $2, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c\n       RETURNING id, expires_at`,\n      [eventId, userId],\n    )\n    .then(\n      (res) => res.rows[0],\n      (err) => {\n        // Another request of this user got past step 2 at the same time and inserted first.\n        if (err instanceof DatabaseError && err.constraint === 'holds_one_active_per_user') {\n          throw activeHoldExists();\n        }\n        throw err;\n      },\n    );\n\"\"\")\nopen(p,'w').write(s)\nEOF\ncd /home/own/shlenpower-seat-booking && npx prettier --write apps/backend/src tests/tsconfig.json >/dev/null && npm run typecheck 2>&1 | tail -5",
  "description": "Tidy hold insert and client type, format, typecheck"
}
```

**Tool result:**

```
> typecheck
> tsc --noEmit -p apps/backend && tsc --noEmit -p apps/web && tsc --noEmit -p tests
```

## Claude

Now the tests.

**Tool call: Write**

```
{
  "file_path": "/home/own/shlenpower-seat-booking/tests/holds.test.ts",
  "content": "import { randomUUID } from 'node:crypto';\nimport { beforeAll, describe, expect, test } from 'vitest';\nimport { RUN, api, createEvent, db } from './helpers';\n\nlet eventId: string;\n\nbeforeAll(async () => {\n  eventId = await createEvent('Holds test event');\n  // One seat this event doesn't have, for the \"not a seat of this event\" case.\n  await db.query(`DELETE FROM seats WHERE event_id = $1 AND seat_id = 'E-10-10'`, [eventId]);\n});\n\nfunction postHold(userId: string, body: unknown, event = eventId) {\n  return api(`/events/${event}/holds`, {\n    method: 'POST',\n    userId,\n    headers: { 'Content-Type': 'application/json' },\n    body: JSON.stringify(body),\n  });\n}\n\nasync function hold(userId: string, seatIds: string[]) {\n  const res = await postHold(userId, { seatIds });\n  expect(res.status).toBe(201);\n  return (await res.json()).holdId as string;\n}\n\nasync function seatHolds(seatIds: string[]) {\n  const { rows } = await db.query(\n    `SELECT seat_id, current_hold_id FROM seats WHERE event_id = $1 AND seat_id = ANY($2) ORDER BY seat_id`,\n    [eventId, seatIds],\n  );\n  return Object.fromEntries(rows.map((r) => [r.seat_id, r.current_hold_id]));\n}\n\nasync function holdsOf(userId: string) {\n  const { rows } = await db.query(\n    `SELECT id, status FROM holds WHERE event_id = $1 AND user_id = $2 ORDER BY created_at`,\n    [eventId, userId],\n  );\n  return rows;\n}\n\ntest('T1: 200 users hold the same seat at once; exactly one wins', async () => {\n  const seat = 'C-5-5';\n  const responses = await Promise.all(\n    Array.from({ length: 200 }, (_, i) => postHold(`t1-${i}-${RUN}`, { seatIds: [seat] })),\n  );\n  const bodies = await Promise.all(responses.map((r) => r.json()));\n  const statuses = responses.map((r) => r.status);\n  const instances = new Set(responses.map((r) => r.headers.get('x-instance')));\n  const created = statuses.filter((s) => s === 201).length;\n  const conflicts = bodies.filter((b) => b.error?.code === 'SEAT_UNAVAILABLE');\n  console.log(\n    `T1: ${created} x 201, ${conflicts.length} x 409 SEAT_UNAVAILABLE, instances: ${[...instances].sort().join(', ')}`,\n  );\n\n  expect(created).toBe(1);\n  expect(statuses.filter((s) => s === 409)).toHaveLength(199);\n  for (const b of conflicts) expect(b.error.unavailable).toEqual([seat]);\n  expect(conflicts).toHaveLength(199);\n  expect([...instances].sort()).toEqual(['api1', 'api2']);\n\n  const winner = bodies[statuses.indexOf(201)];\n  const { rows: holds } = await db.query(\n    `SELECT h.id FROM holds h JOIN hold_seats hs ON hs.hold_id = h.id\n      WHERE hs.event_id = $1 AND hs.seat_id = $2`,\n    [eventId, seat],\n  );\n  expect(holds).toEqual([{ id: winner.holdId }]);\n  expect(await seatHolds([seat])).toEqual({ [seat]: winner.holdId });\n  const { rows: holdSeats } = await db.query(\n    `SELECT seat_id FROM hold_seats WHERE event_id = $1 AND seat_id = $2`,\n    [eventId, seat],\n  );\n  expect(holdSeats).toHaveLength(1);\n});\n\ntest('201 response: hold id, seat ids in request order, active, expiry 10 min after creation', async () => {\n  const seatIds = ['A-1-3', 'A-1-1', 'A-10-2'];\n  const res = await postHold(`shape-${RUN}`, { seatIds });\n  expect(res.status).toBe(201);\n  const body = await res.json();\n  expect(Object.keys(body).sort()).toEqual(['expiresAt', 'holdId', 'seatIds', 'status']);\n  expect(body).toMatchObject({ seatIds, status: 'active' });\n\n  const { rows } = await db.query(\n    `SELECT user_id, status, expires_at, expires_at - created_at = interval '10 minutes' AS ten_min\n       FROM holds WHERE id = $1`,\n    [body.holdId],\n  );\n  expect(rows[0]).toMatchObject({ user_id: `shape-${RUN}`, status: 'active', ten_min: true });\n  expect(body.expiresAt).toBe(rows[0].expires_at.toISOString());\n  expect(await seatHolds(seatIds)).toEqual({\n    'A-1-1': body.holdId,\n    'A-1-3': body.holdId,\n    'A-10-2': body.holdId,\n  });\n  const { rows: holdSeats } = await db.query(\n    `SELECT seat_id FROM hold_seats WHERE hold_id = $1 ORDER BY seat_id`,\n    [body.holdId],\n  );\n  expect(holdSeats.map((r) => r.seat_id)).toEqual(['A-1-1', 'A-1-3', 'A-10-2']);\n});\n\ndescribe('all or nothing', () => {\n  test('one of three seats taken: 409 lists only it, nothing is held', async () => {\n    await hold(`taker-${RUN}`, ['B-1-2']);\n    const user = `aon-${RUN}`;\n    const res = await postHold(user, { seatIds: ['B-1-1', 'B-1-2', 'B-1-3'] });\n    expect(res.status).toBe(409);\n    expect(await res.json()).toEqual({\n      error: { code: 'SEAT_UNAVAILABLE', message: 'Seat B-1-2 is not free', unavailable: ['B-1-2'] },\n    });\n    expect(await holdsOf(user)).toEqual([]);\n    const seats = await seatHolds(['B-1-1', 'B-1-3']);\n    expect(seats).toEqual({ 'B-1-1': null, 'B-1-3': null });\n  });\n\n  test('every taken seat is listed, in request order', async () => {\n    await hold(`taker2-${RUN}`, ['B-2-1']);\n    await hold(`taker3-${RUN}`, ['B-2-9']);\n    const res = await postHold(`aon2-${RUN}`, { seatIds: ['B-2-9', 'B-2-5', 'B-2-1'] });\n    expect(res.status).toBe(409);\n    const { error } = await res.json();\n    expect(error.unavailable).toEqual(['B-2-9', 'B-2-1']);\n    expect(error.message).toBe('Seats B-2-9 and B-2-1 are not free');\n  });\n});\n\ndescribe('400 INVALID_REQUEST', () => {\n  const user = `invalid-${RUN}`;\n  test.each([\n    ['no body field', {}],\n    ['no seats', { seatIds: [] }],\n    ['not an array', { seatIds: 'D-1-1' }],\n    ['more than 6', { seatIds: ['D-1-1', 'D-1-2', 'D-1-3', 'D-1-4', 'D-1-5', 'D-1-6', 'D-1-7'] }],\n    ['duplicates', { seatIds: ['D-1-1', 'D-1-1'] }],\n    ['malformed id', { seatIds: ['D-1-1', 'F-1-1'] }],\n    ['row out of range', { seatIds: ['D-11-1'] }],\n    ['not a string', { seatIds: [7] }],\n    ['not a seat of this event', { seatIds: ['D-1-1', 'E-10-10'] }],\n  ])('%s', async (_, body) => {\n    const res = await postHold(user, body);\n    expect(res.status).toBe(400);\n    expect((await res.json()).error.code).toBe('INVALID_REQUEST');\n  });\n\n  test('nothing was held by any of them', async () => {\n    expect(await holdsOf(user)).toEqual([]);\n    expect(await seatHolds(['D-1-1'])).toEqual({ 'D-1-1': null });\n  });\n});\n\ntest.each([\n  ['unknown event', randomUUID()],\n  ['event id not a uuid', 'nope'],\n])('404 EVENT_NOT_FOUND: %s', async (_, event) => {\n  const res = await postHold(`nf-${RUN}`, { seatIds: ['A-1-1'] }, event);\n  expect(res.status).toBe(404);\n  expect((await res.json()).error.code).toBe('EVENT_NOT_FOUND');\n});\n\ndescribe('ACTIVE_HOLD_EXISTS', () => {\n  test('a second hold by the same user is refused and changes nothing', async () => {\n    const user = `twice-${RUN}`;\n    const first = await hold(user, ['E-1-1']);\n    const res = await postHold(user, { seatIds: ['E-1-2'] });\n    expect(res.status).toBe(409);\n    expect((await res.json()).error.code).toBe('ACTIVE_HOLD_EXISTS');\n    expect(await holdsOf(user)).toEqual([{ id: first, status: 'active' }]);\n    expect(await seatHolds(['E-1-2'])).toEqual({ 'E-1-2': null });\n  });\n\n  // Concurrent requests pass the step-2 check together; the partial unique index stops all but\n  // one at INSERT. Which path refused each request can't be seen from outside; an unmapped\n  // unique violation would show up here as a 500.\n  test('10 concurrent requests by one user, different seats: one hold', async () => {\n    const user = `burst-${RUN}`;\n    const responses = await Promise.all(\n      Array.from({ length: 10 }, (_, i) => postHold(user, { seatIds: [`E-2-${i + 1}`] })),\n    );\n    const codes = await Promise.all(\n      responses.map(async (r) => (r.status === 201 ? 201 : (await r.json()).error.code)),\n    );\n    expect(codes.filter((c) => c === 201)).toHaveLength(1);\n    expect(codes.filter((c) => c === 'ACTIVE_HOLD_EXISTS')).toHaveLength(9);\n    const holds = await holdsOf(user);\n    expect(holds).toHaveLength(1);\n    const { rows } = await db.query(\n      `SELECT count(*)::int AS n FROM seats WHERE event_id = $1 AND current_hold_id = $2`,\n      [eventId, holds[0].id],\n    );\n    expect(rows[0].n).toBe(1);\n  });\n});\n\ntest(\"a user whose own hold is past expiry can hold again; the old hold becomes 'expired'\", async () => {\n  const user = `again-${RUN}`;\n  const old = await hold(user, ['E-3-1']);\n  // Both timestamps in one UPDATE, or the 10-minute CHECK rejects it (PLAN.md §2 note 2).\n  await db.query(\n    `UPDATE holds SET created_at = t - interval '10 minutes', expires_at = t\n       FROM (SELECT clock_timestamp() - interval '1 second' AS t) c WHERE id = $1`,\n    [old],\n  );\n  const fresh = await hold(user, ['E-3-2']);\n  expect(await holdsOf(user)).toEqual([\n    { id: old, status: 'expired' },\n    { id: fresh, status: 'active' },\n  ]);\n});\n"
}
```

**Tool result:**

```
File created successfully at: /home/own/shlenpower-seat-booking/tests/holds.test.ts (file state is current in your context — no need to Read it back)
```

## Claude

Tests written. Rebuilding the stack and running only the new file.

**Tool call: Bash**

```
{
  "command": "docker compose up -d --build 2>&1 | tail -5 && docker compose run --rm --build tools npm run test -w tests -- holds.test.ts 2>&1 | grep -v '^\\s*$' | tail -50",
  "description": "Rebuild stack and run the new hold tests",
  "timeout": 600000
}
```

**Tool result:**

```
 Container shlenpower-seat-booking-api1-1 Waiting 
 Container shlenpower-seat-booking-api2-1 Healthy 
 Container shlenpower-seat-booking-api1-1 Healthy 
 Container shlenpower-seat-booking-web-1 Starting 
 Container shlenpower-seat-booking-web-1 Started 
#5 [deps 1/7] FROM docker.io/library/node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400
#5 resolve docker.io/library/node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 0.0s done
#5 DONE 0.0s
#6 [internal] load build context
#6 transferring context: 47.56kB done
#6 DONE 0.0s
#7 [deps 3/7] COPY package.json package-lock.json ./
#7 CACHED
#8 [deps 5/7] COPY apps/web/package.json apps/web/
#8 CACHED
... (40 more lines)
```

## Claude

All 19 pass. Checking whether the burst test actually exercised the unique-index path (Postgres logs each violated constraint):

**Tool call: Bash**

```
{
  "command": "docker compose logs postgres --since 5m 2>&1 | grep -c 'holds_one_active_per_user'; docker compose logs api1 api2 --since 5m 2>&1 | grep -ci 'error'",
  "description": "Count unique-index violations and API errors in logs"
}
```

**Tool result:**

```
Exit code 1
9
0
```

## Claude

All 9 refusals in the burst went through the unique index (9 violations in the Postgres log), and the APIs logged no errors. Now the new assumptions in PLAN.md §8, then typecheck and format check.

**Tool call: Bash**

```
{
  "command": "cat >> PLAN.md <<'EOF'\n| A39 | SEAT_UNAVAILABLE puts `unavailable` inside the error object: `{ \"error\": { \"code\", \"message\", \"unavailable\": [...] } }`, in request order. |\n| A40 | Create-hold checks in this order: event id not a UUID → 404; body (1–6 well-formed, distinct seat ids) → 400; event missing → 404; a well-formed id that isn't a seat of this event → 400. All of these run before the transaction, so none is ever stored under an idempotency key. |\n| A41 | Two concurrent hold requests by one user for the same seat: the second waits on the seat lock and gets SEAT_UNAVAILABLE, not ACTIVE_HOLD_EXISTS. With different seats, the partial unique index answers ACTIVE_HOLD_EXISTS. |\nEOF\nnpm run typecheck 2>&1 | tail -3; npm run format:check 2>&1 | tail -4; git status --short",
  "description": "Add assumptions, run typecheck and format check"
}
```

**Tool result:**

```
> typecheck
> tsc --noEmit -p apps/backend && tsc --noEmit -p apps/web && tsc --noEmit -p tests


Checking formatting...
[warn] tests/holds.test.ts
[warn] Code style issues found in the above file. Run Prettier with --write to fix.
 M PLAN.md
 M apps/backend/src/app.module.ts
 M apps/backend/src/events.controller.ts
 M apps/backend/src/http/api-error.ts
 M apps/backend/src/http/http-error.filter.ts
 M package-lock.json
 M package.json
 M tests/package.json
... (6 more lines)
```

**Tool call: Bash**

```
{
  "command": "cat .gitignore && echo '*.tsbuildinfo' >> .gitignore && npx prettier --write tests/holds.test.ts >/dev/null && npm run typecheck 2>&1 | tail -2 && npm run format:check 2>&1 | tail -2 && docker compose run --rm tools npm run test -w tests -- holds.test.ts 2>&1 | grep -E 'T1:|✓|✗|×|Test|Tests|FAIL' ",
  "description": "Ignore tsbuildinfo, format, re-run checks and tests",
  "timeout": 300000
}
```

**Tool result:**

```
TASK.md
.claude/settings.local.json
CLAUDE.local.md
node_modules/
dist/
.next/
apps/web/next-env.d.ts
> tsc --noEmit -p apps/backend && tsc --noEmit -p apps/web && tsc --noEmit -p tests

Checking formatting...
All matched files use Prettier code style!
[90mstdout[2m | holds.test.ts[2m > [22m[2mT1: 200 users hold the same seat at once; exactly one wins
[22m[39mT1: 1 x 201, 199 x 409 SEAT_UNAVAILABLE, instances: api1, api2
 [32m✓[39m holds.test.ts [2m([22m[2m19 tests[22m[2m)[22m[33m 1105[2mms[22m[39m
   [33m[2m✓[22m[39m T1: 200 users hold the same seat at once; exactly one wins[33m 862[2mms[22m[39m
... (3 more lines)
```

## Claude

Step 3 is built and checked, and I've stopped there. The stack was rebuilt with `docker compose up -d --build`, and the only test file I ran was `tests/holds.test.ts`.

**T1 result:**
```
T1: 1 x 201, 199 x 409 SEAT_UNAVAILABLE, instances: api1, api2
```
Every one of the 199 errors lists `unavailable: ["C-5-5"]`. In the database there is one hold for that seat (the winner's), the seat points at it, and there is one `hold_seats` row.

**The other tests: 19 of 19 pass.**
- **All-or-nothing:** the 409 lists only `B-1-2`, the user has no hold, and `B-1-1` and `B-1-3` are still free in the database. I added one case you didn't ask for: when two of three seats are taken, both are listed, in request order.
- **400 cases:** no body field, an empty list, not an array, 7 seats, duplicates, `F-1-1`, `D-11-1`, a non-string, and `E-10-10` (deleted from this file's event, so it's a well-formed id that isn't a seat there). Afterwards the user has no hold.
- **404 EVENT_NOT_FOUND:** an unknown UUID, and an id that isn't a UUID.
- **ACTIVE_HOLD_EXISTS:** a second hold by the same user is refused and changes nothing. I also added 10 concurrent requests from one user for different seats: 1 × 201 and 9 × ACTIVE_HOLD_EXISTS. The Postgres log shows 9 violations of `holds_one_active_per_user`, so all 9 refusals came from the index catching the race. The APIs logged no errors.
- **Expired hold:** a user whose hold is past expiry can hold again, and the old hold is now `expired`.
- **Response shape:** the 201 body has exactly the four fields. `seatIds` come back in request order, `expiresAt` equals the database value, and `expires_at - created_at` is 10 minutes.

**typecheck and format:check** both pass. I ran them, and the tests a second time, after Prettier reformatted the test file.

**What changed:**
- **Tooling:** a strict `tests/tsconfig.json` and a root `typecheck` script for backend, web and tests. I added `@types/node` 22 to `tests/` so it matches the node:22 runtime. I also added `*.tsbuildinfo` to `.gitignore`, because `tsc --noEmit` on web writes that file (web's tsconfig has `incremental: true`).
- **`holds.controller.ts`:** follows the §4.2 steps in order. Comments mark where step 5 adds the idempotency lookup, the rate limiter, and the key claim with `SAVEPOINT biz`.
- **`db/transaction.ts`:** a small `withTransaction` helper, which confirm, cancel and the worker will also use.
- **`ApiError`:** takes optional `details`, which the error filter puts inside the error object. That's how `unavailable` gets into the response.

**New assumptions in PLAN.md §8:**
- **A39:** `unavailable` sits inside the `error` object, in request order. The brief doesn't say where it goes.
- **A40:** the check order is: id not a UUID → 404, bad body → 400, event missing → 404, seat not in this event → 400. All of these run before the transaction, so none is ever stored under an idempotency key. One difference from §4.1: the body is checked before the event lookup, so a bad body sent to an unknown event gets 400, not 404.
- **A41:** if one user sends two requests for the *same* seat at once, the second waits on the seat lock and gets SEAT_UNAVAILABLE, not ACTIVE_HOLD_EXISTS. That's how §4.2's lock order plays out.

I didn't run the older test files (smoke, reads), even though `ApiError` and the error filter changed in a way they use.

## User



<pasted_content id="7a99">
Review of step 3. The code follows §4.2 step by step and I found no concurrency bug. I reran smoke, reads and holds together after your ApiError/filter change (32/32 pass) and typecheck, also on a fresh copy without next-env.d.ts. While T1 ran, up to 37 transactions were waiting on locks at once, so the race is real. Fixes before I commit:

Must fix

1. PLAN.md A10 says 404s are stored and replayed under an idempotency key; A40 says EVENT_NOT_FOUND is decided before the transaction and never stored. Edit A10: 404/409 decided inside the business transaction are stored; EVENT_NOT_FOUND and the 400s are decided before it and are not (A40).
2. PLAN.md §4.1 step 4 still checks the event before seatIds. Update it to the order the code uses (A40).
3. Prove T1 can fail: temporarily remove FOR NO KEY UPDATE from the seat SELECT, rebuild, run only T1 and show it fails (more than one 201). Restore it exactly, rebuild, show T1 passing. Leave no trace of the broken version.

Tests 4. Add to holds.test.ts, setting seats by SQL the way reads.test.ts does:

- a seat bound to a dead, unreleased hold (past expiry, and cancelled) -> 409 SEAT_UNAVAILABLE (A3);
- a booked seat -> 409 SEAT_UNAVAILABLE.
  In the expired-hold test, also assert the old hold's seat still points at the old hold (the worker releases it, not the new request).

5. reads.test.ts points seats at holds without hold_seats rows. Insert the hold_seats row too, so test data obeys the same invariants as real data before the worker arrives in step 4.

Small 6. http-error.filter.ts: spread details first ({ ...details, code, message }), so details can never overwrite code or message.

For step 5, no code now; add to PLAN.md's step 5 entry:

- withTransaction rolls back on any throw, but a stored domain 409 needs ROLLBACK TO SAVEPOINT biz, store, COMMIT, then return the 409. Have the callback return the error as a value and throw it after commit; don't add a second transaction path.
- Store the JSON-serialized response body (expiresAt is a Date), so a replay is byte-identical.

From now on, when you change shared code (the filter, ApiError, helpers), also run the test files that use it.

Then rebuild, run smoke, reads and holds, and show me: the T1 failure and the pass after restoring, the new tests, the PLAN.md diff, typecheck and format:check. Stop there.
</pasted_content id="7a99">


## Claude

Working through the review. First, the parts of PLAN.md and reads.test.ts I'll change.

**Tool call: Bash**

```
{
  "command": "grep -n \"Request validation\" -A8 PLAN.md; grep -n \"^| A10\" PLAN.md; grep -n \"5\\. \\*\\*Rate limiter\" -A3 PLAN.md; grep -n \"pointSeat\\|hold(\\|lockedDeadHold\\|booking\" tests/reads.test.ts | head -40",
  "description": "Locate PLAN sections and seat setup in reads tests"
}
```

**Tool result:**

```
207:4. **Request validation:**
208-   - eventId exists, else 404 EVENT_NOT_FOUND.
209-   - seatIds: 1–6 items, no duplicates, each matching `^[A-E]-(10|[1-9])-(10|[1-9])$`, else 400.
210-   - holdId is a uuid, else 404.
211-   - Idempotency-Key, if present, is 1–255 characters, else 400. An over-long key simply isn't found by the lookup in step 2.
212-   - No 400 is ever stored under an idempotency key.
213-   - A malformed JSON body is rejected by Nest's body parser before step 1, so it doesn't count toward R8.
214-5. **Business transaction**, which includes the idempotency claim when a key is present.
215-
551:| A10 | 404/409 responses are stored and replayed under an idempotency key for 24 h; 400s, 429s and 500s are not stored.                                                   |
514:5. **Rate limiter**, then T4. Then **idempotency** (lookup before the limiter), then T5.
515-   - `ApiError` carries no headers yet, and `HttpErrorFilter` turns any 5xx that is not an `ApiError` into 500 INTERNAL_ERROR.
516-     Let the filter set headers from the error, and throw the 429 (with `Retry-After`) and the 503 (Redis down, A21) as `ApiError`.
517-6. **Waitlist** join/cancel, GET /me, offers inside the release transaction, then T3: the throw variant, then the SIGKILL variant.
25:async function hold(userId: string, ageMinutes = 0, status = 'active') {
... (15 more lines)
```

**Tool call: Read**

```
{
  "file_path": "/home/own/shlenpower-seat-booking/tests/reads.test.ts",
  "offset": 60,
  "limit": 50
}
```

**Tool result:**

```
60	
61	beforeAll(async () => {
62	  await lock.connect();
63	  await lock.query('BEGIN');
64	  lockOpen = true;
65	  eventId = await createEvent('Reads test');
66	  // A-1-1: owner's live hold. A-1-2: other's booking.
67	  await pointSeat('A-1-1', 'current_hold_id', await hold(owner));
68	  const confirmed = await hold(other, 0, 'confirmed');
69	  const booking = await db.query(
70	    `INSERT INTO bookings (event_id, hold_id, user_id) VALUES ($1, $2, $3) RETURNING id`,
71	    [eventId, confirmed, other],
72	  );
73	  await pointSeat('A-1-2', 'current_booking_id', booking.rows[0].id);
74	  // A-1-3: late's hold, past expiry. A-1-4: quitter's cancelled hold. Neither released yet.
... (35 more lines)
```

**Tool call: Read**

```
{
  "file_path": "/home/own/shlenpower-seat-booking/tests/holds.test.ts",
  "offset": 1,
  "limit": 45
}
```

**Tool result:**

```
1	import { randomUUID } from 'node:crypto';
2	import { beforeAll, describe, expect, test } from 'vitest';
3	import { RUN, api, createEvent, db } from './helpers';
4	
5	let eventId: string;
6	
7	beforeAll(async () => {
8	  eventId = await createEvent('Holds test event');
9	  // One seat this event doesn't have, for the "not a seat of this event" case.
10	  await db.query(`DELETE FROM seats WHERE event_id = $1 AND seat_id = 'E-10-10'`, [eventId]);
11	});
12	
13	function postHold(userId: string, body: unknown, event = eventId) {
14	  return api(`/events/${event}/holds`, {
15	    method: 'POST',
... (30 more lines)
```

**Tool call: Read**

```
{
  "file_path": "/home/own/shlenpower-seat-booking/tests/reads.test.ts",
  "offset": 1,
  "limit": 60
}
```

**Tool result:**

```
1	import { afterAll, beforeAll, describe, expect, test } from 'vitest';
2	import pg from 'pg';
3	import { RUN, api, createEvent, db } from './helpers';
4	
5	const owner = `owner-${RUN}`;
6	const other = `other-${RUN}`;
7	const late = `late-${RUN}`;
8	const quitter = `quitter-${RUN}`;
9	// The page sends UTF-8 bytes as a latin1 string; the guard decodes them back.
10	const arabic = 'م'.repeat(42) + RUN; // 50 code points, 92 bytes
11	const asHeader = (name: string) => Buffer.from(name, 'utf8').toString('latin1');
12	const latin1 = `Jos\u00e9-${RUN}`; // é sent as the single byte 0xE9: not UTF-8, kept as is
13	let eventId: string;
14	
15	// Holds the row locks on the dead holds for the whole file: the sweeper claims with SKIP LOCKED,
... (45 more lines)
```

**Tool call: Bash**

```
{
  "command": "grep -n \"lock\\b\\|lock\\.\\|lockOpen\\|lockError\" tests/reads.test.ts | sed -n '1,40p'",
  "description": "Find every use of the lock client in reads tests"
}
```

**Tool result:**

```
17:const lock = new pg.Client({ connectionString: process.env.DATABASE_URL });
18:let lockOpen = false;
19:let lockError: Error | undefined;
22:lock.on('error', (err) => (lockError = err));
48:// the INSERT's commit and our lock; then it is already released and we try a new one.
52:    const { rows } = await lock.query(
58:  throw new Error(`a worker released every hold for ${seatId} before the test could lock it`);
62:  await lock.connect();
63:  await lock.query('BEGIN');
64:  lockOpen = true;
83:  if (lockOpen && !lockError) await lock.query('ROLLBACK');
84:  await lock.end();
86:  if (lockError)
87:    throw new Error(`lock connection dropped, dead holds were unprotected: ${lockError.message}`);
```

**Tool call: Bash**

```
{
  "command": "cat >> tests/helpers.ts <<'EOF'\n\n// Inserts a hold the same way the API does: both timestamps from one clock_timestamp().\nexport async function insertHold(eventId: string, userId: string, ageMinutes = 0, status = 'active') {\n  const { rows } = await db.query(\n    `INSERT INTO holds (event_id, user_id, status, created_at, expires_at)\n     SELECT $1, $2, $3, t, t + interval '10 minutes'\n       FROM (SELECT clock_timestamp() - make_interval(mins => $4) AS t) c\n     RETURNING id`,\n    [eventId, userId, status, ageMinutes],\n  );\n  return rows[0].id as string;\n}\n\n// Binds a seat to a hold the way the API does: a hold_seats row, and the seat pointing at the\n// hold, or at bookingId when given (a confirmed hold's booking).\nexport async function bindSeat(eventId: string, seatId: string, holdId: string, bookingId?: string) {\n  await db.query(`INSERT INTO hold_seats (hold_id, event_id, seat_id) VALUES ($1, $2, $3)`, [\n    holdId,\n    eventId,\n    seatId,\n  ]);\n  await db.query(\n    `UPDATE seats\n        SET current_hold_id = CASE WHEN $4::uuid IS NULL THEN $3::uuid END,\n            current_booking_id = $4::uuid, updated_at = clock_timestamp()\n      WHERE event_id = $1 AND seat_id = $2`,\n    [eventId, seatId, holdId, bookingId ?? null],\n  );\n}\n\n// A seat booked by userId: a confirmed hold, its booking, and the seat pointing at the booking.\nexport async function bookSeat(eventId: string, userId: string, seatId: string) {\n  const holdId = await insertHold(eventId, userId, 0, 'confirmed');\n  const { rows } = await db.query(\n    `INSERT INTO bookings (event_id, hold_id, user_id) VALUES ($1, $2, $3) RETURNING id`,\n    [eventId, holdId, userId],\n  );\n  await bindSeat(eventId, seatId, holdId, rows[0].id);\n}\n\n// Keeps the row locks on dead holds for a whole test file: the sweeper claims with SKIP LOCKED,\n// so it can't release them while the tests run. open() in beforeAll, close() in afterAll.\nexport function deadHoldLocker() {\n  const lock = new pg.Client({ connectionString: process.env.DATABASE_URL });\n  let open = false;\n  let error: Error | undefined;\n  // A dropped connection (e.g. past Postgres's 30 s idle-in-transaction timeout) emits 'error';\n  // unhandled, it would crash the file. Record it and fail in close() with the cause.\n  lock.on('error', (err) => (error = err));\n  return {\n    async open() {\n      await lock.connect();\n      await lock.query('BEGIN');\n      open = true;\n    },\n    // A hold the worker would release, locked before it can, with seatId bound to it. A worker\n    // can still claim it between the INSERT's commit and our lock; then it is already released\n    // and we try a new one.\n    async deadHold(eventId: string, userId: string, seatId: string, ageMinutes: number, status: string) {\n      for (let attempt = 0; attempt < 5; attempt++) {\n        const id = await insertHold(eventId, userId, ageMinutes, status);\n        const { rows } = await lock.query(\n          'SELECT released_at FROM holds WHERE id = $1 FOR NO KEY UPDATE',\n          [id],\n        );\n        if (rows[0].released_at === null) return bindSeat(eventId, seatId, id);\n      }\n      throw new Error(`a worker released every hold for ${seatId} before the test could lock it`);\n    },\n    async close() {\n      if (open && !error) await lock.query('ROLLBACK');\n      await lock.end();\n      if (error) throw new Error(`lock connection dropped, dead holds were unprotected: ${error.message}`);\n    },\n  };\n}\nEOF\npython3 - <<'EOF'\np='tests/reads.test.ts'\ns=open(p).read()\nstart=s.index(\"// Holds the row locks on the dead holds\")\nend=s.index(\"beforeAll(async () => {\")\ns=s[:start]+\"const locker = deadHoldLocker();\\n\\n\"+s[end:]\ns=s.replace(\"import pg from 'pg';\\nimport { RUN, api, createEvent, db } from './helpers';\",\n \"import { RUN, api, bindSeat, bookSeat, createEvent, db, deadHoldLocker, insertHold } from './helpers';\")\ns=s.replace(\"\"\"  await lock.connect();\n  await lock.query('BEGIN');\n  lockOpen = true;\n  eventId = await createEvent('Reads test');\n  // A-1-1: owner's live hold. A-1-2: other's booking.\n  await pointSeat('A-1-1', 'current_hold_id', await hold(owner));\n  const confirmed = await hold(other, 0, 'confirmed');\n  const booking = await db.query(\n    `INSERT INTO bookings (event_id, hold_id, user_id) VALUES ($1, $2, $3) RETURNING id`,\n    [eventId, confirmed, other],\n  );\n  await pointSeat('A-1-2', 'current_booking_id', booking.rows[0].id);\n  // A-1-3: late's hold, past expiry. A-1-4: quitter's cancelled hold. Neither released yet.\n  await lockedDeadHold(late, 'A-1-3', 11, 'active');\n  await lockedDeadHold(quitter, 'A-1-4', 0, 'cancelled');\n  // A-1-5, A-1-6: live holds of the Arabic and the latin1 user.\n  await pointSeat('A-1-5', 'current_hold_id', await hold(arabic));\n  await pointSeat('A-1-6', 'current_hold_id', await hold(latin1));\n});\n\nafterAll(async () => {\n  if (lockOpen && !lockError) await lock.query('ROLLBACK');\n  await lock.end();\n  await db.end();\n  if (lockError)\n    throw new Error(`lock connection dropped, dead holds were unprotected: ${lockError.message}`);\n});\"\"\",\"\"\"  await locker.open();\n  eventId = await createEvent('Reads test');\n  // A-1-1: owner's live hold. A-1-2: other's booking.\n  await bindSeat(eventId, 'A-1-1', await insertHold(eventId, owner));\n  await bookSeat(eventId, other, 'A-1-2');\n  // A-1-3: late's hold, past expiry. A-1-4: quitter's cancelled hold. Neither released yet.\n  await locker.deadHold(eventId, late, 'A-1-3', 11, 'active');\n  await locker.deadHold(eventId, quitter, 'A-1-4', 0, 'cancelled');\n  // A-1-5, A-1-6: live holds of the Arabic and the latin1 user.\n  await bindSeat(eventId, 'A-1-5', await insertHold(eventId, arabic));\n  await bindSeat(eventId, 'A-1-6', await insertHold(eventId, latin1));\n});\n\nafterAll(async () => {\n  try {\n    await locker.close();\n  } finally {\n    await db.end();\n  }\n});\"\"\")\nopen(p,'w').write(s)\nEOF\ngrep -n \"hold(\\|pointSeat\\|lock\\b\" tests/reads.test.ts",
  "description": "Move seat setup helpers to helpers.ts, use them in reads"
}
```

**Tool result:**

```
(Bash completed with no output)
```

## Claude

Now the holds.test.ts additions: the dead-hold and booked-seat cases, and the old-seat assertion in the expired-hold test.

**Tool call: Bash**

```
{
  "command": "python3 - <<'EOF'\np='tests/holds.test.ts'\ns=open(p).read()\ns=s.replace(\"\"\"import { beforeAll, describe, expect, test } from 'vitest';\nimport { RUN, api, createEvent, db } from './helpers';\n\nlet eventId: string;\n\nbeforeAll(async () => {\n  eventId = await createEvent('Holds test event');\"\"\",\"\"\"import { afterAll, beforeAll, describe, expect, test } from 'vitest';\nimport { RUN, api, bookSeat, createEvent, db, deadHoldLocker } from './helpers';\n\nlet eventId: string;\nconst locker = deadHoldLocker();\n\nbeforeAll(async () => {\n  await locker.open();\n  eventId = await createEvent('Holds test event');\"\"\")\ns=s.replace(\"\"\"  await db.query(`DELETE FROM seats WHERE event_id = $1 AND seat_id = 'E-10-10'`, [eventId]);\n});\n\"\"\",\"\"\"  await db.query(`DELETE FROM seats WHERE event_id = $1 AND seat_id = 'E-10-10'`, [eventId]);\n  // D-5-1: a hold past expiry, D-5-2: a cancelled hold, neither released. D-5-3: booked.\n  await locker.deadHold(eventId, `late-${RUN}`, 'D-5-1', 11, 'active');\n  await locker.deadHold(eventId, `quitter-${RUN}`, 'D-5-2', 0, 'cancelled');\n  await bookSeat(eventId, `booker-${RUN}`, 'D-5-3');\n});\n\nafterAll(async () => {\n  try {\n    await locker.close();\n  } finally {\n    await db.end();\n  }\n});\n\"\"\")\ns=s.replace(\"\"\"describe('400 INVALID_REQUEST', () => {\"\"\",\"\"\"// A3: a seat bound to a dead hold the worker hasn't released yet goes to the waitlist first.\ntest.each([\n  ['bound to a hold past expiry, not released', 'D-5-1'],\n  ['bound to a cancelled hold, not released', 'D-5-2'],\n  ['booked', 'D-5-3'],\n])('409 SEAT_UNAVAILABLE: a seat %s', async (_, seat) => {\n  const user = `want-${seat}-${RUN}`;\n  const res = await postHold(user, { seatIds: ['D-5-9', seat] });\n  expect(res.status).toBe(409);\n  const { error } = await res.json();\n  expect(error).toMatchObject({ code: 'SEAT_UNAVAILABLE', unavailable: [seat] });\n  expect(await holdsOf(user)).toEqual([]);\n  expect(await seatHolds(['D-5-9'])).toEqual({ 'D-5-9': null });\n});\n\ndescribe('400 INVALID_REQUEST', () => {\"\"\")\ns=s.replace(\"\"\"    { id: fresh, status: 'active' },\n  ]);\n});\"\"\",\"\"\"    { id: fresh, status: 'active' },\n  ]);\n  // The request only marks the old hold expired; releasing its seat is the worker's job.\n  expect(await seatHolds(['E-3-1', 'E-3-2'])).toEqual({ 'E-3-1': old, 'E-3-2': fresh });\n});\"\"\")\nopen(p,'w').write(s)\nEOF\nsed -i 's/      return { status: exception.getStatus(), code, message, details };/      return { status: exception.getStatus(), code, message, details };/; s/{ error: { code, message, ...details } }/{ error: { ...details, code, message } }/' apps/backend/src/http/http-error.filter.ts && grep -n \"details\" apps/backend/src/http/http-error.filter.ts",
  "description": "Add new hold tests and fix details spread order"
}
```

**Tool result:**

```
14:    const { status, code, message, details } = this.describe(exception);
16:    this.adapterHost.httpAdapter.reply(res, { error: { ...details, code, message } }, status);
21:      const { code, message, details } = exception;
22:      return { status: exception.getStatus(), code, message, details };
[This command modified 1 file you've previously read: tests/holds.test.ts. Call Read before editing.]
```

## Claude

Now the PLAN.md edits.

**Tool call: Bash**

```
{
  "command": "python3 - <<'EOF'\np='PLAN.md'\ns=open(p).read()\nold=\"\"\"4. **Request validation:**\n   - eventId exists, else 404 EVENT_NOT_FOUND.\n   - seatIds: 1–6 items, no duplicates, each matching `^[A-E]-(10|[1-9])-(10|[1-9])$`, else 400.\n\"\"\"\nnew=\"\"\"4. **Request validation**, before the business transaction, in this order (A40):\n   - eventId is a uuid, else 404 EVENT_NOT_FOUND.\n   - seatIds: 1–6 items, no duplicates, each matching `^[A-E]-(10|[1-9])-(10|[1-9])$`, else 400.\n   - eventId exists, else 404 EVENT_NOT_FOUND.\n   - every seat id is a seat of this event, else 400.\n\"\"\"\nassert old in s; s=s.replace(old,new)\nold=\"| A10 | 404/409 responses are stored and replayed under an idempotency key for 24 h; 400s, 429s and 500s are not stored.                                                   |\"\nassert old in s\ns=s.replace(old,\"| A10 | 404/409 responses decided inside the business transaction are stored and replayed under an idempotency key for 24 h. EVENT_NOT_FOUND and the 400s are decided before it and are not stored (A40); neither are 429s and 500s. |\")\nold=\"\"\"     Let the filter set headers from the error, and throw the 429 (with `Retry-After`) and the 503 (Redis down, A21) as `ApiError`.\n\"\"\"\nnew=old+\"\"\"   - `withTransaction` rolls back on any throw, but a stored domain 409 needs ROLLBACK TO SAVEPOINT biz, store, COMMIT, then return\n     the 409. The business callback returns the domain error as a value; it is thrown after COMMIT. No second transaction path.\n   - Store the JSON-serialized response body (`expiresAt` is a `Date` until serialized), so a replay is byte-identical.\n\"\"\"\nassert old in s; s=s.replace(old,new)\nopen(p,'w').write(s)\nEOF\nnpx prettier --write tests apps/backend/src >/dev/null; npm run typecheck 2>&1 | tail -2; npm run format:check 2>&1 | tail -1",
  "description": "Edit PLAN.md, format, typecheck, format check"
}
```

**Tool result:**

```
> tsc --noEmit -p apps/backend && tsc --noEmit -p apps/web && tsc --noEmit -p tests

All matched files use Prettier code style!
[This command modified 2 files you've previously read: tests/reads.test.ts, PLAN.md. Call Read before editing.]
```

## Claude

Typecheck and format pass. Now the mutation check: I'll back up the controller, remove `FOR NO KEY UPDATE` from the seat SELECT, rebuild, and run only T1.

**Tool call: Bash**

```
{
  "command": "S=/tmp/claude-1000/s/421069623810/scratchpad && mkdir -p $S && cp apps/backend/src/holds.controller.ts $S/holds.controller.ts.orig && grep -n \"FOR NO KEY UPDATE\" apps/backend/src/holds.controller.ts && sed -i 's/ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`/ORDER BY section, row_number, seat_number`/' apps/backend/src/holds.controller.ts && diff $S/holds.controller.ts.orig apps/backend/src/holds.controller.ts; docker compose up -d --build api1 api2 2>&1 | tail -2 && docker compose run --rm --build tools npm run test -w tests -- holds.test.ts -t T1 2>&1 | grep -E 'T1:|AssertionError|Expected|Received|^\\s+[-+] |✓|×|Tests ' | head -20",
  "description": "Remove the seat lock, rebuild APIs, run only T1",
  "timeout": 600000
}
```

**Tool result:**

```
66:      ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`,
~  66       ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`, →       ORDER BY section, row_number, seat_number`,
 Container shlenpower-seat-booking-api1-1 Started 
 Container shlenpower-seat-booking-api2-1 Started 
[90mstdout[2m | holds.test.ts[2m > [22m[2mT1: 200 users hold the same seat at once; exactly one wins
[22m[39mT1: 2 x 201, 198 x 409 SEAT_UNAVAILABLE, instances: api1, api2
[31m   [31m×[31m T1: 200 users hold the same seat at once; exactly one wins[39m[33m 833[2mms[22m[39m
[31m⎯⎯⎯⎯⎯⎯⎯[39m[1m[41m Failed Tests 1 [49m[22m[31m⎯⎯⎯⎯⎯⎯⎯[39m
[41m[1m FAIL [22m[49m holds.test.ts[2m > [22mT1: 200 users hold the same seat at once; exactly one wins
[31m[1mAssertionError[22m: expected 2 to be 1 // Object.is equality[39m
[32m- Expected[39m
[31m+ Received[39m
[2m      Tests [22m [1m[31m1 failed[39m[22m[2m | [22m[33m21 skipped[39m[90m (22)[39m
```

## Claude

Without the lock, T1 fails: 2 × 201. Restoring the exact original file, checking it byte-for-byte, and rebuilding the whole stack.

**Tool call: Bash**

```
{
  "command": "S=/tmp/claude-1000/s/421069623810/scratchpad && cp $S/holds.controller.ts.orig apps/backend/src/holds.controller.ts && cmp $S/holds.controller.ts.orig apps/backend/src/holds.controller.ts && echo RESTORED-IDENTICAL && rm $S/holds.controller.ts.orig && grep -c \"FOR NO KEY UPDATE\" apps/backend/src/holds.controller.ts && docker compose up -d --build 2>&1 | tail -1 && docker compose run --rm --build tools npm run test -w tests -- holds.test.ts -t T1 2>&1 | grep -E 'T1:|✓|×|Tests '",
  "description": "Restore original controller, rebuild, rerun T1",
  "timeout": 600000
}
```

**Tool result:**

```
RESTORED-IDENTICAL
1
 Container shlenpower-seat-booking-api2-1 Healthy 
[90mstdout[2m | holds.test.ts[2m > [22m[2mT1: 200 users hold the same seat at once; exactly one wins
[22m[39mT1: 1 x 201, 199 x 409 SEAT_UNAVAILABLE, instances: api1, api2
 [32m✓[39m holds.test.ts [2m([22m[2m22 tests[22m[2m | [22m[33m21 skipped[39m[2m)[22m[33m 1021[2mms[22m[39m
   [33m[2m✓[22m[39m T1: 200 users hold the same seat at once; exactly one wins[33m 917[2mms[22m[39m
[2m      Tests [22m [1m[32m1 passed[39m[22m[2m | [22m[33m21 skipped[39m[90m (22)[39m
```

## Claude

Restored and passing. Now smoke, reads and holds together on the rebuilt stack, then the final checks.

**Tool call: Bash**

```
{
  "command": "docker compose run --rm tools npm run test -w tests -- smoke.test.ts reads.test.ts holds.test.ts --reporter=verbose 2>&1 | grep -E 'T1:|✓|×|FAIL|Test Files|Tests ' ; npm run typecheck 2>&1 | tail -1; npm run format:check 2>&1 | tail -1; git status --short; git diff PLAN.md",
  "description": "Run three test files, typecheck, format check, PLAN diff",
  "timeout": 300000
}
```

**Tool result:**

```
 [32m✓[39m smoke.test.ts[2m > [22m/health through nginx reaches both API instances, each with Postgres and Redis up[32m 145[2mms[22m[39m
 [32m✓[39m reads.test.ts[2m > [22mGET /events[2m > [22mlists the events, including this one[32m 82[2mms[22m[39m
 [32m✓[39m reads.test.ts[2m > [22mGET /events/:id[2m > [22mreturns the event[32m 24[2mms[22m[39m
 [32m✓[39m reads.test.ts[2m > [22mGET /events/:id[2m > [22munknown id -> 404 EVENT_NOT_FOUND, also for /seats[32m 19[2mms[22m[39m
 [32m✓[39m reads.test.ts[2m > [22mGET /events/:id[2m > [22mmalformed id -> 404 EVENT_NOT_FOUND, also for /seats[32m 10[2mms[22m[39m
 [32m✓[39m reads.test.ts[2m > [22mGET /events/:id/seats[2m > [22m500 seats in (section, row, number) order[32m 34[2mms[22m[39m
 [32m✓[39m reads.test.ts[2m > [22mGET /events/:id/seats[2m > [22mstatus depends on who asks; dead holds are "held" to everyone, the owner included[33m 420[2mms[22m[39m
 [32m✓[39m reads.test.ts[2m > [22merrors[2m > [22mmissing or empty X-User-Id -> 400[32m 8[2mms[22m[39m
 [32m✓[39m reads.test.ts[2m > [22merrors[2m > [22mX-User-Id: 50 characters pass, 51 are rejected[32m 101[2mms[22m[39m
 [32m✓[39m reads.test.ts[2m > [22merrors[2m > [22mX-User-Id is counted in code points after UTF-8 decoding: 50 Arabic letters pass, 51 are rejected[32m 38[2mms[22m[39m
 [32m✓[39m reads.test.ts[2m > [22merrors[2m > [22mmalformed JSON body -> 400 INVALID_REQUEST in our format[32m 12[2mms[22m[39m
 [32m✓[39m reads.test.ts[2m > [22merrors[2m > [22munknown route -> 404 NOT_FOUND in our format[32m 4[2mms[22m[39m
 [32m✓[39m reads.test.ts[2m > [22merrors[2m > [22m/health needs no X-User-Id[32m 4[2mms[22m[39m
[90mstdout[2m | holds.test.ts[2m > [22m[2mT1: 200 users hold the same seat at once; exactly one wins
[22m[39mT1: 1 x 201, 199 x 409 SEAT_UNAVAILABLE, instances: api1, api2
... (80 more lines)
```

## Claude

All your review points are fixed. After a full rebuild, smoke, reads and holds pass together (35/35), and typecheck and format:check are clean. I've stopped there.

**T1 can fail.** I removed `FOR NO KEY UPDATE` from the seat SELECT, rebuilt and ran only T1:
```
T1: 2 x 201, 198 x 409 SEAT_UNAVAILABLE, instances: api1, api2
× T1 … AssertionError: expected 2 to be 1
```
I then copied the original file back from a backup in the scratchpad. `cmp` reports it identical, the backup is deleted, and I rebuilt the whole stack:
```
T1: 1 x 201, 199 x 409 SEAT_UNAVAILABLE, instances: api1, api2
✓ T1: 200 users hold the same seat at once; exactly one wins
```
The broken run left two holds on C-5-5, but only in that run's own test event.

**New tests in holds.test.ts, all passing:**
- 409 SEAT_UNAVAILABLE for a seat bound to a hold past expiry that hasn't been released (A3).
- 409 SEAT_UNAVAILABLE for a seat bound to a cancelled hold that hasn't been released (A3).
- 409 SEAT_UNAVAILABLE for a booked seat.
- In each of the three, `unavailable` lists only that seat, the user has no hold, and the free seat requested with it is still free.
- In the expired-hold test, the old seat E-3-1 still points at the old hold.

**Test setup is now shared (point 5):**
- I moved reads.test.ts's SQL setup into `tests/helpers.ts`, so both files use one copy:
  - `insertHold`
  - `bindSeat`, which always inserts the `hold_seats` row along with pointing the seat
  - `bookSeat`
  - `deadHoldLocker`, the row lock that keeps the sweeper away from dead holds
- holds.test.ts uses the same lock, so its two dead holds stay unreleased once step 4's sweeper is running.

**Other changes:**
- The error filter now builds `{ ...details, code, message }`, so details can't overwrite code or message.
- PLAN.md: A10 is reworded, §4.1 step 4 follows the A40 order, and the step 5 entry has your two notes. In the diff above, A39–A41 don't appear because you had already staged them.

**Problem for step 4:** the new check that E-3-1 still points at the old hold only holds while the sweeper is a stub. Once step 4's worker runs, it can release that seat at any moment, so the assertion becomes a race. The lock trick can't fix it, because the create-hold request has to lock that same hold row to mark it expired. When we build step 4, I'd drop that check or change it to accept either the old hold or a released seat.
