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
...
</persisted-output>
```

**Tool call: Read**

```
{
  "file_path": "/home/own/shlenpower-seat-booking/TASK.md"
}
```

**Tool result:**

````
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
16	- The person then CONFIRMS the hold, which turns it into a BOOKING.
17	- If the person does not confirm in time, the hold EXPIRES and the seats are released: first to people on the WAITLIST, otherwise back on sale.
18	
19	**Your job**
20	
21	Build the backend service, the background workers and one web page for this, then prove that the system stays correct when many requests arrive at the same moment.
22	
23	**Out of scope**
24	
25	Payments, emails, real accounts and login, and cloud deployment.
26	
27	Depth matters more than finishing everything. If something is unclear, make a reasonable assumption and write it in your README. If you skip something, say what and why. Both are part of the test.
28	
29	## 2. Words we use
30	
31	- User: there is no login. Every API request names the user in an X-User-Id header (any non-empty string up to 50 characters). The web page asks for a name and sends it as X-User-Id.
32	- Event: one event, created by the seed script (see "Setup"). It has a name, a start time and a timezone.
33	- Seat: one place in the venue. There are 500 seats: sections A to E, rows 1 to 10 in each section, seats 1 to 10 in each row. A seat id looks like B-4-7 (section B, row 4, seat 7).
34	- Seat status, as users see it: free, held (by someone), booked, or mine (held by me).
35	- Hold: 1 to 6 seats reserved by one user for 10 minutes. Hold statuses: active, confirmed, expired, cancelled.
36	- Booking: seats that belong to a user after a confirm. A booking never expires.
37	- Waitlist entry: a user asks for N seats (1 to 6) in one section. Entry statuses: waiting, offered, cancelled.
38	- Offer: a hold that a worker creates for a waitlisted user when seats are released. It works like any other hold, with its own 10 minutes.
39	
40	## 3. Rules the system must follow
41	
42	- **R1.** A seat belongs to at most one active hold or booking at any moment. No exceptions, under any load.
43	- **R2.** A user has at most one active hold for the event at a time.
44	- **R3.** A hold is all or nothing. If any requested seat is not free, nothing is held and the API answers 409 with the list of unavailable seats.
45	- **R4.** A hold expires exactly 10 minutes after it is created. Use the database clock, not the clock of the API server.
46	- **R5.** A confirm succeeds only if the hold is active and has not passed its expiry time. If a confirm and an expiry happen at the same moment, exactly one of them wins, and the result is consistent: either the user has the booking or the seats are released. Never both, never neither.
47	- **R6.** A user can cancel their own active hold. The seats are released at once.
48	- **R7.** When seats are released (expiry or cancel), a worker checks the waitlist for that section, in the order people joined. The first waiting entry whose count fits the free seats in that section gets an offer: a new 10-minute hold on specific seats (next to each other in one row when possible, otherwise any free seats in the section). Each released seat goes to at most one entry, and each entry gets at most one offer. If no entry fits, the seats go back on sale.
49	- **R8.** Rate limit: each user can send at most 10 hold requests per minute, counted across all API instances together. Over the limit, answer 429 with a Retry-After header in seconds.
50	- **R9.** Idempotency: creating a hold and confirming a hold both accept an Idempotency-Key header. The same key from the same user within 24 hours returns the first response again, with the same status code, and changes nothing. The same key with a different request body answers 422.
51	- **R10.** Background work runs on at least 2 worker processes at the same time. Each piece of work (an expiry, an offer) happens exactly once, including when a worker crashes in the middle of it.
52	
53	## 4. API you must provide
54	
55	All requests and responses are JSON. Every request needs the X-User-Id header. You may add endpoints and fields, but keep these as written.
56	
57	Errors always look like this:
58	
59	```json
60	{
61	  "error": {
62	    "code": "SEAT_UNAVAILABLE",
63	    "message": "Seats B-4-7 and B-4-8 are not free"
64	  }
65	}
66	```
67	
68	```text
69	GET /events/:eventId
70	→ 200 { "id", "name", "startsAt" (UTC, ISO 8601), "timezone" (IANA, for example "Asia/Amman"), "sections": ["A","B","C","D","E"] }
71	
72	GET /events/:eventId/seats
73	→ 200 [ { "seatId": "B-4-7", "section": "B", "row": 4, "number": 7, "status": "free" | "held" | "booked" | "mine" } ]
74	
75	POST /events/:eventId/holds
76	Headers: X-User-Id, Idempotency-Key (optional)
77	Body: { "seatIds": ["B-4-7", "B-4-8"] }
78	→ 201 { "holdId", "seatIds", "status": "active", "expiresAt" }
79	→ 400 INVALID_REQUEST (no seats, more than 6, unknown seat id, duplicates)
80	→ 409 SEAT_UNAVAILABLE (also lists "unavailable": [seat ids])
81	→ 409 ACTIVE_HOLD_EXISTS
82	→ 422 IDEMPOTENCY_KEY_REUSED
83	→ 429 RATE_LIMITED (with a Retry-After header)
84	
85	POST /holds/:holdId/confirm
86	Headers: X-User-Id, Idempotency-Key (optional)
87	→ 200 { "bookingId", "seatIds" }
88	→ 404 HOLD_NOT_FOUND (also when the hold belongs to someone else)
89	→ 409 HOLD_EXPIRED
90	→ 409 HOLD_NOT_ACTIVE (already confirmed or cancelled)
91	
92	DELETE /holds/:holdId
93	→ 204, or 404 HOLD_NOT_FOUND, or 409 HOLD_NOT_ACTIVE
94	
95	POST /events/:eventId/waitlist
96	Body: { "section": "B", "count": 2 }
97	→ 201 { "entryId", "section", "count", "status": "waiting", "position" }
98	→ 400 INVALID_REQUEST, 409 ALREADY_ON_WAITLIST (one waiting entry per user per section)
99	
100	DELETE /waitlist/:entryId
101	→ 204
102	
103	GET /me
104	→ 200 { "activeHold": { "holdId", "seatIds", "expiresAt", "fromWaitlist": true | false } or null, "bookings": [...], "waitlist": [ { "entryId", "section", "count", "status", "position" } ] }
105	
106	GET /health
107	→ 200 with the status of the database and Redis connections
108	```
109	
110	## 5. The web page
111	
112	One page in Next.js and React. Plain styling is fine. We do not grade visual design.
113	
114	- Name: a field for the user's name, kept in local storage and sent as X-User-Id.
115	- Event: the event name and start time, shown in the viewer's own timezone, with the event's timezone in brackets. For example: "Sun 20 June, 21:00 (Asia/Amman 20:00)".
116	- Seat map: sections, rows and seats in a grid, with a different look for free, held, booked and mine. Seat statuses update within 2 seconds without reloading the page. Polling, server-sent events or websockets: your choice, explain it in your README.
117	- Holding: select up to 6 free seats, press Hold. Show a live countdown to the expiry time, with Confirm and Cancel buttons.
118	- Errors: a clear message for every error code in the API section, including how long to wait after a 429.
119	- Waitlist: a "Join waitlist" button for a section, the user's position, and a clear notice when an offer arrives, with its own countdown.
120	- Bookings: a list of the user's confirmed seats.
121	- Language: an English and Arabic switch. Every label is translated. In Arabic the whole layout reads right to left (dir="rtl"); seat ids such as B-4-7 stay left to right.
122	
123	## 6. Tech and setup
124	
125	Required: TypeScript, NestJS, PostgreSQL, Redis, Next.js and React.
126	
127	Your choice: queue library (BullMQ suggested), ORM or query builder, test framework, how the page gets live updates.
128	
129	Migrations are required. Do not let the ORM create or change tables automatically.
130	
131	From a fresh clone, one command must start everything: docker compose up
132	
133	It must start:
134	
135	- PostgreSQL and Redis
136	- 2 API instances behind a reverse proxy (nginx or similar), reachable at http://localhost:8080
137	- 2 worker processes
138	- the web page at http://localhost:3000
139	- the migrations and the seed, run automatically
140	
141	The seed creates one event: "Summer Concert", starting on 20 June 2027 at 20:00 Asia/Amman time, with the 500 seats described above, all free.
142	
143	Provide a command for the tests (for example npm test) and one for the load script (for example npm run load). Both run against the services that docker compose started.
144	
145	## 7. What you must prove
146	
147	Integration tests, against the real PostgreSQL and Redis from docker compose (no mocks for these five):
148	
149	- **T1.** 200 different users send a hold request for the same seat at the same moment, spread over both API instances. Exactly one gets 201; the other 199 get 409.
150	- **T2.** A confirm and an expiry race: make a hold reach its expiry time, then run the confirm and the expiry worker at the same moment. Repeat 50 times. Every run ends with exactly one consistent result (see R5).
151	- **T3.** A worker crashes in the middle of giving released seats to the waitlist (for example, make it throw after its first database write), then restarts. No seat is offered to two entries and no entry gets two offers.
152	- **T4.** One user sends 15 hold requests within one minute, spread over both API instances. Exactly 10 are accepted; the rest get 429.
153	- **T5.** The same hold request is sent twice with the same Idempotency-Key. One hold exists, and both responses are identical.
154	
155	Load script: 1,000 simulated users start within the same minute. Each one tries to hold 1 to 4 random free seats, and confirms if the hold succeeds. At the end it prints:
156	
157	- seats booked
158	- double bookings found (check this in the database, not from the responses)
159	- failed requests, by error code
160	- 95th percentile response time
161	- total run time
162	
163	DESIGN.md, at most 2 pages:
164	
165	- how you prevent double booking, and why you chose that approach
166	- what breaks first when a 50,000-seat event goes on sale with 200,000 people at the same moment, and how you would fix it
167	- what you would monitor and alert on in production
168	- one approach you considered and rejected, and why
169	
170	README:
171	
172	- how to run the app, the tests and the load script
173	- the assumptions you made
174	- what you skipped and why
175	- what you would do next with more time
176	- a section called "Where the AI was wrong": specific mistakes your AI tool made and how you found them
177	
178	## 8. How to submit and how we review
179	
180	1. Put your work in a public GitHub repository. Commit as you go; we read the commit history.
181	2. Include your AI coding session for this task: an exported log or transcript, in the repository or as a link.
182	3. Fill in the application form, the same form where you downloaded this file. Its last page asks for the repository link, the AI session link and your load script output.
183	
184	**How we review**
185	
186	- We clone your repository on a clean machine and run docker compose up, your tests and your load script.
187	- We check rules R1, R5, R7, R8 and R10 first. They matter most.
188	- We read DESIGN.md and the README for clear thinking about the limits of your own solution.
189	- We read the AI session and "Where the AI was wrong" to see how you direct and check AI tools.
190	
191	If you are shortlisted, the interview starts from your repository: you walk us through it, then change one rule live with your AI tool.
192
````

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
25	                          process after the first offer write, never starts the sweeper, and exits 0 if
26	                          releaseHold returns (the hold was already released). Compose never sets it.
27	  src/worker/             WorkerModule = DbModule + ConfigModule + ReleaseService + SweeperService
28	                          ReleaseService: releaseHold(holdId, hooks?) and the shared release steps
29	                          SweeperService: start() runs the 500 ms loop; onApplicationShutdown stops it and waits
30	                          for the in-flight transaction; also runs the idempotency key cleanup
31	apps/web/                 Next.js page; rewrites /api/* -> http://nginx (same origin, no CORS)
32	tests/                    Vitest integration tests T1-T5 + helpers (per-test event fixture)
33	load/                     load script
34	PLAN.md  DESIGN.md  README.md
35	```
36	
37	The API and the worker are the same compiled project and the same image; compose picks the entrypoint
38	(`node dist/main.js` or `node dist/worker.main.js`). The worker doesn't import RedisModule: Redis is only used by the rate limiter.
39	T2/T3 construct `ReleaseService` directly with a pg Pool (`new ReleaseService(pool)`), so the tests call the same code the
40	worker runs without starting a sweeper loop of their own.
41	
42	Tests and the load script run inside the `tools` container on the compose network. Only ports 8080 (nginx) and 3000 (web) are published.
43	Postgres and Redis get no host ports, which avoids the clash with whatever already uses 6379 on the host.
44	
45	## 2. Schema
46	
47	Migration `001_init.sql` is the reviewed schema with only its first comment line changed (it used to say "draft for PLAN.md"):
48	
49	```sql
50	-- Initial schema: events, waitlist entries, holds, bookings, seats, hold seats and idempotency keys. Creation order matters: each table references the ones above it.
51	
52	CREATE TABLE events (
53	  id         uuid PRIMARY KEY,
54	  name       varchar(200) NOT NULL,
55	  starts_at  timestamptz  NOT NULL,           -- UTC; seed: TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman' (= 17:00Z; without TIMESTAMP you get 23:00)
56	  timezone   varchar(64)  NOT NULL,           -- IANA, e.g. 'Asia/Amman'
57	  created_at timestamptz  NOT NULL DEFAULT now()
58	);
59	
60	CREATE TABLE waitlist_entries (
61	  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
62	  seq                  bigserial NOT NULL UNIQUE,   -- join order (allocation order, see PLAN.md note)
63	  event_id             uuid NOT NULL REFERENCES events(id),
64	  user_id              varchar(50) NOT NULL,
65	  section              char(1) NOT NULL CHECK (section IN ('A','B','C','D','E')),
66	  requested_seat_count smallint NOT NULL CHECK (requested_seat_count BETWEEN 1 AND 6),
67	  status               varchar(10) NOT NULL DEFAULT 'waiting'
68	                       CHECK (status IN ('waiting','offered','cancelled')),
69	  created_at           timestamptz NOT NULL DEFAULT now(),
70	  offered_at           timestamptz,
71	  cancelled_at         timestamptz,
72	  UNIQUE (event_id, id, user_id)                    -- target for the offer FK on holds
73	);
74	CREATE UNIQUE INDEX waitlist_one_waiting_per_section
75	  ON waitlist_entries (event_id, user_id, section) WHERE status = 'waiting';
76	CREATE INDEX waitlist_queue
77	  ON waitlist_entries (event_id, section, seq) WHERE status = 'waiting';
78	
79	CREATE TABLE holds (
80	  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
81	  event_id          uuid NOT NULL REFERENCES events(id),
82	  user_id           varchar(50) NOT NULL,
83	  status            varchar(10) NOT NULL DEFAULT 'active'
84	                    CHECK (status IN ('active','confirmed','expired','cancelled')),
85	  waitlist_entry_id uuid UNIQUE,                    -- R7: at most one offer per entry
86	  -- Both set from one clock_timestamp() at insert, not now() (transaction start):
87	  --   INSERT INTO holds (event_id, user_id, created_at, expires_at)
88	  --   SELECT $1, $2, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
89	  created_at        timestamptz NOT NULL,
90	  expires_at        timestamptz NOT NULL,
91	  released_at       timestamptz,                    -- set by the release transaction
92	  CHECK (expires_at = created_at + interval '10 minutes'),   -- R4 as a constraint
93	  UNIQUE (event_id, id),                            -- targets for same-event FKs
94	  UNIQUE (event_id, id, user_id),
95	  FOREIGN KEY (event_id, waitlist_entry_id, user_id)          -- offer belongs to the entry's event and user
96	    REFERENCES waitlist_entries (event_id, id, user_id)
97	);
98	CREATE UNIQUE INDEX holds_one_active_per_user
99	  ON holds (event_id, user_id) WHERE status = 'active';      -- R2
100	CREATE INDEX holds_to_expire  ON holds (expires_at) WHERE status = 'active';
101	CREATE INDEX holds_to_release ON holds (id)
102	  WHERE status IN ('expired','cancelled') AND released_at IS NULL;
103	
104	CREATE TABLE bookings (
105	  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
106	  event_id   uuid NOT NULL REFERENCES events(id),
107	  hold_id    uuid NOT NULL UNIQUE,                  -- a hold becomes at most one booking
108	  user_id    varchar(50) NOT NULL,
109	  created_at timestamptz NOT NULL DEFAULT now(),
110	  UNIQUE (event_id, id),
111	  FOREIGN KEY (event_id, hold_id, user_id)          -- same event and same user as the hold
112	    REFERENCES holds (event_id, id, user_id)
113	);
114	CREATE INDEX bookings_by_user ON bookings (event_id, user_id);
115	
116	CREATE TABLE seats (
117	  event_id           uuid     NOT NULL REFERENCES events(id),
118	  section            char(1)  NOT NULL CHECK (section IN ('A','B','C','D','E')),
119	  row_number         smallint NOT NULL CHECK (row_number BETWEEN 1 AND 10),
120	  seat_number        smallint NOT NULL CHECK (seat_number BETWEEN 1 AND 10),
121	  -- explicit ::text casts: a generated column needs an immutable expression, and text || smallint is only stable
122	  seat_id            text GENERATED ALWAYS AS
123	                     (section::text || '-' || row_number::text || '-' || seat_number::text) STORED,
124	  current_hold_id    uuid,
125	  current_booking_id uuid,
126	  updated_at         timestamptz NOT NULL DEFAULT now(),
127	  PRIMARY KEY (event_id, section, row_number, seat_number),
128	  UNIQUE (event_id, seat_id),
129	  CHECK (current_hold_id IS NULL OR current_booking_id IS NULL),             -- R1
130	  FOREIGN KEY (event_id, current_hold_id)    REFERENCES holds (event_id, id),    -- same event
131	  FOREIGN KEY (event_id, current_booking_id) REFERENCES bookings (event_id, id)
132	);
133	CREATE INDEX seats_by_hold    ON seats (current_hold_id)    WHERE current_hold_id IS NOT NULL;
134	CREATE INDEX seats_by_booking ON seats (current_booking_id) WHERE current_booking_id IS NOT NULL;
135	
136	CREATE TABLE hold_seats (
137	  hold_id  uuid NOT NULL,
138	  event_id uuid NOT NULL,
139	  seat_id  text NOT NULL,
140	  PRIMARY KEY (hold_id, seat_id),
141	  FOREIGN KEY (event_id, hold_id) REFERENCES holds (event_id, id),          -- same event
142	  FOREIGN KEY (event_id, seat_id) REFERENCES seats (event_id, seat_id)
143	);
144	CREATE INDEX hold_seats_by_seat ON hold_seats (event_id, seat_id);
145	
146	CREATE TABLE idempotency_keys (
147	  user_id         varchar(50)  NOT NULL,
148	  key             varchar(255) NOT NULL,
149	  request_hash    varchar(64)  NOT NULL,
150	  response_status smallint,                         -- NULL until the response is stored (savepoint flow)
151	  response_body   jsonb,
152	  created_at      timestamptz  NOT NULL DEFAULT now(),
153	  PRIMARY KEY (user_id, key)
154	);
155	CREATE INDEX idempotency_cleanup ON idempotency_keys (created_at);
156	-- Lookups treat rows older than 24 h as absent; the worker cleanup only reclaims space.
157	```
158	
159	### Review notes (the schema stays as is; these rules go into the code)
160	
161	I checked it on postgres:17-alpine. It applies cleanly; `seat_id` generates as `B-10-7`; the 10-minute CHECK passes when both values come from one `clock_timestamp()`; the offer FK rejects an offer to a different user than the entry's; the seed expression gives 17:00Z.
162	
163	1. **Compute `created_at` and `expires_at` in SQL only.** A JS `Date` has millisecond precision, Postgres has microseconds. I checked that a JS-derived value breaks the CHECK.
164	2. **Tests that "reach expiry" must shift both columns in one UPDATE**, otherwise the CHECK rejects it:
165	   `UPDATE holds SET created_at = t - interval '10 minutes', expires_at = t FROM (SELECT clock_timestamp() + $delay AS t) c WHERE id = $1`.
166	3. **Use the seat lock order key: the PK `(section, row_number, seat_number)`**, everywhere. Sorting `seat_id` as text would put `B-10-1` before `B-2-1`. That would still be consistent, but there must be exactly one order, and the PK is it.
167	4. **Lock rows with `FOR NO KEY UPDATE`, never `FOR UPDATE`.** Every FK check (hold_seats→seats, seats→holds, bookings→holds, holds→waitlist_entries) takes `FOR KEY SHARE` on the row it references. `FOR UPDATE` conflicts with that lock; `FOR NO KEY UPDATE` does not. Every update we make changes non-key columns only.
168	5. **`seats.updated_at` has no trigger.** Every seat UPDATE sets it to `clock_timestamp()` in code.
169	6. **Composite FKs are MATCH SIMPLE.** When `waitlist_entry_id` is NULL, the offer FK is not checked. That is intended for user holds.
170	7. **Nothing ties `seats.current_hold_id` to `hold_seats`.** That consistency is a code invariant: confirm asserts the row count, and the load script's consistency query checks it.
171	8. **The double-booking check is meaningful.** `bookings ⋈ hold_seats GROUP BY event_id, seat_id HAVING count(*) > 1` is not protected by any constraint, so it can actually find something.
172	9. **`idempotency_keys.created_at` defaults to `now()`.** The code always sets `clock_timestamp()` explicitly.
173	
174	## 3. Lock order (global)
175	
176	Every transaction acquires locks in this order, skipping the steps it doesn't need:
177	
178	0. **Idempotency key row**: the claim INSERT (§4.6) is the first statement of the API transactions that take a key. Only requests with the same user and key contend on it.
179	1. **Hold row(s)**: `SELECT ... FROM holds ... FOR NO KEY UPDATE`.
180	2. **Section advisory locks**: `pg_advisory_xact_lock(hashtext(event_id || ':' || section))`, in alphabetical section order. Only the worker takes these.
181	3. **Seat rows**: one `SELECT ... ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`, which locks every seat the transaction will touch, before any seat UPDATE.
182	4. **Waitlist entry rows**: `FOR NO KEY UPDATE`, in `seq` order. Only the worker and waitlist cancel take these.
183	5. **INSERT of new hold rows.** This takes the `holds_one_active_per_user` index entry.
184	
185	The rules that follow from this order:
186	
187	- **A seat UPDATE never comes before the sorted seat SELECT of the same transaction.**
188	  - The earlier design (update the released seats, then lock the free seats) deadlocks.
189	  - Scenario: create-hold holds B-1-1 and waits on B-9-1. The worker holds B-9-1 from its release UPDATE and waits on B-1-1.
190	- **A hold INSERT always comes after the seat locks.**
191	  - Otherwise create-hold for user U holds U's pending entry in the unique index and waits on a seat, while the worker holds that seat and waits on U's index entry to create U's offer.
192	- **Create-hold lazily expires the user's own old hold before it locks any seat.** That puts the hold row first, matching the order above.
193	
194	## 4. Transactions, step by step
195	
196	All transactions run at READ COMMITTED.
197	
198	### 4.1 Request pipeline (API), in order
199	
200	1. **X-User-Id:** a global guard, so it runs only on routes that exist; GET /health is exempt (Docker's healthcheck and graders call it without a user).
201	   - Node reads header values as latin1 and has already trimmed spaces at both ends. The guard decodes the bytes as UTF-8
202	     (`TextDecoder` with `fatal: true, ignoreBOM: true`, so a leading BOM is kept); if they are not valid UTF-8, the raw latin1 value is kept.
203	   - The decoded value must be 1–50 code points, otherwise 400 INVALID_REQUEST. Not counted toward R8.
204	   - The guard puts the decoded value on the request; controllers read it with `@UserId()`, never from the raw header.
205	2. **Idempotency lookup** (POST /holds and POST /holds/:id/confirm, only when an Idempotency-Key is present): the read-only lookup in §4.6. It either replays the stored response, returns 422, or lets the request continue.
206	3. **Rate limiter** (POST /holds only, §4.7). Every hold request that gets here counts, including ones that later end in 400. A replay never gets here.
207	4. **Request validation:**
208	   - eventId exists, else 404 EVENT_NOT_FOUND.
209	   - seatIds: 1–6 items, no duplicates, each matching `^[A-E]-(10|[1-9])-(10|[1-9])$`, else 400.
210	   - holdId is a uuid, else 404.
211	   - Idempotency-Key, if present, is 1–255 characters, else 400. An over-long key simply isn't found by the lookup in step 2.
212	   - No 400 is ever stored under an idempotency key.
213	   - A malformed JSON body is rejected by Nest's body parser before step 1, so it doesn't count toward R8.
214	5. **Business transaction**, which includes the idempotency claim when a key is present.
215	
216	### 4.2 Create hold — `POST /events/:eventId/holds`
217	
218	```
219	BEGIN
220	  [key] claim idempotency row (§4.6); SAVEPOINT biz
221	  1. UPDATE holds SET status='expired'
222	       WHERE event_id=$e AND user_id=$u AND status='active' AND expires_at <= clock_timestamp()
223	     -- lazy expiry of the user's own dead hold; locks that hold row before any seat
224	  2. SELECT 1 FROM holds WHERE event_id=$e AND user_id=$u AND status='active'
225	     -> found: 409 ACTIVE_HOLD_EXISTS
226	  3. SELECT seat_id, current_hold_id, current_booking_id FROM seats
227	       WHERE event_id=$e AND seat_id = ANY($ids)
228	       ORDER BY section, row_number, seat_number FOR NO KEY UPDATE
229	     -> any row with current_hold_id or current_booking_id set:
230	        409 SEAT_UNAVAILABLE, "unavailable" = every such seat
231	        (a seat bound to a dead, unreleased hold counts as unavailable: it belongs to the waitlist first)
232	  4. INSERT INTO holds (event_id, user_id, created_at, expires_at)
233	       SELECT $e, $u, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
234	       RETURNING id, expires_at
235	     -> 23505 on holds_one_active_per_user: 409 ACTIVE_HOLD_EXISTS (step 2 raced)
236	  5. INSERT INTO hold_seats (hold_id, event_id, seat_id) ...one row per seat
237	  6. UPDATE seats SET current_hold_id=$h, updated_at=clock_timestamp()
238	       WHERE event_id=$e AND seat_id = ANY($ids)          -- assert rowcount = n
239	  [key] store response (success, or the 409 after ROLLBACK TO SAVEPOINT biz)
240	COMMIT -> 201 { holdId, seatIds, status: "active", expiresAt }
241	```
242	
243	Without a key, a business error is a plain ROLLBACK.
244	
245	### 4.3 Confirm — `POST /holds/:holdId/confirm`
246	
247	```
248	BEGIN
249	  [key] claim; SAVEPOINT biz
250	  1. SELECT user_id, status FROM holds WHERE id=$h FOR NO KEY UPDATE
251	     -> missing or user_id <> $u: 404 HOLD_NOT_FOUND
252	     -> status 'expired': 409 HOLD_EXPIRED
253	     -> status 'confirmed' or 'cancelled': 409 HOLD_NOT_ACTIVE
254	  2. UPDATE holds SET status='confirmed'
255	       WHERE id=$h AND status='active' AND expires_at > clock_timestamp()
256	     -> 0 rows: 409 HOLD_EXPIRED
257	  3. INSERT INTO bookings (event_id, hold_id, user_id) RETURNING id
258	  4. UPDATE seats SET current_booking_id=$b, current_hold_id=NULL, updated_at=clock_timestamp()
259	       WHERE event_id=$e AND current_hold_id=$h
260	     -> rowcount <> count(hold_seats of $h): throw (500, full rollback; an invariant broke)
261	  [key] store response
262	COMMIT -> 200 { bookingId, seatIds }
263	```
264	
265	**The expiry decision is made in the step-2 UPDATE, a separate statement that runs after the lock is held.** This means `clock_timestamp()` is read after any lock wait, not before it. The lock serializes confirm against the worker on the same hold row: whichever transaction locks the row first wins, and the other one sees the winner's committed status.
266	
267	### 4.4 Cancel — `DELETE /holds/:holdId`
268	
269	```
270	BEGIN
271	  1. SELECT user_id FROM holds WHERE id=$h FOR NO KEY UPDATE
272	     -> missing or not mine: 404 HOLD_NOT_FOUND
273	  2. UPDATE holds SET status='cancelled'
274	       WHERE id=$h AND status='active' AND expires_at > clock_timestamp()
275	     -> 0 rows: 409 HOLD_NOT_ACTIVE (already confirmed, cancelled, expired, or past expiry)
276	COMMIT -> 204
277	```
278	
279	Seats are not touched. This is how the R6/R7 conflict is resolved: the hold ends at once, and the worker releases the seats, waitlist first, within one poll interval of 500 ms. Until then the seats show as "held".
280	
281	### 4.5 Worker: release + offer (one transaction per hold)
282	
283	**Sweeper loop**, running in each of the 2 worker processes:
284	
285	```
286	loop:
287	  BEGIN
288	  SELECT id FROM holds
289	    WHERE ((status='active' AND expires_at <= clock_timestamp())
290	        OR (status IN ('expired','cancelled') AND released_at IS NULL))
291	      AND id <> ALL($poisoned)
292	    ORDER BY (status <> 'cancelled'), expires_at LIMIT 1   -- cancelled first: they don't queue behind overdue expiries
293	    FOR NO KEY UPDATE SKIP LOCKED
294	  none -> COMMIT, sleep 500 ms
295	  else -> releaseSteps(id); COMMIT
296	  error -> ROLLBACK; attempts[id]++; on the 3rd failure add id to $poisoned and log an error
297	```
298	
299	**Poison rows:** attempts are counted in memory, per worker process. Excluding a poisoned id from the claim stops it from being picked first forever. There is no counter table.
300	
301	**`ReleaseService.releaseHold(holdId, hooks?)`** is used by T2, T3 and the worker's fault mode. It runs the same steps in its own transaction, but claims the hold by id with a blocking lock instead of `SKIP LOCKED`.
302	
303	**`releaseSteps`**, run with the hold row already locked:
304	
305	```
306	1. UPDATE holds SET status='expired'
307	     WHERE id=$h AND status='active' AND expires_at <= clock_timestamp()
308	   SELECT status, released_at FROM holds WHERE id=$h
309	   -> status 'active' (not due) or 'confirmed', or released_at set: no-op, return
310	2. sections = SELECT DISTINCT s.section FROM hold_seats hs JOIN seats s USING (event_id, seat_id)
311	              WHERE hs.hold_id=$h ORDER BY 1
312	3. pg_advisory_xact_lock per section, in order
313	   -- Serializes two releases in the same section. Without it, the second worker's seat SELECT
314	   -- could start before the first commits, miss the seats the first returned to sale, and
315	   -- under-count what fits. The second release must see the first one's result.
316	4. SELECT ... FROM seats
317	     WHERE event_id=$e AND section = ANY($sections)
318	       AND (current_hold_id=$h OR (current_hold_id IS NULL AND current_booking_id IS NULL))
319	     ORDER BY section, row_number, seat_number FOR NO KEY UPDATE
320	   -- ONE sorted lock over the released seats and the free seats, before any seat write
321	5. UPDATE seats SET current_hold_id=NULL, updated_at=clock_timestamp()
322	     WHERE event_id=$e AND current_hold_id=$h
323	6. for each section s (in order):
324	     free = locked seats in s that are now free (in memory)
325	     SELECT id, user_id, requested_seat_count FROM waitlist_entries
326	       WHERE event_id=$e AND section=s AND status='waiting'
327	       ORDER BY seq FOR NO KEY UPDATE                       -- serializes against waitlist cancel
328	     for each entry, in seq order:
329	       if count > |free|: skip (a later, smaller entry may still fit)
330	       seats = lowest row that has `count` consecutive free seat numbers (lowest numbers first),
331	               else the first `count` free seats in lock order
332	       SAVEPOINT offer
333	         INSERT holds (event_id, user_id, waitlist_entry_id, created_at, expires_at)  -- clock_timestamp() pattern
334	           -> 23505 on holds_one_active_per_user: ROLLBACK TO SAVEPOINT offer; skip (entry stays waiting)
335	         INSERT hold_seats ...
336	         UPDATE seats SET current_hold_id=$offer, updated_at=clock_timestamp() WHERE ...
337	         UPDATE waitlist_entries SET status='offered', offered_at=clock_timestamp() WHERE id=$entry
338	       RELEASE SAVEPOINT offer
339	       hooks.afterFirstOffer?.()        -- T3: throws (throw variant) or SIGKILLs the process (kill variant), before commit
340	       free -= seats
341	7. UPDATE holds SET released_at=clock_timestamp() WHERE id=$h
342	```
343	
344	Any seats still free at commit are back on sale.
345	
346	**Why each piece happens exactly once:**
347	
348	- Everything above is one transaction, so a throw or a crash at any line rolls all of it back.
349	- `released_at` is the guard: a second run on the same hold is a no-op.
350	- `UNIQUE(holds.waitlist_entry_id)` stops a second offer to the same entry, even if the code is wrong.
351	- The single seat column stops a seat from going to two entries.
352	- Delivery is at least once (the sweeper picks up anything left behind). The effects happen exactly once.
353	
354	**Postgres setting:** `idle_in_transaction_session_timeout=30s`. Without it, a worker that hangs mid-transaction, instead of dying, keeps the hold row locked, `SKIP LOCKED` skips the row, and its seats stay held until TCP gives up on the connection.
355	
356	**Other worker duty:** every 10 minutes, `DELETE FROM idempotency_keys WHERE created_at < clock_timestamp() - interval '24 hours'`. Both workers may run it; that's harmless.
357	
358	### 4.6 Idempotency (POST /holds, POST /holds/:id/confirm)
359	
360	- **Hash:** `request_hash = sha256(method + ' ' + path-with-ids + '\n' + canonicalJSON(body))`.
361	  - canonicalJSON sorts object keys and keeps arrays as sent, so seat order matters.
362	  - A missing body counts as `{}`.
363	- **Lookup (read-only, before the limiter, outside any transaction):**
364	  `SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE user_id=$u AND key=$k AND created_at > clock_timestamp() - interval '24 hours'`
365	  - same hash: replay the stored status and body (no rate limit, no business logic).
366	  - different hash: 422 IDEMPOTENCY_KEY_REUSED.
367	  - not found (keys older than 24 h count as absent): continue.
368	- **Claim, the first statement of the business transaction:**
369	  ```
370	  INSERT INTO idempotency_keys (user_id, key, request_hash, created_at)
371	  VALUES ($u, $k, $hash, clock_timestamp())
372	  ON CONFLICT (user_id, key) DO UPDATE
373	    SET request_hash=EXCLUDED.request_hash, response_status=NULL, response_body=NULL, created_at=EXCLUDED.created_at
374	    WHERE idempotency_keys.created_at <= clock_timestamp() - interval '24 hours'
375	  RETURNING 1
376	  ```
377	
378	  - No row returned means a concurrent request with the same key committed first; this INSERT waited on its lock. ROLLBACK, run the lookup again, then replay or return 422.
379	- **`SAVEPOINT biz`, then the business steps:**
380	  - success: `UPDATE idempotency_keys SET response_status, response_body`.
381	  - domain error (404/409): `ROLLBACK TO SAVEPOINT biz`, then store the error response the same way.
382	  - unexpected error (500): full ROLLBACK, nothing stored, so a retry with the same key executes again.
383	- **"Identical"** means the same status code and the same body. The `X-Instance` header may differ between the two responses.
384	
385	### 4.7 Rate limiter (POST /holds)
386	
387	- **Key:** `rl:hold:{userId}`. A Lua script (atomic in Redis) runs:
388	  1. `TIME` → `now_ms`.
389	  2. `ZREMRANGEBYSCORE key -inf (now_ms - 60000)`.
390	  3. `n = ZCARD key`.
391	  4. If `n < 10`: `ZADD key now_ms "{now_ms}:{requestUuid}"` (a unique member, so same-millisecond requests aren't merged), `PEXPIRE key 60000`, and allow.
392	  5. Otherwise: `oldest = ZRANGE key 0 0 WITHSCORES`, `retryAfter = max(1, ceil((oldest + 60000 - now_ms) / 1000))`, and answer 429 RATE_LIMITED with `Retry-After`.
393	- 429s are not added to the window.
394	- **Redis down:** 503 on POST /holds (fail closed). This is assumption A21 below.
395	
396	### 4.8 Waitlist and reads
397	
398	- **Join:**
399	  - `INSERT waitlist_entries`; 23505 → 409 ALREADY_ON_WAITLIST.
400	  - Section must be A–E and count 1–6, else 400.
401	  - Position = `count(*)` of waiting entries in the section with `seq <= mine`.
402	  - Joining does not trigger matching.
403	- **Cancel:**
404	  - `UPDATE waitlist_entries SET status='cancelled', cancelled_at=clock_timestamp() WHERE id=$id AND user_id=$u AND status <> 'cancelled'`.
405	  - Not mine or missing → 404; otherwise 204. An already-cancelled entry also returns 204.
406	  - The UPDATE's row lock serializes it against the worker's entry lock.
407	- **Seats:** `held` if `current_hold_id` is set, `booked` if `current_booking_id` is set, `mine` if the current hold is mine, active and not past expiry, otherwise `free`.
408	- **GET /me:**
409	  - activeHold = `status='active' AND expires_at > clock_timestamp()`; `fromWaitlist = waitlist_entry_id IS NOT NULL`.
410	  - bookings = `{ bookingId, seatIds, createdAt }`.
411	  - waitlist = all of my entries; `position` is null unless the entry is waiting.
412	- **GET /events** (added): lists events, so the page finds the seeded fixed-UUID event.
413	- **GET /health:** pings Postgres and Redis and returns 200 with both statuses. Every response carries `X-Instance`.
414	
415	## 5. Rule -> mechanism -> test
416	
417	| Rule                        | Mechanism                                                                                                      | Proof                                                      |
418	| --------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
419	| R1 one owner per seat       | one `current_hold_id` column, `CHECK (hold XOR booking)`, sorted `FOR NO KEY UPDATE` on seats                  | T1; load script DB check                                   |
420	| R2 one active hold per user | `holds_one_active_per_user` partial unique index + lazy expiry in create-hold                                  | T4 (the 9 non-429s after the first get ACTIVE_HOLD_EXISTS) |
421	| R3 all or nothing           | lock all requested seats, check all, roll back, list every unavailable seat                                    | T1 (asserts the `unavailable` list)                        |
422	| R4 10 min, DB clock         | one `clock_timestamp()` for both columns + CHECK constraint                                                    | constraint itself; T5 checks `expiresAt`                   |
423	| R5 confirm vs expiry        | both lock the hold row; decision in a conditional UPDATE using `clock_timestamp()` after the lock              | T2 (50 runs, logs the confirm/expire split)                |
424	| R6 cancel                   | hold cancelled at once; worker releases                                                                        | T3 setup uses cancel                                       |
425	| R7 waitlist offers          | release + offer in one transaction; advisory lock per section; entry locks; adjacency picker                   | T3                                                         |
426	| R8 10/min across instances  | Redis Lua sliding window, Redis `TIME`                                                                         | T4                                                         |
427	| R9 idempotency              | Postgres key row claimed in the business transaction + savepoint; read-only replay before the limiter          | T5 (sequential and concurrent)                             |
428	| R10 2 workers, exactly once | 2 worker containers, `SKIP LOCKED` claim, single transaction, `released_at` guard, `UNIQUE(waitlist_entry_id)` | T3 (throw and SIGKILL variants), T2 (compose workers race too) |
429	
430	### Test notes
431	
432	- Every run generates a random suffix that is appended to every user id and idempotency key (user ids stay within 50 characters). Reruns within 60 s (rate limit) or 24 h (keys) therefore don't collide. The load script does the same.
433	- Each test file creates its own event and 500 seats by direct SQL. Business actions go through http://nginx. The DB is used only for setup, assertions and in-process worker calls.
434	- **T1:** 200 distinct users, `Promise.all` through nginx. Asserts exactly one 201 and 199 × 409 SEAT_UNAVAILABLE, and that both `X-Instance` values were seen.
435	- **T2:**
436	  - For each of 50 runs:
437	    - Create a hold.
438	    - Set its expiry to a random offset between -50 ms and +50 ms from now, shifting both timestamps in one UPDATE.
439	    - Immediately fire the HTTP confirm and `ReleaseService.releaseHold(id)` in the test process, at the same time. The compose workers race too.
440	  - **Past half (offset < 0):** the brief's literal case. Confirm must always get 409 HOLD_EXPIRED, and the seats must end up released.
441	  - **Future half (offset ≥ 0):** the real race. A release that isn't due yet is a no-op, and the compose workers expire the hold later if confirm loses.
442	  - After things settle, each run must end in exactly one of:
443	    - confirmed + booking + all its seats on `current_booking_id`;
444	    - expired + `released_at` + no booking + no seat pointing at the hold.
445	  - Print the confirm/expire split for each half. If the future half is 100% one way, the test isn't racing anything.
446	- **T3 setup (both variants):** section B full except for a user hold on 4 seats; waitlist entries w1(2), w2(2), w3(3); then cancel the hold.
447	- **Invariants (both variants):**
448	  - each seat appears in at most one active hold;
449	  - every entry has at most one offer hold;
450	  - w1 and w2 are offered, w3 is still waiting;
451	  - the seats are consistent with hold_seats;
452	  - the hold has `released_at` set.
453	- **T3, throw variant:**
454	  - Immediately after the cancel, call `releaseHold(id, { afterFirstOffer: throw })` in the test process. Assert the hook fired.
455	  - Call `releaseHold(id)` again: this is the restart. Then check the invariants.
456	- **T3, SIGKILL variant:**
457	  - Immediately after the cancel, spawn `node dist/worker.main.js` with `FAULT_KILL_HOLD_ID=<id>`.
458	  - Assert the child exited with signal SIGKILL. That proves it died after the first offer write and before commit.
459	  - Then wait (up to 5 s) for the compose workers to complete the release, and check the invariants.
460	- **If a compose worker got there first** (the hook didn't fire, or the child exited 0 because the hold was already released), repeat the scenario, up to 5×. This applies to both variants.
461	- **T4:**
462	  - 15 requests from one user via nginx, concurrently.
463	  - Exactly 10 non-429s and 5 × 429 with `Retry-After` between 1 and 60.
464	  - Both instances seen.
465	- **T5:**
466	  - The same body and key, sent twice sequentially, then twice concurrently with a new key.
467	  - Identical status and body, and exactly one hold row in the DB.
468	
469	### Load script
470	
471	- 1,000 users start at random offsets within 10 s.
472	- Each user: GET seats → pick 1–4 random free seats → hold → confirm on 201.
473	- It prints:
474	  - seats booked;
475	  - double bookings, from the DB: `bookings ⋈ hold_seats` grouped by seat with count > 1, plus seats whose `current_booking_id` disagrees with hold_seats;
476	  - failures by error code;
477	  - p95 latency;
478	  - total time.
479	- It uses its own fresh event, so it can be re-run.
480	
481	## 6. Compose services and startup order
482	
483	| Service          | Image / command                                                                            | Depends on                                                  | Host port |
484	| ---------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | --------- |
485	| postgres         | postgres:17-alpine, `-c idle_in_transaction_session_timeout=30s`; healthcheck `pg_isready` | —                                                           | none      |
486	| redis            | redis:7-alpine; healthcheck `redis-cli ping`                                               | —                                                           | none      |
487	| migrate          | backend: `node-pg-migrate up`, then `node dist/seed.js` (idempotent, fixed event UUID); exits 0 | postgres healthy                                            | none      |
488	| api1, api2       | backend: `node dist/main.js`, `INSTANCE_ID=api1/api2`, pg pool 20; healthcheck `/health`   | migrate completed, redis healthy                            | none      |
489	| worker1, worker2 | backend: `node dist/worker.main.js` (Nest application context, no HTTP), `INSTANCE_ID=worker1/worker2`, pg pool 5; no healthcheck (no port) | migrate completed | none |
490	| nginx            | nginx:1.31-alpine, round robin (shared `zone`), keepalive (`keepalive_timeout 4s`, below Node's 5 s); upstreams re-resolved through Docker DNS (`resolver 127.0.0.11`, `server ... resolve`) so a recreated API container's new IP is picked up; default `proxy_next_upstream` (does not retry POSTs) | api1 + api2 healthy                                         | 8080      |
491	| web              | web image: `next start`, rewrites `/api/*` → `http://nginx/*`                              | nginx                                                       | 3000      |
492	| tools            | backend, profile `tools`: runs Vitest or the load script                                   | — (checks `/health` first, fails fast with a clear message) | none      |
493	
494	Startup order: postgres + redis → migrate → api ×2 + worker ×2 → nginx → web.
495	
496	Restart policy: every long-running service (postgres, redis, api1, api2, worker1, worker2, nginx, web) has `restart: unless-stopped`, so the whole stack comes back after a Docker restart. migrate (one-shot) and tools have none.
497	
498	Connection budget: 2×20 (api) + 2×5 (worker) + about 20 (tools) is under Postgres's default of 100 connections.
499	
500	`npm test` = `docker compose run --rm --build tools npm run test -w tests`. `npm run load` = `docker compose run --rm tools npm run load -w load`.
501	
502	## 7. Build order
503	
504	Each step ends with output shown to you, and you commit it.
505	
506	1. **Skeleton.**
507	   - Workspaces, Dockerfile, compose with every service.
508	   - nginx, migration 001 + seed, `/health` + `X-Instance`, a `worker.main.ts` stub (WorkerModule context whose sweeper only logs), a placeholder web page.
509	   - The `tools` service, with a smoke test that sees both instances.
510	   - Verified from clean: `docker compose down -v && docker compose up`.
511	2. **Reads:** GET /events, /events/:id, /events/:id/seats; the error format; the X-User-Id guard.
512	3. **Create hold**, then T1.
513	4. **Confirm, cancel, and the worker release** (no waitlist yet), then T2.
514	5. **Rate limiter**, then T4. Then **idempotency** (lookup before the limiter), then T5.
515	   - `ApiError` carries no headers yet, and `HttpErrorFilter` turns any 5xx that is not an `ApiError` into 500 INTERNAL_ERROR.
516	     Let the filter set headers from the error, and throw the 429 (with `Retry-After`) and the 503 (Redis down, A21) as `ApiError`.
517	6. **Waitlist** join/cancel, GET /me, offers inside the release transaction, then T3: the throw variant, then the SIGKILL variant.
518	7. **Load script.** I'll ask before the first full run.
519	8. **Web page, time-boxed to 2 hours**, built in this priority order:
520	   1. seat grid with 1 s polling (plus the name field and the event time it needs);
521	   2. hold/confirm/cancel with the countdown;
522	   3. error messages for every code (including the 429 wait);
523	   4. the waitlist and the offer notice (plus the bookings list);
524	   5. EN/AR with RTL.
525	   Notes for the page:
526	   - It loads the event by the seeded id, kept as a constant in the page, never "the first event": GET /events grows with every test run.
527	   - It sends the name as X-User-Id encoded as its UTF-8 bytes in a latin1 string (`fetch` refuses other header values);
528	     the API's X-User-Id guard decodes it back.
529	   - It copes with non-JSON error bodies: nginx answers malformed URLs, 502 and 504 with HTML.
530	   Whatever doesn't fit in the 2 hours goes into the README's "skipped" section.
531	9. **DESIGN.md and README.**
532	   - "Where the AI was wrong" is kept up to date from step 1. Entries so far:
533	     - `AT TIME ZONE` without the `TIMESTAMP` keyword: you caught it by running it.
534	     - The worker's lock order deadlock: you caught it by reasoning about the lock order.
535	   - NOTIFY goes in DESIGN.md as a later improvement.
536	   - The README documents A27: a section can have free seats and waiting entries at the same time.
537	
538	## 8. Assumptions (go into the README)
539	
540	| #   | Assumption                                                                                                                                                         |
541	| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
542	| A1  | R6/R7 conflict: a cancel ends the hold at once; a worker releases the seats, waitlist first, within the 500 ms poll. Until then they show as "held".               |
543	| A2  | R4: a hold is logically dead at `expires_at` (confirm is rejected from that instant); the seats are physically released within one poll interval.                  |
544	| A3  | A seat bound to a dead hold that hasn't been released yet is not free to the public. It goes to the waitlist first.                                                |
545	| A4  | On release, the worker loops over waiting entries in join order and skips any that don't fit. Large groups can be starved; this follows from the brief's own rule. |
546	| A5  | "Fits the free seats" means all free seats in the section, not only the released ones.                                                                             |
547	| A6  | A waitlisted user who has an active hold (including one past expiry that hasn't been processed yet) is skipped and stays waiting.                                  |
548	| A7  | An entry stays `offered` after its offer expires or is confirmed; it gets no second offer. The user may join again.                                                |
549	| A8  | T4 "accepted" means "not 429": 10 non-429 responses and 5 × 429.                                                                                                   |
550	| A9  | Every POST /holds that passes the X-User-Id check counts toward R8, including ones that end in 400 or 409. Two exceptions: idempotent replays (answered before the limiter) and 429s (not added to the window). A malformed JSON body is rejected by the body parser before the X-User-Id check, so it doesn't count either. |
551	| A10 | 404/409 responses are stored and replayed under an idempotency key for 24 h; 400s, 429s and 500s are not stored.                                                   |
552	| A11 | An idempotency key is scoped to the user; the fingerprint includes the method and path. The 24 h runs from the first request; older keys count as absent.          |
553	| A12 | Confirming or cancelling someone else's hold → 404. Cancelling someone else's waitlist entry → 404. Cancelling an already-cancelled entry → 204.                   |
554	| A13 | X-User-Id is decoded from latin1 bytes to UTF-8 (the raw value is kept when the bytes are not valid UTF-8; a leading BOM is kept), after Node has trimmed spaces at both ends. Missing, empty, or over 50 code points of the decoded value → 400 INVALID_REQUEST. |
555	| A14 | Unknown eventId → 404 EVENT_NOT_FOUND (a new code).                                                                                                                |
556	| A15 | `bookings` in GET /me is `[{ bookingId, seatIds, createdAt }]`.                                                                                                    |
557	| A16 | The seed uses the fixed event id `00000000-0000-4000-8000-000000000001`; the page uses it as a constant. GET /events is added to list events. |
558	| A17 | Waitlist position is 1-based among waiting entries in that section, by join order; null once offered or cancelled.                                                 |
559	| A18 | Load script: 1,000 users start at random offsets within 10 s, on a fresh event each run.                                                                           |
560	| A19 | Cancelling a hold that is past expiry but not yet processed → 409 HOLD_NOT_ACTIVE.                                                                                 |
561	| A20 | A hold may span sections. On release, each affected section is matched separately, in alphabetical order.                                                          |
562	| A21 | Redis unavailable → POST /holds returns 503 (fail closed, because R8 is graded); other endpoints keep working.                            |
563	| A22 | Two concurrent first-time requests with the same key both pass the limiter (2 slots used); only one executes.                                                      |
564	| A23 | "Identical responses" means the same status and body; `X-Instance` may differ.                                                                                     |
565	| A24 | Offer seats: the lowest row with enough consecutive seat numbers, lowest numbers first; otherwise the first free seats in (section, row, number) order.            |
566	| A25 | Poison holds: skipped after 3 failed attempts per worker process (so up to 6 in total), logged as errors; the count resets on restart.                             |
567	| A26 | Seat ids in the hold response follow the request order.                                                                                                            |
568	| A27 | Joining a waitlist does not trigger matching; matching runs only when seats are released. A section can therefore have free seats and waiting entries at the same time, until the next release in that section. Also documented in the README. |
569	| A28 | GET /health always answers 200, reports each connection (Postgres, Redis) in the body, and needs no X-User-Id. |
570	| A29 | A29 merged into A16. |
571	| A30 | Required env vars, checked at startup: INSTANCE_ID, DATABASE_URL and PG_POOL_SIZE for every process; REDIS_URL only for the API (the worker doesn't load RedisModule). |
572	| A31 | The X-User-Id check runs only on routes that exist: an unknown route is 404 even without the header. |
573	| A32 | Errors Nest raises itself use the same format with these codes: 404 → NOT_FOUND (unknown route), any other 4xx → INVALID_REQUEST (malformed JSON; a 413 body too large), anything else → 500 INTERNAL_ERROR. |
574	| A33 | An event id that is not a UUID → 404 EVENT_NOT_FOUND, never 400. |
575	| A34 | An event's `sections` come from its seats in the database, not from a fixed list. |
576	| A35 | Two X-User-Id headers are merged by Node into "a, b" and accepted as that one user id. |
577	| A36 | The same name sent as UTF-8 or as latin1 bytes is the same user ("José" either way). A name that mixes valid UTF-8 with an invalid byte is kept whole as raw latin1, so its non-ASCII part looks garbled. |
578	| A37 | The page sends the name as its UTF-8 bytes in a latin1 string, because `fetch` refuses other header values. |
579	| A38 | nginx's own errors (malformed URL, 502, 504) are HTML from nginx, not the JSON error format. |
580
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
 tests/reads.test.ts                        | 222 +++++++++++++++++++++++++++++
 11 files changed, 449 insertions(+), 4 deletions(-)
5414a3b docs: step 1 build session transcript
 ai-session/02-build-step-1-full.md | 2429 ++++++++++++++++++++++++++++++++++++
 ai-session/02-build-step-1.md      | 1247 ++++++++++++++++++
 2 files changed, 3676 insertions(+)
cd4ca83 feat: compose stack, migrations and seed, health check, worker stub
 .claude/rules/database.md                  |    2 +-
 .claude/rules/testing.md                   |    5 +-
 .dockerignore                              |    7 +
 .gitignore                                 |    4 +
 Dockerfile                                 |   20 +
 PLAN.md                                    |   12 +-
 README.md                                  |   20 +
 apps/backend/migrations/001_init.sql       |  107 +
 apps/backend/package.json                  |   23 +
 apps/backend/src/app.module.ts             |   11 +
 apps/backend/src/config/config.module.ts   |   25 +
 apps/backend/src/db/db.module.ts           |   31 +
 apps/backend/src/health.controller.ts      |   27 +
 apps/backend/src/main.ts                   |   18 +
 apps/backend/src/redis.module.ts           |   22 +
 apps/backend/src/seed-event.ts             |    2 +
 apps/backend/src/seed.ts                   |   32 +
 apps/backend/src/worker.main.ts            |   12 +
 apps/backend/src/worker/sweeper.service.ts |   23 +
 apps/backend/src/worker/worker.module.ts   |   10 +
 apps/backend/tsconfig.json                 |   15 +
 apps/web/app/layout.tsx                    |   11 +
 apps/web/app/page.tsx                      |    8 +
 apps/web/next.config.mjs                   |    7 +
 apps/web/package.json                      |   19 +
 apps/web/tsconfig.json                     |   31 +
 docker-compose.yml                         |   87 +
 nginx/nginx.conf                           |   21 +
 package-lock.json                          | 4474 ++++++++++++++++++++++++++++
 package.json                               |   17 +
 tests/global-setup.ts                      |   10 +
 tests/helpers.ts                           |    1 +
 tests/package.json                         |   11 +
 tests/smoke.test.ts                        |   13 +
 tests/vitest.config.ts                     |    5 +
 35 files changed, 5135 insertions(+), 8 deletions(-)
782c894 chore: Claude project rules, Prettier config, planning transcript
 .claude/commands/.gitkeep      |    0
 .claude/rules/database.md      |   14 +
 .claude/rules/testing.md       |   12 +
 .claude/settings.json          |   25 +
 .claude/skills/.gitkeep        |    0
 .gitignore                     |    2 +
 .prettierignore                |    6 +
 .prettierrc                    |    5 +
 CLAUDE.md                      |   10 +-
 ai-session/01-planning-full.md | 2020 ++++++++++++++++++++++++++++++++++++++++
 ai-session/01-planning.md      |  725 ++++++++++++++
 11 files changed, 2814 insertions(+), 5 deletions(-)
00adb4e docs: design plan and working rules
 .gitignore |   1 +
 CLAUDE.md  |  12 ++
 PLAN.md    | 555 +++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
 3 files changed, 568 insertions(+)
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
    "format:check": "prettier --check ."
  },
  "devDependencies": {
    "prettier": "^3.10.3"
  }
}
dist/
migrations/
node_modules/
src/
.next/
app/
node_modules/
package.json  530B
tsconfig.json  315B
next-env.d.ts  288B
next.config.mjs  248B
package.json  363B
tsconfig.json  623B
global-setup.ts  313B
helpers.ts  1.2K
package.json  178B
reads.test.ts  8.7K
smoke.test.ts  583B
vitest.config.ts  127B
... (3 filtered)
[+3 hidden: rtk recall 94605508b857]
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
{
  "permissions": {
    "deny": [
      "Read(./ai-session/**)",
      "Edit(./ai-session/**)",
      "Bash(git commit:*)",
      "Bash(git push:*)",
      "Bash(git merge:*)",
      "Bash(git rebase:*)",
      "Bash(git reset:*)",
      "Bash(git restore:*)",
      "Bash(git checkout:*)",
      "Bash(git switch:*)",
      "Bash(git branch:*)",
      "Bash(git clean:*)",
      "Bash(git stash:*)",
      "Bash(git cherry-pick:*)",
      "Bash(git revert:*)",
      "Bash(git rm:*)",
      "Bash(git tag:*)",
      "Bash(gh pr:*)",
      "Bash(gh repo:*)"
    ]
  }
}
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
    "reflect-metadata": "^0.2.2",
    "rxjs": "^7.8.2"
  },
  "devDependencies": {
    "@types/node": "^22.20.8",
    "@types/pg": "^8.23.1",
    "typescript": "^7.0.2"
  }
}
=== apps/backend/tsconfig.json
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
=== apps/web/package.json
{
  "name": "web",
  "private": true,
  "scripts": {
    "build": "next build",
    "start": "next start"
  },
  "dependencies": {
    "next": "^16.5.2",
    "react": "^19.3.1",
    "react-dom": "^19.3.1"
  },
  "devDependencies": {
    "@types/node": "^22.20.8",
    "@types/react": "^19.3.4",
    "@types/react-dom": "^19.3.0",
    "typescript": "^7.0.2"
  }
}
=== apps/web/tsconfig.json
{
  "compilerOptions": {
    "target": "ES2017",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "incremental": true,
    "module": "esnext",
    "esModuleInterop": true,
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "react-jsx",
    "plugins": [
      {
        "name": "next"
      }
    ]
  },
  "include": [
    "next-env.d.ts",
    ".next/types/**/*.ts",
    ".next/dev/types/**/*.ts",
    "**/*.mts",
    "**/*.ts",
    "**/*.tsx"
  ],
  "exclude": ["node_modules"]
}
=== tests/package.json
{
  "name": "tests",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest run"
  },
  "devDependencies": {
    "pg": "^8.23.1",
    "vitest": "^5.1.2"
  }
}
=== tests/vitest.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { globalSetup: './global-setup.ts' },
});
=== tests/global-setup.ts
import { API_URL } from './helpers';

// Fail fast with a clear message when the compose stack is not running.
export default async function setup() {
  try {
    await fetch(`${API_URL}/health`);
  } catch {
    throw new Error(`API not reachable at ${API_URL}. Start the stack first: docker compose up`);
  }
}
=== tests/helpers.ts
import { randomUUID } from 'node:crypto';
import pg from 'pg';

export const API_URL = process.env.API_URL ?? 'http://nginx';

// Appended to every user id so reruns never collide (rate limit window, idempotency keys).
export const RUN = randomUUID().slice(0, 8);

export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 20 });

// Each test file gets its own event with the 500 seats (A-E, rows 1-10, seats 1-10).
export async function createEvent(name = 'Test event'): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO events (id, name, starts_at, timezone)
     VALUES ($1, $2, TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman', 'Asia/Amman')`,
    [id, name],
  );
  await db.query(
    `INSERT INTO seats (event_id, section, row_number, seat_number)
     SELECT $1, s, r, n
     FROM unnest(ARRAY['A','B','C','D','E']) s, generate_series(1, 10) r, generate_series(1, 10) n`,
    [id],
  );
  return id;
}

export function api(path: string, init: RequestInit & { userId?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.userId !== undefined) headers.set('X-User-Id', init.userId);
  return fetch(`${API_URL}${path}`, { ...init, headers });
}
=== tests/smoke.test.ts
import { expect, test } from 'vitest';
import { API_URL } from './helpers';

test('/health through nginx reaches both API instances, each with Postgres and Redis up', async () => {
  const responses = await Promise.all(Array.from({ length: 10 }, () => fetch(`${API_URL}/health`)));
  const instances = new Set<string | null>();
  for (const res of responses) {
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ postgres: 'ok', redis: 'ok' });
    instances.add(res.headers.get('x-instance'));
  }
  expect([...instances].sort()).toEqual(['api1', 'api2']);
});
=== apps/backend/src/app.module.ts
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ConfigModule } from './config/config.module';
import { DbModule } from './db/db.module';
import { EventsController } from './events.controller';
import { HealthController } from './health.controller';
import { HttpErrorFilter } from './http/http-error.filter';
import { UserIdGuard } from './http/user-id.guard';
import { RedisModule } from './redis.module';

@Module({
  imports: [ConfigModule, DbModule, RedisModule],
  controllers: [HealthController, EventsController],
  providers: [
    { provide: APP_GUARD, useClass: UserIdGuard },
    { provide: APP_FILTER, useClass: HttpErrorFilter },
  ],
})
export class AppModule {}
=== apps/backend/src/events.controller.ts
import { Controller, Get, Inject, Param } from '@nestjs/common';
import { Pool } from 'pg';
import { ApiError } from './http/api-error';
import { UserId } from './http/user-id.guard';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EVENT_COLUMNS = `
  e.id, e.name, e.starts_at AS "startsAt", e.timezone,
  ARRAY(SELECT DISTINCT section::text FROM seats WHERE event_id = e.id ORDER BY 1) AS sections`;

@Controller('events')
export class EventsController {
  constructor(@Inject(Pool) private readonly pool: Pool) {}

  @Get()
  async list() {
    const { rows } = await this.pool.query(
      `SELECT ${EVENT_COLUMNS} FROM events e ORDER BY e.starts_at, e.id`,
    );
    return rows;
  }

  @Get(':eventId')
  async get(@Param('eventId') eventId: string) {
    return this.findEvent(eventId);
  }

  // Status rules: PLAN.md §4.8. A hold past its expiry shows as "held" even to its owner.
  // statement_timestamp(), not clock_timestamp(): one time for every row, so a hold expiring
  // mid-scan can't show as "mine" on some seats and "held" on others.
  @Get(':eventId/seats')
  async seats(@Param('eventId') eventId: string, @UserId() userId: string) {
    if (!UUID.test(eventId)) throw eventNotFound();
    const { rows } = await this.pool.query(
      `SELECT s.seat_id AS "seatId", s.section, s.row_number AS "row", s.seat_number AS "number",
              CASE
                WHEN s.current_booking_id IS NOT NULL THEN 'booked'
                WHEN h.user_id = $2 AND h.status = 'active' AND h.expires_at > statement_timestamp() THEN 'mine'
                WHEN s.current_hold_id IS NOT NULL THEN 'held'
                ELSE 'free'
              END AS status
         FROM seats s
         LEFT JOIN holds h ON h.id = s.current_hold_id
        WHERE s.event_id = $1
        ORDER BY s.section, s.row_number, s.seat_number`,
      [eventId, userId],
    );
    // An event always has seats, so only an empty result needs the existence check.
    if (rows.length === 0) await this.findEvent(eventId);
    return rows;
  }

  private async findEvent(eventId: string) {
    if (!UUID.test(eventId)) throw eventNotFound();
    const { rows } = await this.pool.query(
      `SELECT ${EVENT_COLUMNS} FROM events e WHERE e.id = $1`,
      [eventId],
    );
    if (rows.length === 0) throw eventNotFound();
    return rows[0];
  }
}

function eventNotFound() {
  return new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found');
}
=== apps/backend/src/http/api-error.ts
import { HttpException } from '@nestjs/common';

// A domain error with one of the API's error codes; HttpErrorFilter renders it.
export class ApiError extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
  ) {
    super(message, status);
  }
}
=== apps/backend/src/http/http-error.filter.ts
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ApiError } from './api-error';

// Every error leaves the API as { error: { code, message } }, including Nest's own
// (unknown route) and the body parser's (malformed JSON).
@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const { status, code, message } = this.describe(exception);
    const res = host.switchToHttp().getResponse();
    this.adapterHost.httpAdapter.reply(res, { error: { code, message } }, status);
  }

  private describe(exception: unknown) {
    if (exception instanceof ApiError) {
      return { status: exception.getStatus(), code: exception.code, message: exception.message };
    }
    // Nest's own exceptions, and body-parser errors (they carry a 4xx `status`)
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : ((exception as { status?: unknown })?.status ?? 500);
    if (typeof status === 'number' && status >= 400 && status < 500) {
      const code = status === 404 ? 'NOT_FOUND' : 'INVALID_REQUEST';
      return { status, code, message: (exception as Error).message };
    }
    this.logger.error(exception);
    return { status: 500, code: 'INTERNAL_ERROR', message: 'Internal server error' };
  }
}
=== apps/backend/src/http/user-id.guard.ts
import { CanActivate, ExecutionContext, Injectable, createParamDecorator } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import { HealthController } from '../health.controller';
import { ApiError } from './api-error';

type UserRequest = IncomingMessage & { userId?: string };

// ignoreBOM keeps a leading BOM: stripping it would make "\uFEFFa" the same user as "a".
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// PLAN.md §4.1 step 1: X-User-Id is 1-50 code points after decoding. Node has already trimmed
// spaces at both ends of the value.
// /health is exempt: Docker's healthcheck calls it without a user.
@Injectable()
export class UserIdGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    if (context.getClass() === HealthController) return true;
    const req = context.switchToHttp().getRequest<UserRequest>();
    const userId = decode(req.headers['x-user-id']);
    const length = userId === undefined ? 0 : [...userId].length;
    if (length < 1 || length > 50) {
      throw new ApiError(400, 'INVALID_REQUEST', 'X-User-Id header must be 1 to 50 characters');
    }
    req.userId = userId;
    return true;
  }
}

// Node reads header values as latin1, so a UTF-8 name arrives as one char per byte.
// Recover the UTF-8 text; bytes that are not valid UTF-8 keep their latin1 reading.
function decode(raw: string | string[] | undefined) {
  if (typeof raw !== 'string') return raw?.join(', ');
  try {
    return utf8.decode(Buffer.from(raw, 'latin1'));
  } catch {
    return raw;
  }
}

// The validated, decoded X-User-Id. Controllers read it here, never from the raw header.
export const UserId = createParamDecorator(
  (_: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<UserRequest>().userId!,
);
=== apps/backend/src/db/db.module.ts
import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { Config } from '../config/config.module';

@Global()
@Module({
  providers: [
    {
      provide: Pool,
      inject: [Config],
      useFactory: (config: Config) => {
        const pool = new Pool({
          connectionString: config.databaseUrl,
          max: config.pgPoolSize,
          connectionTimeoutMillis: 2000,
        });
        // An idle client that loses its connection emits 'error'; unhandled, it kills the process.
        pool.on('error', (err) => new Logger('DbModule').error(`idle pg client: ${err.message}`));
        return pool;
      },
    },
  ],
  exports: [Pool],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(Pool) private readonly pool: Pool) {}

  onApplicationShutdown() {
    return this.pool.end();
  }
}
=== apps/backend/src/main.ts
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppModule } from './app.module';
import { Config } from './config/config.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const { instanceId } = app.get(Config);
  app.use((_req: IncomingMessage, res: ServerResponse, next: () => void) => {
    res.setHeader('X-Instance', instanceId);
    next();
  });
  app.enableShutdownHooks();
  await app.listen(3000);
}

void bootstrap();
=== Dockerfile
FROM node:22-alpine AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/web/package.json apps/web/
COPY tests/package.json tests/
RUN npm ci

# api, worker, migrate and tools
FROM deps AS backend
COPY apps/backend apps/backend
COPY tests tests
RUN npm run build -w apps/backend

FROM deps AS web
COPY apps/web apps/web
RUN npm run build -w apps/web
WORKDIR /app/apps/web
CMD ["node", "/app/node_modules/next/dist/bin/next", "start", "-p", "3000"]
=== docker-compose.yml
x-backend: &backend
  build: { context: ., target: backend }
  image: seat-booking-backend
  working_dir: /app/apps/backend
  environment: &backend-env
    DATABASE_URL: postgres://postgres:postgres@postgres:5432/postgres
    REDIS_URL: redis://redis:6379

services:
  postgres:
    restart: unless-stopped
    image: postgres:17-alpine
    command: postgres -c idle_in_transaction_session_timeout=30s
    environment:
      POSTGRES_PASSWORD: postgres
    healthcheck:
      test: pg_isready -U postgres
      interval: 2s
      retries: 30

  redis:
    restart: unless-stopped
    image: redis:7-alpine
    healthcheck:
      test: redis-cli ping
      interval: 2s
      retries: 30

  migrate:
    <<: *backend
    command: sh -c "npm run migrate && node dist/seed.js"
    depends_on:
      postgres: { condition: service_healthy }

  api1: &api
    <<: *backend
    restart: unless-stopped
    command: node dist/main.js
    environment: { <<: *backend-env, INSTANCE_ID: api1, PG_POOL_SIZE: 20 }
    healthcheck:
      test: wget -qO- http://localhost:3000/health
      interval: 2s
      retries: 30
    depends_on:
      migrate: { condition: service_completed_successfully }
      redis: { condition: service_healthy }

  api2:
    <<: *api
    environment: { <<: *backend-env, INSTANCE_ID: api2, PG_POOL_SIZE: 20 }

  worker1: &worker
    <<: *backend
    command: node dist/worker.main.js
    restart: unless-stopped
    environment: { <<: *backend-env, INSTANCE_ID: worker1, PG_POOL_SIZE: 5 }
    depends_on:
      migrate: { condition: service_completed_successfully }

  worker2:
    <<: *worker
    environment: { <<: *backend-env, INSTANCE_ID: worker2, PG_POOL_SIZE: 5 }

  nginx:
    restart: unless-stopped
    image: nginx:1.31-alpine
    volumes:
      - ./nginx/nginx.conf:/etc/nginx/conf.d/default.conf:ro
    ports:
      - '8080:80'
    depends_on:
      api1: { condition: service_healthy }
      api2: { condition: service_healthy }

  web:
    restart: unless-stopped
    build: { context: ., target: web }
    ports:
      - '3000:3000'
    depends_on:
      - nginx

  tools:
    <<: *backend
    working_dir: /app
    profiles: [tools]
    environment: { <<: *backend-env, API_URL: http://nginx }
=== .prettierignore
ai-session/
dist/
.next/
coverage/
package-lock.json
PLAN.md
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
// so it can't release them while the tests read.
const lock = new pg.Client({ connectionString: process.env.DATABASE_URL });
let lockOpen = false;
let lockError: Error | undefined;
// A dropped connection (e.g. past Postgres's 30 s idle-in-transaction timeout) emits 'error';
// unhandled, it would crash the file. Record it and fail in afterAll with the cause.
lock.on('error', (err) => (lockError = err));

// Inserts a hold the same way the API will: both timestamps from one clock_timestamp().
async function hold(userId: string, ageMinutes = 0, status = 'active') {
  const { rows } = await db.query(
    `INSERT INTO holds (event_id, user_id, status, created_at, expires_at)
     SELECT $1, $2, $3, t, t + interval '10 minutes'
       FROM (SELECT clock_timestamp() - make_interval(mins => $4) AS t) c
     RETURNING id`,
    [eventId, userId, status, ageMinutes],
  );
  return rows[0].id as string;
}

async function pointSeat(
  seatId: string,
  column: 'current_hold_id' | 'current_booking_id',
  id: string,
) {
  await db.query(
    `UPDATE seats SET ${column} = $3, updated_at = clock_timestamp() WHERE event_id = $1 AND seat_id = $2`,
    [eventId, seatId, id],
  );
}

// A hold the worker would release, locked before it can. A worker can still claim it between
// the INSERT's commit and our lock; then it is already released and we try a new one.
async function lockedDeadHold(userId: string, seatId: string, ageMinutes: number, status: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = await hold(userId, ageMinutes, status);
    const { rows } = await lock.query(
      'SELECT released_at FROM holds WHERE id = $1 FOR NO KEY UPDATE',
      [id],
    );
    if (rows[0].released_at === null) return pointSeat(seatId, 'current_hold_id', id);
  }
  throw new Error(`a worker released every hold for ${seatId} before the test could lock it`);
}

prettier
tsc
vitest
chai/
deep-eql/
estree/
node/
pg/
react/
react-dom/
Version 7.0.2
/// <reference types="next" />
/// <reference types="next/image-types/global" />
import "./.next/types/routes.d.ts";
import "./.next/types/root-params.d.ts";

// NOTE: This file should not be edited
// see https://nextjs.org/docs/app/api-reference/config/typescript for more information.
# Docker's DNS: re-resolve api1/api2, whose IPs change when a container is recreated
resolver 127.0.0.11 valid=5s;

upstream api {
  zone api 64k; # one round-robin counter shared by all nginx worker processes
  server api1:3000 resolve;
  server api2:3000 resolve;
  keepalive 32;
  keepalive_timeout 4s; # below Node's 5 s keep-alive, so nginx never reuses a socket Node is closing
}

server {
  listen 80;

  location / {
    proxy_pass http://api;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
  }
}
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
}
 package-lock.json  | 18 ++++++++++++++++++
 package.json       |  3 ++-
 tests/package.json |  1 +
 3 files changed, 21 insertions(+), 1 deletion(-)

> typecheck
> tsc --noEmit -p apps/backend && tsc --noEmit -p apps/web && tsc --noEmit -p tests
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
+    "tests/node_modules/@types/node": {
+      "version": "22.20.8",
+      "resolved": "https://registry.npmjs.org/@types/node/-/node-22.20.8.tgz",
+      "integrity": "sha512-HIbu2jGjtyPQptTmB/D/rtGXwdz5ZRxQ9AkMJCT/t7jNNg/+91X+pOBGV9/PC1Qt78QXrnptUfkssoDQyWgsAA==",
+      "dev": true,
+      "license": "MIT",
+      "dependencies": {
+        "undici-types": "~6.21.0"
+      }
+    },
+    "tests/node_modules/undici-types": {
+      "version": "6.21.0",
+      "resolved": "https://registry.npmjs.org/undici-types/-/undici-types-6.21.0.tgz",
+      "integrity": "sha512-iwDZqg0QAGrg9Rav5H4n0M64c3mkR59cJ6wQp+7C4nI0gsmExaedaYLNO44eT4AtBBwjbTiGPMlt2Md0T9H9JQ==",
+      "dev": true,
+      "license": "MIT"
     }
   }
 }
  +18 -0
@types/
undici-types/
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
  const value = Number(required(name));
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer, got "${process.env[name]}"`);
  }
  return value;
}

@Global()
@Module({ providers: [Config], exports: [Config] })
export class ConfigModule {}
import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { Config } from '../config/config.module';

// Stub for build step 1: only logs. The release loop arrives in step 4.
@Injectable()
export class SweeperService implements OnApplicationShutdown {
  private readonly logger = new Logger(SweeperService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly config: Config) {}

  start() {
    this.logger.log(`${this.config.instanceId}: sweeper started (stub)`);
    this.timer = setInterval(
      () => this.logger.log(`${this.config.instanceId}: sweeper tick (stub)`),
      5000,
    );
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }
}
PLAN.md:230:        409 SEAT_UNAVAILABLE, "unavailable" = every such seat
PLAN.md:231:        (a seat bound to a dead, unreleased hold counts as unavailable: it belongs to the waitlist first)
PLAN.md:421:| R3 all or nothing           | lock all requested seats, check all, roll back, list every unavailable seat                                    | T1 (asserts the `unavailable` list)                        |
PLAN.md:434:- **T1:** 200 distinct users, `Promise.all` through nginx. Asserts exactly one 201 and 199 × 409 SEAT_UNAVAILABLE, and that both `X-Instance` values were seen.
PLAN.md:562:| A21 | Redis unavailable → POST /holds returns 503 (fail closed, because R8 is graded); other endpoints keep working.                            |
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
   ) {
     super(message, status);
   }
diff --git a/apps/backend/src/http/http-error.filter.ts b/apps/backend/src/http/http-error.filter.ts
index a36a3f0..16a3133 100644
--- a/apps/backend/src/http/http-error.filter.ts
+++ b/apps/backend/src/http/http-error.filter.ts
@@ -11,14 +11,15 @@ export class HttpErrorFilter implements ExceptionFilter {
   constructor(private readonly adapterHost: HttpAdapterHost) {}
 
   catch(exception: unknown, host: ArgumentsHost) {
-    const { status, code, message } = this.describe(exception);
+    const { status, code, message, details } = this.describe(exception);
     const res = host.switchToHttp().getResponse();
-    this.adapterHost.httpAdapter.reply(res, { error: { code, message } }, status);
+    this.adapterHost.httpAdapter.reply(res, { error: { code, message, ...details } }, status);
   }
 
   private describe(exception: unknown) {
     if (exception instanceof ApiError) {
-      return { status: exception.getStatus(), code: exception.code, message: exception.message };
+      const { code, message, details } = exception;
+      return { status: exception.getStatus(), code, message, details };
     }
     // Nest's own exceptions, and body-parser errors (they carry a 4xx `status`)
     const status =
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
    { provide: APP_GUARD, useClass: UserIdGuard },

> typecheck
> tsc --noEmit -p apps/backend && tsc --noEmit -p apps/web && tsc --noEmit -p tests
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
#9 [deps 6/7] COPY tests/package.json tests/
#9 CACHED
#10 [deps 4/7] COPY apps/backend/package.json apps/backend/
#10 CACHED
#11 [backend 1/3] COPY apps/backend apps/backend
#11 CACHED
#12 [deps 7/7] RUN npm ci
#12 CACHED
#13 [backend 2/3] COPY tests tests
#13 CACHED
#14 [deps 2/7] WORKDIR /app
#14 CACHED
#15 [backend 3/3] RUN npm run build -w apps/backend
#15 CACHED
#16 exporting to image
#16 exporting layers 0.0s done
#16 exporting manifest sha256:364261679b4b7ee91f8bd5654b419db3e86051af3d7b711b695df64496925742 0.0s done
#16 exporting config sha256:a2bb20f20958001158d80e65e7fed8759c820e9bca7cb1269b850673a7efee78
#16 exporting config sha256:a2bb20f20958001158d80e65e7fed8759c820e9bca7cb1269b850673a7efee78 0.0s done
#16 exporting attestation manifest sha256:193b3ab8589d0f170f7a47e4f93202b8eb89d5ef9805dd7c083c4e0867c3e07b 0.0s done
#16 exporting manifest list sha256:efc70e42b74167da431c447e505ff3c1b19ab9e5fe599622e50eb160a7763def 0.0s done
#16 naming to docker.io/library/seat-booking-backend:latest done
#16 unpacking to docker.io/library/seat-booking-backend:latest done
#16 DONE 0.1s
#17 resolving provenance for metadata file
#17 DONE 0.0s
 Image seat-booking-backend Built 
 Container shlenpower-seat-booking-tools-run-ec84c8fd0dc4 Creating 
 Container shlenpower-seat-booking-tools-run-ec84c8fd0dc4 Created 
> test
> vitest run holds.test.ts
[1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/app/tests[39m
[90mstdout[2m | holds.test.ts[2m > [22m[2mT1: 200 users hold the same seat at once; exactly one wins
[22m[39mT1: 1 x 201, 199 x 409 SEAT_UNAVAILABLE, instances: api1, api2
 [32m✓[39m holds.test.ts [2m([22m[2m19 tests[22m[2m)[22m[33m 1219[2mms[22m[39m
   [33m[2m✓[22m[39m T1: 200 users hold the same seat at once; exactly one wins[33m 970[2mms[22m[39m
[2m Test Files [22m [1m[32m1 passed[39m[22m[90m (1)[39m
[2m      Tests [22m [1m[32m19 passed[39m[22m[90m (19)[39m
[2m   Start at [22m 13:54:46
[2m   Duration [22m 1.62s[2m (tests 92%, import 4%, transform 3%, worker 1%)[22m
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
?? apps/backend/src/db/transaction.ts
?? apps/backend/src/holds.controller.ts
?? apps/web/tsconfig.tsbuildinfo
?? tests/holds.test.ts
?? tests/tsconfig.json
[This command modified 1 file you've previously read: PLAN.md. Call Read before editing.]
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
[2m Test Files [22m [1m[32m1 passed[39m[22m[90m (1)[39m
[2m      Tests [22m [1m[32m19 passed[39m[22m[90m (19)[39m
[This command modified 1 file you've previously read: tests/holds.test.ts. Call Read before editing.]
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
36:async function pointSeat(
38:  column: 'current_hold_id' | 'current_booking_id',
49:async function lockedDeadHold(userId: string, seatId: string, ageMinutes: number, status: string) {
51:    const id = await hold(userId, ageMinutes, status);
56:    if (rows[0].released_at === null) return pointSeat(seatId, 'current_hold_id', id);
66:  // A-1-1: owner's live hold. A-1-2: other's booking.
67:  await pointSeat('A-1-1', 'current_hold_id', await hold(owner));
68:  const confirmed = await hold(other, 0, 'confirmed');
69:  const booking = await db.query(
70:    `INSERT INTO bookings (event_id, hold_id, user_id) VALUES ($1, $2, $3) RETURNING id`,
73:  await pointSeat('A-1-2', 'current_booking_id', booking.rows[0].id);
75:  await lockedDeadHold(late, 'A-1-3', 11, 'active');
76:  await lockedDeadHold(quitter, 'A-1-4', 0, 'cancelled');
78:  await pointSeat('A-1-5', 'current_hold_id', await hold(arabic));
79:  await pointSeat('A-1-6', 'current_hold_id', await hold(latin1));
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
75	  await lockedDeadHold(late, 'A-1-3', 11, 'active');
76	  await lockedDeadHold(quitter, 'A-1-4', 0, 'cancelled');
77	  // A-1-5, A-1-6: live holds of the Arabic and the latin1 user.
78	  await pointSeat('A-1-5', 'current_hold_id', await hold(arabic));
79	  await pointSeat('A-1-6', 'current_hold_id', await hold(latin1));
80	});
81	
82	afterAll(async () => {
83	  if (lockOpen && !lockError) await lock.query('ROLLBACK');
84	  await lock.end();
85	  await db.end();
86	  if (lockError)
87	    throw new Error(`lock connection dropped, dead holds were unprotected: ${lockError.message}`);
88	});
89	
90	async function seatStatuses(userId: string) {
91	  const res = await api(`/events/${eventId}/seats`, { userId });
92	  expect(res.status).toBe(200);
93	  const seats: { seatId: string; section: string; row: number; number: number; status: string }[] =
94	    await res.json();
95	  return seats;
96	}
97	
98	describe('GET /events', () => {
99	  test('lists the events, including this one', async () => {
100	    const res = await api('/events', { userId: owner });
101	    expect(res.status).toBe(200);
102	    const events = await res.json();
103	    expect(events).toContainEqual({
104	      id: eventId,
105	      name: 'Reads test',
106	      startsAt: '2027-06-20T17:00:00.000Z',
107	      timezone: 'Asia/Amman',
108	      sections: ['A', 'B', 'C', 'D', 'E'],
109	    });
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
16	    userId,
17	    headers: { 'Content-Type': 'application/json' },
18	    body: JSON.stringify(body),
19	  });
20	}
21	
22	async function hold(userId: string, seatIds: string[]) {
23	  const res = await postHold(userId, { seatIds });
24	  expect(res.status).toBe(201);
25	  return (await res.json()).holdId as string;
26	}
27	
28	async function seatHolds(seatIds: string[]) {
29	  const { rows } = await db.query(
30	    `SELECT seat_id, current_hold_id FROM seats WHERE event_id = $1 AND seat_id = ANY($2) ORDER BY seat_id`,
31	    [eventId, seatIds],
32	  );
33	  return Object.fromEntries(rows.map((r) => [r.seat_id, r.current_hold_id]));
34	}
35	
36	async function holdsOf(userId: string) {
37	  const { rows } = await db.query(
38	    `SELECT id, status FROM holds WHERE event_id = $1 AND user_id = $2 ORDER BY created_at`,
39	    [eventId, userId],
40	  );
41	  return rows;
42	}
43	
44	test('T1: 200 users hold the same seat at once; exactly one wins', async () => {
45	  const seat = 'C-5-5';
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
16	// so it can't release them while the tests read.
17	const lock = new pg.Client({ connectionString: process.env.DATABASE_URL });
18	let lockOpen = false;
19	let lockError: Error | undefined;
20	// A dropped connection (e.g. past Postgres's 30 s idle-in-transaction timeout) emits 'error';
21	// unhandled, it would crash the file. Record it and fail in afterAll with the cause.
22	lock.on('error', (err) => (lockError = err));
23	
24	// Inserts a hold the same way the API will: both timestamps from one clock_timestamp().
25	async function hold(userId: string, ageMinutes = 0, status = 'active') {
26	  const { rows } = await db.query(
27	    `INSERT INTO holds (event_id, user_id, status, created_at, expires_at)
28	     SELECT $1, $2, $3, t, t + interval '10 minutes'
29	       FROM (SELECT clock_timestamp() - make_interval(mins => $4) AS t) c
30	     RETURNING id`,
31	    [eventId, userId, status, ageMinutes],
32	  );
33	  return rows[0].id as string;
34	}
35	
36	async function pointSeat(
37	  seatId: string,
38	  column: 'current_hold_id' | 'current_booking_id',
39	  id: string,
40	) {
41	  await db.query(
42	    `UPDATE seats SET ${column} = $3, updated_at = clock_timestamp() WHERE event_id = $1 AND seat_id = $2`,
43	    [eventId, seatId, id],
44	  );
45	}
46	
47	// A hold the worker would release, locked before it can. A worker can still claim it between
48	// the INSERT's commit and our lock; then it is already released and we try a new one.
49	async function lockedDeadHold(userId: string, seatId: string, ageMinutes: number, status: string) {
50	  for (let attempt = 0; attempt < 5; attempt++) {
51	    const id = await hold(userId, ageMinutes, status);
52	    const { rows } = await lock.query(
53	      'SELECT released_at FROM holds WHERE id = $1 FOR NO KEY UPDATE',
54	      [id],
55	    );
56	    if (rows[0].released_at === null) return pointSeat(seatId, 'current_hold_id', id);
57	  }
58	  throw new Error(`a worker released every hold for ${seatId} before the test could lock it`);
59	}
60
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
 [32m✓[39m holds.test.ts[2m > [22mT1: 200 users hold the same seat at once; exactly one wins[33m 835[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m201 response: hold id, seat ids in request order, active, expiry 10 min after creation[32m 19[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22mall or nothing[2m > [22mone of three seats taken: 409 lists only it, nothing is held[32m 29[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22mall or nothing[2m > [22mevery taken seat is listed, in request order[32m 36[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m409 SEAT_UNAVAILABLE: a seat bound to a hold past expiry, not released[32m 13[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m409 SEAT_UNAVAILABLE: a seat bound to a cancelled hold, not released[32m 8[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m409 SEAT_UNAVAILABLE: a seat booked[32m 9[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m400 INVALID_REQUEST[2m > [22mno body field[32m 4[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m400 INVALID_REQUEST[2m > [22mno seats[32m 4[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m400 INVALID_REQUEST[2m > [22mnot an array[32m 3[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m400 INVALID_REQUEST[2m > [22mmore than 6[32m 3[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m400 INVALID_REQUEST[2m > [22mduplicates[32m 3[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m400 INVALID_REQUEST[2m > [22mmalformed id[32m 3[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m400 INVALID_REQUEST[2m > [22mrow out of range[32m 3[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m400 INVALID_REQUEST[2m > [22mnot a string[32m 3[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m400 INVALID_REQUEST[2m > [22mnot a seat of this event[32m 5[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m400 INVALID_REQUEST[2m > [22mnothing was held by any of them[32m 2[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m404 EVENT_NOT_FOUND: unknown event[32m 5[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22m404 EVENT_NOT_FOUND: event id not a uuid[32m 3[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22mACTIVE_HOLD_EXISTS[2m > [22ma second hold by the same user is refused and changes nothing[32m 17[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22mACTIVE_HOLD_EXISTS[2m > [22m10 concurrent requests by one user, different seats: one hold[32m 26[2mms[22m[39m
 [32m✓[39m holds.test.ts[2m > [22ma user whose own hold is past expiry can hold again; the old hold becomes 'expired'[32m 31[2mms[22m[39m
[2m Test Files [22m [1m[32m3 passed[39m[22m[90m (3)[39m
[2m      Tests [22m [1m[32m35 passed[39m[22m[90m (35)[39m

All matched files use Prettier code style!
M  .gitignore
MM PLAN.md
M  apps/backend/src/app.module.ts
A  apps/backend/src/db/transaction.ts
M  apps/backend/src/events.controller.ts
A  apps/backend/src/holds.controller.ts
M  apps/backend/src/http/api-error.ts
MM apps/backend/src/http/http-error.filter.ts
M  package-lock.json
M  package.json
 M tests/helpers.ts
AM tests/holds.test.ts
M  tests/package.json
 M tests/reads.test.ts
A  tests/tsconfig.jsonPLAN.md | 11 ++++++++---
 1 file changed, 8 insertions(+), 3 deletions(-)

Changes:

PLAN.md
@@ -204,9 +204,11 @@ All transactions run at READ COMMITTED.
    - The guard puts the decoded value on the request; controllers read it with `@UserId()`, never from the raw header.
 2. **Idempotency lookup** (POST /holds and POST /holds/:id/confirm, only when an Idempotency-Key is present): the read-only lookup in §4.6. It either replays the stored response, returns 422, or lets the request continue.
 3. **Rate limiter** (POST /holds only, §4.7). Every hold request that gets here counts, including ones that later end in 400. A replay never gets here.
-4. **Request validation:**
-   - eventId exists, else 404 EVENT_NOT_FOUND.
+4. **Request validation**, before the business transaction, in this order (A40):
+   - eventId is a uuid, else 404 EVENT_NOT_FOUND.
    - seatIds: 1–6 items, no duplicates, each matching `^[A-E]-(10|[1-9])-(10|[1-9])$`, else 400.
+   - eventId exists, else 404 EVENT_NOT_FOUND.
+   - every seat id is a seat of this event, else 400.
    - holdId is a uuid, else 404.
    - Idempotency-Key, if present, is 1–255 characters, else 400. An over-long key simply isn't found by the lookup in step 2.
    - No 400 is ever stored under an idempotency key.
@@ -514,6 +516,9 @@ Each step ends with output shown to you, and you commit it.
 5. **Rate limiter**, then T4. Then **idempotency** (lookup before the limiter), then T5.
    - `ApiError` carries no headers yet, and `HttpErrorFilter` turns any 5xx that is not an `ApiError` into 500 INTERNAL_ERROR.
      Let the filter set headers from the error, and throw the 429 (with `Retry-After`) and the 503 (Redis down, A21) as `ApiError`.
+   - `withTransaction` rolls back on any throw, but a stored domain 409 needs ROLLBACK TO SAVEPOINT biz, store, COMMIT, then return
+     the 409. The business callback returns the domain error as a value; it is thrown after COMMIT. No second transaction path.
+   - Store the JSON-serialized response body (`expiresAt` is a `Date` until serialized), so a replay is byte-identical.
 6. **Waitlist** join/cancel, GET /me, offers inside the release transaction, then T3: the throw variant, then the SIGKILL variant.
 7. **Load script.** I'll ask before the first full run.
 8. **Web page, time-boxed to 2 hours**, built in this priority order:
@@ -548,7 +553,7 @@ Each step ends with output shown to you, and you commit it.
 | A7  | An entry stays `offered` after its offer expires or is confirmed; it gets no second offer. The user may join again.                                                |
 | A8  | T4 "accepted" means "not 429": 10 non-429 responses and 5 × 429.                                                                                                   |
 | A9  | Every POST /holds that passes the X-User-Id check counts toward R8, including ones that end in 400 or 409. Two exceptions: idempotent replays (answered before the limiter) and 429s (not added to the window). A malformed JSON body is rejected by the body parser before the X-User-Id check, so it doesn't count either. |
-| A10 | 404/409 responses are stored and replayed under an idempotency key for 24 h; 400s, 429s and 500s are not stored.                                                   |
+| A10 | 404/409 responses decided inside the business transaction are stored and replayed under an idempotency key for 24 h. EVENT_NOT_FOUND and the 400s are decided before it and are not stored (A40); neither are 429s and 500s. |
 | A11 | An idempotency key is scoped to the user; the fingerprint includes the method and path. The 24 h runs from the first request; older keys count as absent.          |
 | A12 | Confirming or cancelling someone else's hold → 404. Cancelling someone else's waitlist entry → 404. Cancelling an already-cancelled entry → 204.                   |
 | A13 | X-User-Id is decoded from latin1 bytes to UTF-8 (the raw value is kept when the bytes are not valid UTF-8; a leading BOM is kept), after Node has trimmed spaces at both ends. Missing, empty, or over 50 code points of the decoded value → 400 INVALID_REQUEST. |
  +8 -3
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
