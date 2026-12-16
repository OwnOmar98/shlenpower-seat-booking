## User

This repo is a take-home. TASK.md is the brief, PLAN.md is the agreed design, CLAUDE.md and .claude/rules/ have the working rules. Read TASK.md and PLAN.md fully before anything else, then look at the code from step 1 (see git log).

Step 1 (skeleton) is done, reviewed and committed. Decisions from it that go into the README assumptions: /health always answers 200 and reports each connection in the body; the seeded event has the fixed id 00000000-0000-4000-8000-000000000001; PG_POOL_SIZE and REDIS_URL are required at startup. Keep a running list of assumptions for the README as you go.

Build step 2 from PLAN.md (reads):
- X-User-Id check on every request as PLAN.md §4.1 says: present, 1-50 characters (code points), otherwise 400 INVALID_REQUEST.
- One error format everywhere, { "error": { "code", "message" } }, through a global exception filter. That includes errors Nest raises before our code runs: a malformed JSON body must come back as 400 INVALID_REQUEST in our format, and unknown routes as 404 in our format, not Nest's default shape.
- GET /events, GET /events/:id (404 EVENT_NOT_FOUND for an unknown or malformed id), GET /events/:id/seats with the status rules in PLAN.md §4.8 (free / held / booked / mine). Seats come back in (section, row, number) order.

Done means: show me curl output for each endpoint, for a missing X-User-Id, a 51-character X-User-Id, an unknown event id, a malformed JSON body, and an unknown route. Add a small test file for these cases and run only that file. Show format:check passing. Stop there.

**Tool call: Bash**

```
{
  "command": "cat TASK.md && echo ======== && cat PLAN.md",
  "description": "Read the brief and the design plan"
}
```

**Tool result:**

```
<persisted-output>
Output too large (51.3KB). Full output saved to: /home/own/.claude/projects/-home-own-shlenpower-seat-booking/af99cfa7-7ad0-4282-830b-4e841b429771/tool-results/bbz36b1rk.txt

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
  "file_path": "/home/own/.claude/projects/-home-own-shlenpower-seat-booking/af99cfa7-7ad0-4282-830b-4e841b429771/tool-results/bbz36b1rk.txt",
  "allow_large": true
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
192	========
193	# PLAN: Event Seat Booking Service
194	
195	TASK.md is the source of truth. This file records the agreed design and the build order.
196	"Done" for any step means it was run against `docker compose up` and the output was shown.
197	
198	## 1. Repo layout
199	
200	```
201	package.json              npm workspaces; scripts: test, load (both: docker compose run --rm tools ...)
202	docker-compose.yml
203	Dockerfile                multi-stage: "backend" image (api, worker, migrate, tools) and "web" image
204	nginx/nginx.conf          upstream api1 + api2, round robin, port 80 (host 8080)
205	apps/backend/             one NestJS project, plain pg (no ORM), two entrypoints:
206	  migrations/             SQL migrations (node-pg-migrate, .sql files)
207	  src/seed.ts             idempotent seed (fixed event UUID), run by the migrate service
208	  src/db/                 DbModule: pg Pool provider (shared by both entrypoints)
209	  src/config/             ConfigModule: env parsing (shared by both entrypoints)
210	  src/main.ts             API entrypoint: NestFactory.create(AppModule), HTTP on :3000
211	  src/app.module.ts       AppModule = DbModule + ConfigModule + RedisModule + HTTP feature modules
212	                          (controllers, X-User-Id guard, rate limiter, idempotency)
213	  src/worker.main.ts      worker entrypoint: NestFactory.createApplicationContext(WorkerModule), no HTTP server;
214	                          calls app.enableShutdownHooks() so `docker stop` (SIGTERM) stops the sweeper cleanly;
215	                          normally calls SweeperService.start(). Fault mode for the T3 SIGKILL test only: if
216	                          FAULT_KILL_HOLD_ID is set, it runs releaseHold(that id) with a hook that SIGKILLs the
217	                          process after the first offer write, never starts the sweeper, and exits 0 if
218	                          releaseHold returns (the hold was already released). Compose never sets it.
219	  src/worker/             WorkerModule = DbModule + ConfigModule + ReleaseService + SweeperService
220	                          ReleaseService: releaseHold(holdId, hooks?) and the shared release steps
221	                          SweeperService: start() runs the 500 ms loop; onApplicationShutdown stops it and waits
222	                          for the in-flight transaction; also runs the idempotency key cleanup
223	apps/web/                 Next.js page; rewrites /api/* -> http://nginx (same origin, no CORS)
224	tests/                    Vitest integration tests T1-T5 + helpers (per-test event fixture)
225	load/                     load script
226	PLAN.md  DESIGN.md  README.md
227	```
228	
229	The API and the worker are the same compiled project and the same image; compose picks the entrypoint
230	(`node dist/main.js` or `node dist/worker.main.js`). The worker doesn't import RedisModule: Redis is only used by the rate limiter.
231	T2/T3 construct `ReleaseService` directly with a pg Pool (`new ReleaseService(pool)`), so the tests call the same code the
232	worker runs without starting a sweeper loop of their own.
233	
234	Tests and the load script run inside the `tools` container on the compose network. Only ports 8080 (nginx) and 3000 (web) are published.
235	Postgres and Redis get no host ports, which avoids the clash with whatever already uses 6379 on the host.
236	
237	## 2. Schema
238	
239	Migration `001_init.sql` is the reviewed schema with only its first comment line changed (it used to say "draft for PLAN.md"):
240	
241	```sql
242	-- Initial schema: events, waitlist entries, holds, bookings, seats, hold seats and idempotency keys. Creation order matters: each table references the ones above it.
243	
244	CREATE TABLE events (
245	  id         uuid PRIMARY KEY,
246	  name       varchar(200) NOT NULL,
247	  starts_at  timestamptz  NOT NULL,           -- UTC; seed: TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman' (= 17:00Z; without TIMESTAMP you get 23:00)
248	  timezone   varchar(64)  NOT NULL,           -- IANA, e.g. 'Asia/Amman'
249	  created_at timestamptz  NOT NULL DEFAULT now()
250	);
251	
252	CREATE TABLE waitlist_entries (
253	  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
254	  seq                  bigserial NOT NULL UNIQUE,   -- join order (allocation order, see PLAN.md note)
255	  event_id             uuid NOT NULL REFERENCES events(id),
256	  user_id              varchar(50) NOT NULL,
257	  section              char(1) NOT NULL CHECK (section IN ('A','B','C','D','E')),
258	  requested_seat_count smallint NOT NULL CHECK (requested_seat_count BETWEEN 1 AND 6),
259	  status               varchar(10) NOT NULL DEFAULT 'waiting'
260	                       CHECK (status IN ('waiting','offered','cancelled')),
261	  created_at           timestamptz NOT NULL DEFAULT now(),
262	  offered_at           timestamptz,
263	  cancelled_at         timestamptz,
264	  UNIQUE (event_id, id, user_id)                    -- target for the offer FK on holds
265	);
266	CREATE UNIQUE INDEX waitlist_one_waiting_per_section
267	  ON waitlist_entries (event_id, user_id, section) WHERE status = 'waiting';
268	CREATE INDEX waitlist_queue
269	  ON waitlist_entries (event_id, section, seq) WHERE status = 'waiting';
270	
271	CREATE TABLE holds (
272	  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
273	  event_id          uuid NOT NULL REFERENCES events(id),
274	  user_id           varchar(50) NOT NULL,
275	  status            varchar(10) NOT NULL DEFAULT 'active'
276	                    CHECK (status IN ('active','confirmed','expired','cancelled')),
277	  waitlist_entry_id uuid UNIQUE,                    -- R7: at most one offer per entry
278	  -- Both set from one clock_timestamp() at insert, not now() (transaction start):
279	  --   INSERT INTO holds (event_id, user_id, created_at, expires_at)
280	  --   SELECT $1, $2, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
281	  created_at        timestamptz NOT NULL,
282	  expires_at        timestamptz NOT NULL,
283	  released_at       timestamptz,                    -- set by the release transaction
284	  CHECK (expires_at = created_at + interval '10 minutes'),   -- R4 as a constraint
285	  UNIQUE (event_id, id),                            -- targets for same-event FKs
286	  UNIQUE (event_id, id, user_id),
287	  FOREIGN KEY (event_id, waitlist_entry_id, user_id)          -- offer belongs to the entry's event and user
288	    REFERENCES waitlist_entries (event_id, id, user_id)
289	);
290	CREATE UNIQUE INDEX holds_one_active_per_user
291	  ON holds (event_id, user_id) WHERE status = 'active';      -- R2
292	CREATE INDEX holds_to_expire  ON holds (expires_at) WHERE status = 'active';
293	CREATE INDEX holds_to_release ON holds (id)
294	  WHERE status IN ('expired','cancelled') AND released_at IS NULL;
295	
296	CREATE TABLE bookings (
297	  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
298	  event_id   uuid NOT NULL REFERENCES events(id),
299	  hold_id    uuid NOT NULL UNIQUE,                  -- a hold becomes at most one booking
300	  user_id    varchar(50) NOT NULL,
301	  created_at timestamptz NOT NULL DEFAULT now(),
302	  UNIQUE (event_id, id),
303	  FOREIGN KEY (event_id, hold_id, user_id)          -- same event and same user as the hold
304	    REFERENCES holds (event_id, id, user_id)
305	);
306	CREATE INDEX bookings_by_user ON bookings (event_id, user_id);
307	
308	CREATE TABLE seats (
309	  event_id           uuid     NOT NULL REFERENCES events(id),
310	  section            char(1)  NOT NULL CHECK (section IN ('A','B','C','D','E')),
311	  row_number         smallint NOT NULL CHECK (row_number BETWEEN 1 AND 10),
312	  seat_number        smallint NOT NULL CHECK (seat_number BETWEEN 1 AND 10),
313	  -- explicit ::text casts: a generated column needs an immutable expression, and text || smallint is only stable
314	  seat_id            text GENERATED ALWAYS AS
315	                     (section::text || '-' || row_number::text || '-' || seat_number::text) STORED,
316	  current_hold_id    uuid,
317	  current_booking_id uuid,
318	  updated_at         timestamptz NOT NULL DEFAULT now(),
319	  PRIMARY KEY (event_id, section, row_number, seat_number),
320	  UNIQUE (event_id, seat_id),
321	  CHECK (current_hold_id IS NULL OR current_booking_id IS NULL),             -- R1
322	  FOREIGN KEY (event_id, current_hold_id)    REFERENCES holds (event_id, id),    -- same event
323	  FOREIGN KEY (event_id, current_booking_id) REFERENCES bookings (event_id, id)
324	);
325	CREATE INDEX seats_by_hold    ON seats (current_hold_id)    WHERE current_hold_id IS NOT NULL;
326	CREATE INDEX seats_by_booking ON seats (current_booking_id) WHERE current_booking_id IS NOT NULL;
327	
328	CREATE TABLE hold_seats (
329	  hold_id  uuid NOT NULL,
330	  event_id uuid NOT NULL,
331	  seat_id  text NOT NULL,
332	  PRIMARY KEY (hold_id, seat_id),
333	  FOREIGN KEY (event_id, hold_id) REFERENCES holds (event_id, id),          -- same event
334	  FOREIGN KEY (event_id, seat_id) REFERENCES seats (event_id, seat_id)
335	);
336	CREATE INDEX hold_seats_by_seat ON hold_seats (event_id, seat_id);
337	
338	CREATE TABLE idempotency_keys (
339	  user_id         varchar(50)  NOT NULL,
340	  key             varchar(255) NOT NULL,
341	  request_hash    varchar(64)  NOT NULL,
342	  response_status smallint,                         -- NULL until the response is stored (savepoint flow)
343	  response_body   jsonb,
344	  created_at      timestamptz  NOT NULL DEFAULT now(),
345	  PRIMARY KEY (user_id, key)
346	);
347	CREATE INDEX idempotency_cleanup ON idempotency_keys (created_at);
348	-- Lookups treat rows older than 24 h as absent; the worker cleanup only reclaims space.
349	```
350	
351	### Review notes (the schema stays as is; these rules go into the code)
352	
353	I checked it on postgres:17-alpine. It applies cleanly; `seat_id` generates as `B-10-7`; the 10-minute CHECK passes when both values come from one `clock_timestamp()`; the offer FK rejects an offer to a different user than the entry's; the seed expression gives 17:00Z.
354	
355	1. **Compute `created_at` and `expires_at` in SQL only.** A JS `Date` has millisecond precision, Postgres has microseconds. I checked that a JS-derived value breaks the CHECK.
356	2. **Tests that "reach expiry" must shift both columns in one UPDATE**, otherwise the CHECK rejects it:
357	   `UPDATE holds SET created_at = t - interval '10 minutes', expires_at = t FROM (SELECT clock_timestamp() + $delay AS t) c WHERE id = $1`.
358	3. **Use the seat lock order key: the PK `(section, row_number, seat_number)`**, everywhere. Sorting `seat_id` as text would put `B-10-1` before `B-2-1`. That would still be consistent, but there must be exactly one order, and the PK is it.
359	4. **Lock rows with `FOR NO KEY UPDATE`, never `FOR UPDATE`.** Every FK check (hold_seats→seats, seats→holds, bookings→holds, holds→waitlist_entries) takes `FOR KEY SHARE` on the row it references. `FOR UPDATE` conflicts with that lock; `FOR NO KEY UPDATE` does not. Every update we make changes non-key columns only.
360	5. **`seats.updated_at` has no trigger.** Every seat UPDATE sets it to `clock_timestamp()` in code.
361	6. **Composite FKs are MATCH SIMPLE.** When `waitlist_entry_id` is NULL, the offer FK is not checked. That is intended for user holds.
362	7. **Nothing ties `seats.current_hold_id` to `hold_seats`.** That consistency is a code invariant: confirm asserts the row count, and the load script's consistency query checks it.
363	8. **The double-booking check is meaningful.** `bookings ⋈ hold_seats GROUP BY event_id, seat_id HAVING count(*) > 1` is not protected by any constraint, so it can actually find something.
364	9. **`idempotency_keys.created_at` defaults to `now()`.** The code always sets `clock_timestamp()` explicitly.
365	
366	## 3. Lock order (global)
367	
368	Every transaction acquires locks in this order, skipping the steps it doesn't need:
369	
370	0. **Idempotency key row**: the claim INSERT (§4.6) is the first statement of the API transactions that take a key. Only requests with the same user and key contend on it.
371	1. **Hold row(s)**: `SELECT ... FROM holds ... FOR NO KEY UPDATE`.
372	2. **Section advisory locks**: `pg_advisory_xact_lock(hashtext(event_id || ':' || section))`, in alphabetical section order. Only the worker takes these.
373	3. **Seat rows**: one `SELECT ... ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`, which locks every seat the transaction will touch, before any seat UPDATE.
374	4. **Waitlist entry rows**: `FOR NO KEY UPDATE`, in `seq` order. Only the worker and waitlist cancel take these.
375	5. **INSERT of new hold rows.** This takes the `holds_one_active_per_user` index entry.
376	
377	The rules that follow from this order:
378	
379	- **A seat UPDATE never comes before the sorted seat SELECT of the same transaction.**
380	  - The earlier design (update the released seats, then lock the free seats) deadlocks.
381	  - Scenario: create-hold holds B-1-1 and waits on B-9-1. The worker holds B-9-1 from its release UPDATE and waits on B-1-1.
382	- **A hold INSERT always comes after the seat locks.**
383	  - Otherwise create-hold for user U holds U's pending entry in the unique index and waits on a seat, while the worker holds that seat and waits on U's index entry to create U's offer.
384	- **Create-hold lazily expires the user's own old hold before it locks any seat.** That puts the hold row first, matching the order above.
385	
386	## 4. Transactions, step by step
387	
388	All transactions run at READ COMMITTED.
389	
390	### 4.1 Request pipeline (API), in order
391	
392	1. **X-User-Id:** present and 1–50 characters (counted as code points), otherwise 400 INVALID_REQUEST. Not counted toward R8.
393	2. **Idempotency lookup** (POST /holds and POST /holds/:id/confirm, only when an Idempotency-Key is present): the read-only lookup in §4.6. It either replays the stored response, returns 422, or lets the request continue.
394	3. **Rate limiter** (POST /holds only, §4.7). Every hold request that gets here counts, including ones that later end in 400. A replay never gets here.
395	4. **Request validation:**
396	   - eventId exists, else 404 EVENT_NOT_FOUND.
397	   - seatIds: 1–6 items, no duplicates, each matching `^[A-E]-(10|[1-9])-(10|[1-9])$`, else 400.
398	   - holdId is a uuid, else 404.
399	   - Idempotency-Key, if present, is 1–255 characters, else 400. An over-long key simply isn't found by the lookup in step 2.
400	   - No 400 is ever stored under an idempotency key.
401	   - A malformed JSON body is rejected by Nest's body parser before step 1, so it doesn't count toward R8.
402	5. **Business transaction**, which includes the idempotency claim when a key is present.
403	
404	### 4.2 Create hold — `POST /events/:eventId/holds`
405	
406	```
407	BEGIN
408	  [key] claim idempotency row (§4.6); SAVEPOINT biz
409	  1. UPDATE holds SET status='expired'
410	       WHERE event_id=$e AND user_id=$u AND status='active' AND expires_at <= clock_timestamp()
411	     -- lazy expiry of the user's own dead hold; locks that hold row before any seat
412	  2. SELECT 1 FROM holds WHERE event_id=$e AND user_id=$u AND status='active'
413	     -> found: 409 ACTIVE_HOLD_EXISTS
414	  3. SELECT seat_id, current_hold_id, current_booking_id FROM seats
415	       WHERE event_id=$e AND seat_id = ANY($ids)
416	       ORDER BY section, row_number, seat_number FOR NO KEY UPDATE
417	     -> any row with current_hold_id or current_booking_id set:
418	        409 SEAT_UNAVAILABLE, "unavailable" = every such seat
419	        (a seat bound to a dead, unreleased hold counts as unavailable: it belongs to the waitlist first)
420	  4. INSERT INTO holds (event_id, user_id, created_at, expires_at)
421	       SELECT $e, $u, t, t + interval '10 minutes' FROM (SELECT clock_timestamp() AS t) c
422	       RETURNING id, expires_at
423	     -> 23505 on holds_one_active_per_user: 409 ACTIVE_HOLD_EXISTS (step 2 raced)
424	  5. INSERT INTO hold_seats (hold_id, event_id, seat_id) ...one row per seat
425	  6. UPDATE seats SET current_hold_id=$h, updated_at=clock_timestamp()
426	       WHERE event_id=$e AND seat_id = ANY($ids)          -- assert rowcount = n
427	  [key] store response (success, or the 409 after ROLLBACK TO SAVEPOINT biz)
428	COMMIT -> 201 { holdId, seatIds, status: "active", expiresAt }
429	```
430	
431	Without a key, a business error is a plain ROLLBACK.
432	
433	### 4.3 Confirm — `POST /holds/:holdId/confirm`
434	
435	```
436	BEGIN
437	  [key] claim; SAVEPOINT biz
438	  1. SELECT user_id, status FROM holds WHERE id=$h FOR NO KEY UPDATE
439	     -> missing or user_id <> $u: 404 HOLD_NOT_FOUND
440	     -> status 'expired': 409 HOLD_EXPIRED
441	     -> status 'confirmed' or 'cancelled': 409 HOLD_NOT_ACTIVE
442	  2. UPDATE holds SET status='confirmed'
443	       WHERE id=$h AND status='active' AND expires_at > clock_timestamp()
444	     -> 0 rows: 409 HOLD_EXPIRED
445	  3. INSERT INTO bookings (event_id, hold_id, user_id) RETURNING id
446	  4. UPDATE seats SET current_booking_id=$b, current_hold_id=NULL, updated_at=clock_timestamp()
447	       WHERE event_id=$e AND current_hold_id=$h
448	     -> rowcount <> count(hold_seats of $h): throw (500, full rollback; an invariant broke)
449	  [key] store response
450	COMMIT -> 200 { bookingId, seatIds }
451	```
452	
453	**The expiry decision is made in the step-2 UPDATE, a separate statement that runs after the lock is held.** This means `clock_timestamp()` is read after any lock wait, not before it. The lock serializes confirm against the worker on the same hold row: whichever transaction locks the row first wins, and the other one sees the winner's committed status.
454	
455	### 4.4 Cancel — `DELETE /holds/:holdId`
456	
457	```
458	BEGIN
459	  1. SELECT user_id FROM holds WHERE id=$h FOR NO KEY UPDATE
460	     -> missing or not mine: 404 HOLD_NOT_FOUND
461	  2. UPDATE holds SET status='cancelled'
462	       WHERE id=$h AND status='active' AND expires_at > clock_timestamp()
463	     -> 0 rows: 409 HOLD_NOT_ACTIVE (already confirmed, cancelled, expired, or past expiry)
464	COMMIT -> 204
465	```
466	
467	Seats are not touched. This is how the R6/R7 conflict is resolved: the hold ends at once, and the worker releases the seats, waitlist first, within one poll interval of 500 ms. Until then the seats show as "held".
468	
469	### 4.5 Worker: release + offer (one transaction per hold)
470	
471	**Sweeper loop**, running in each of the 2 worker processes:
472	
473	```
474	loop:
475	  BEGIN
476	  SELECT id FROM holds
477	    WHERE ((status='active' AND expires_at <= clock_timestamp())
478	        OR (status IN ('expired','cancelled') AND released_at IS NULL))
479	      AND id <> ALL($poisoned)
480	    ORDER BY (status <> 'cancelled'), expires_at LIMIT 1   -- cancelled first: they don't queue behind overdue expiries
481	    FOR NO KEY UPDATE SKIP LOCKED
482	  none -> COMMIT, sleep 500 ms
483	  else -> releaseSteps(id); COMMIT
484	  error -> ROLLBACK; attempts[id]++; on the 3rd failure add id to $poisoned and log an error
485	```
486	
487	**Poison rows:** attempts are counted in memory, per worker process. Excluding a poisoned id from the claim stops it from being picked first forever. There is no counter table.
488	
489	**`ReleaseService.releaseHold(holdId, hooks?)`** is used by T2, T3 and the worker's fault mode. It runs the same steps in its own transaction, but claims the hold by id with a blocking lock instead of `SKIP LOCKED`.
490	
491	**`releaseSteps`**, run with the hold row already locked:
492	
493	```
494	1. UPDATE holds SET status='expired'
495	     WHERE id=$h AND status='active' AND expires_at <= clock_timestamp()
496	   SELECT status, released_at FROM holds WHERE id=$h
497	   -> status 'active' (not due) or 'confirmed', or released_at set: no-op, return
498	2. sections = SELECT DISTINCT s.section FROM hold_seats hs JOIN seats s USING (event_id, seat_id)
499	              WHERE hs.hold_id=$h ORDER BY 1
500	3. pg_advisory_xact_lock per section, in order
501	   -- Serializes two releases in the same section. Without it, the second worker's seat SELECT
502	   -- could start before the first commits, miss the seats the first returned to sale, and
503	   -- under-count what fits. The second release must see the first one's result.
504	4. SELECT ... FROM seats
505	     WHERE event_id=$e AND section = ANY($sections)
506	       AND (current_hold_id=$h OR (current_hold_id IS NULL AND current_booking_id IS NULL))
507	     ORDER BY section, row_number, seat_number FOR NO KEY UPDATE
508	   -- ONE sorted lock over the released seats and the free seats, before any seat write
509	5. UPDATE seats SET current_hold_id=NULL, updated_at=clock_timestamp()
510	     WHERE event_id=$e AND current_hold_id=$h
511	6. for each section s (in order):
512	     free = locked seats in s that are now free (in memory)
513	     SELECT id, user_id, requested_seat_count FROM waitlist_entries
514	       WHERE event_id=$e AND section=s AND status='waiting'
515	       ORDER BY seq FOR NO KEY UPDATE                       -- serializes against waitlist cancel
516	     for each entry, in seq order:
517	       if count > |free|: skip (a later, smaller entry may still fit)
518	       seats = lowest row that has `count` consecutive free seat numbers (lowest numbers first),
519	               else the first `count` free seats in lock order
520	       SAVEPOINT offer
521	         INSERT holds (event_id, user_id, waitlist_entry_id, created_at, expires_at)  -- clock_timestamp() pattern
522	           -> 23505 on holds_one_active_per_user: ROLLBACK TO SAVEPOINT offer; skip (entry stays waiting)
523	         INSERT hold_seats ...
524	         UPDATE seats SET current_hold_id=$offer, updated_at=clock_timestamp() WHERE ...
525	         UPDATE waitlist_entries SET status='offered', offered_at=clock_timestamp() WHERE id=$entry
526	       RELEASE SAVEPOINT offer
527	       hooks.afterFirstOffer?.()        -- T3: throws (throw variant) or SIGKILLs the process (kill variant), before commit
528	       free -= seats
529	7. UPDATE holds SET released_at=clock_timestamp() WHERE id=$h
530	```
531	
532	Any seats still free at commit are back on sale.
533	
534	**Why each piece happens exactly once:**
535	
536	- Everything above is one transaction, so a throw or a crash at any line rolls all of it back.
537	- `released_at` is the guard: a second run on the same hold is a no-op.
538	- `UNIQUE(holds.waitlist_entry_id)` stops a second offer to the same entry, even if the code is wrong.
539	- The single seat column stops a seat from going to two entries.
540	- Delivery is at least once (the sweeper picks up anything left behind). The effects happen exactly once.
541	
542	**Postgres setting:** `idle_in_transaction_session_timeout=30s`. Without it, a worker that hangs mid-transaction, instead of dying, keeps the hold row locked, `SKIP LOCKED` skips the row, and its seats stay held until TCP gives up on the connection.
543	
544	**Other worker duty:** every 10 minutes, `DELETE FROM idempotency_keys WHERE created_at < clock_timestamp() - interval '24 hours'`. Both workers may run it; that's harmless.
545	
546	### 4.6 Idempotency (POST /holds, POST /holds/:id/confirm)
547	
548	- **Hash:** `request_hash = sha256(method + ' ' + path-with-ids + '\n' + canonicalJSON(body))`.
549	  - canonicalJSON sorts object keys and keeps arrays as sent, so seat order matters.
550	  - A missing body counts as `{}`.
551	- **Lookup (read-only, before the limiter, outside any transaction):**
552	  `SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE user_id=$u AND key=$k AND created_at > clock_timestamp() - interval '24 hours'`
553	  - same hash: replay the stored status and body (no rate limit, no business logic).
554	  - different hash: 422 IDEMPOTENCY_KEY_REUSED.
555	  - not found (keys older than 24 h count as absent): continue.
556	- **Claim, the first statement of the business transaction:**
557	  ```
558	  INSERT INTO idempotency_keys (user_id, key, request_hash, created_at)
559	  VALUES ($u, $k, $hash, clock_timestamp())
560	  ON CONFLICT (user_id, key) DO UPDATE
561	    SET request_hash=EXCLUDED.request_hash, response_status=NULL, response_body=NULL, created_at=EXCLUDED.created_at
562	    WHERE idempotency_keys.created_at <= clock_timestamp() - interval '24 hours'
563	  RETURNING 1
564	  ```
565	
566	  - No row returned means a concurrent request with the same key committed first; this INSERT waited on its lock. ROLLBACK, run the lookup again, then replay or return 422.
567	- **`SAVEPOINT biz`, then the business steps:**
568	  - success: `UPDATE idempotency_keys SET response_status, response_body`.
569	  - domain error (404/409): `ROLLBACK TO SAVEPOINT biz`, then store the error response the same way.
570	  - unexpected error (500): full ROLLBACK, nothing stored, so a retry with the same key executes again.
571	- **"Identical"** means the same status code and the same body. The `X-Instance` header may differ between the two responses.
572	
573	### 4.7 Rate limiter (POST /holds)
574	
575	- **Key:** `rl:hold:{userId}`. A Lua script (atomic in Redis) runs:
576	  1. `TIME` → `now_ms`.
577	  2. `ZREMRANGEBYSCORE key -inf (now_ms - 60000)`.
578	  3. `n = ZCARD key`.
579	  4. If `n < 10`: `ZADD key now_ms "{now_ms}:{requestUuid}"` (a unique member, so same-millisecond requests aren't merged), `PEXPIRE key 60000`, and allow.
580	  5. Otherwise: `oldest = ZRANGE key 0 0 WITHSCORES`, `retryAfter = max(1, ceil((oldest + 60000 - now_ms) / 1000))`, and answer 429 RATE_LIMITED with `Retry-After`.
581	- 429s are not added to the window.
582	- **Redis down:** 503 on POST /holds (fail closed). This is assumption A21 below.
583	
584	### 4.8 Waitlist and reads
585	
586	- **Join:**
587	  - `INSERT waitlist_entries`; 23505 → 409 ALREADY_ON_WAITLIST.
588	  - Section must be A–E and count 1–6, else 400.
589	  - Position = `count(*)` of waiting entries in the section with `seq <= mine`.
590	  - Joining does not trigger matching.
591	- **Cancel:**
592	  - `UPDATE waitlist_entries SET status='cancelled', cancelled_at=clock_timestamp() WHERE id=$id AND user_id=$u AND status <> 'cancelled'`.
593	  - Not mine or missing → 404; otherwise 204. An already-cancelled entry also returns 204.
594	  - The UPDATE's row lock serializes it against the worker's entry lock.
595	- **Seats:** `held` if `current_hold_id` is set, `booked` if `current_booking_id` is set, `mine` if the current hold is mine, active and not past expiry, otherwise `free`.
596	- **GET /me:**
597	  - activeHold = `status='active' AND expires_at > clock_timestamp()`; `fromWaitlist = waitlist_entry_id IS NOT NULL`.
598	  - bookings = `{ bookingId, seatIds, createdAt }`.
599	  - waitlist = all of my entries; `position` is null unless the entry is waiting.
600	- **GET /events** (added): lists events, so the page finds the seeded fixed-UUID event.
601	- **GET /health:** pings Postgres and Redis and returns 200 with both statuses. Every response carries `X-Instance`.
602	
603	## 5. Rule -> mechanism -> test
604	
605	| Rule                        | Mechanism                                                                                                      | Proof                                                      |
606	| --------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
607	| R1 one owner per seat       | one `current_hold_id` column, `CHECK (hold XOR booking)`, sorted `FOR NO KEY UPDATE` on seats                  | T1; load script DB check                                   |
608	| R2 one active hold per user | `holds_one_active_per_user` partial unique index + lazy expiry in create-hold                                  | T4 (the 9 non-429s after the first get ACTIVE_HOLD_EXISTS) |
609	| R3 all or nothing           | lock all requested seats, check all, roll back, list every unavailable seat                                    | T1 (asserts the `unavailable` list)                        |
610	| R4 10 min, DB clock         | one `clock_timestamp()` for both columns + CHECK constraint                                                    | constraint itself; T5 checks `expiresAt`                   |
611	| R5 confirm vs expiry        | both lock the hold row; decision in a conditional UPDATE using `clock_timestamp()` after the lock              | T2 (50 runs, logs the confirm/expire split)                |
612	| R6 cancel                   | hold cancelled at once; worker releases                                                                        | T3 setup uses cancel                                       |
613	| R7 waitlist offers          | release + offer in one transaction; advisory lock per section; entry locks; adjacency picker                   | T3                                                         |
614	| R8 10/min across instances  | Redis Lua sliding window, Redis `TIME`                                                                         | T4                                                         |
615	| R9 idempotency              | Postgres key row claimed in the business transaction + savepoint; read-only replay before the limiter          | T5 (sequential and concurrent)                             |
616	| R10 2 workers, exactly once | 2 worker containers, `SKIP LOCKED` claim, single transaction, `released_at` guard, `UNIQUE(waitlist_entry_id)` | T3 (throw and SIGKILL variants), T2 (compose workers race too) |
617	
618	### Test notes
619	
620	- Every run generates a random suffix that is appended to every user id and idempotency key (user ids stay within 50 characters). Reruns within 60 s (rate limit) or 24 h (keys) therefore don't collide. The load script does the same.
621	- Each test file creates its own event and 500 seats by direct SQL. Business actions go through http://nginx. The DB is used only for setup, assertions and in-process worker calls.
622	- **T1:** 200 distinct users, `Promise.all` through nginx. Asserts exactly one 201 and 199 × 409 SEAT_UNAVAILABLE, and that both `X-Instance` values were seen.
623	- **T2:**
624	  - For each of 50 runs:
625	    - Create a hold.
626	    - Set its expiry to a random offset between -50 ms and +50 ms from now, shifting both timestamps in one UPDATE.
627	    - Immediately fire the HTTP confirm and `ReleaseService.releaseHold(id)` in the test process, at the same time. The compose workers race too.
628	  - **Past half (offset < 0):** the brief's literal case. Confirm must always get 409 HOLD_EXPIRED, and the seats must end up released.
629	  - **Future half (offset ≥ 0):** the real race. A release that isn't due yet is a no-op, and the compose workers expire the hold later if confirm loses.
630	  - After things settle, each run must end in exactly one of:
631	    - confirmed + booking + all its seats on `current_booking_id`;
632	    - expired + `released_at` + no booking + no seat pointing at the hold.
633	  - Print the confirm/expire split for each half. If the future half is 100% one way, the test isn't racing anything.
634	- **T3 setup (both variants):** section B full except for a user hold on 4 seats; waitlist entries w1(2), w2(2), w3(3); then cancel the hold.
635	- **Invariants (both variants):**
636	  - each seat appears in at most one active hold;
637	  - every entry has at most one offer hold;
638	  - w1 and w2 are offered, w3 is still waiting;
639	  - the seats are consistent with hold_seats;
640	  - the hold has `released_at` set.
641	- **T3, throw variant:**
642	  - Immediately after the cancel, call `releaseHold(id, { afterFirstOffer: throw })` in the test process. Assert the hook fired.
643	  - Call `releaseHold(id)` again: this is the restart. Then check the invariants.
644	- **T3, SIGKILL variant:**
645	  - Immediately after the cancel, spawn `node dist/worker.main.js` with `FAULT_KILL_HOLD_ID=<id>`.
646	  - Assert the child exited with signal SIGKILL. That proves it died after the first offer write and before commit.
647	  - Then wait (up to 5 s) for the compose workers to complete the release, and check the invariants.
648	- **If a compose worker got there first** (the hook didn't fire, or the child exited 0 because the hold was already released), repeat the scenario, up to 5×. This applies to both variants.
649	- **T4:**
650	  - 15 requests from one user via nginx, concurrently.
651	  - Exactly 10 non-429s and 5 × 429 with `Retry-After` between 1 and 60.
652	  - Both instances seen.
653	- **T5:**
654	  - The same body and key, sent twice sequentially, then twice concurrently with a new key.
655	  - Identical status and body, and exactly one hold row in the DB.
656	
657	### Load script
658	
659	- 1,000 users start at random offsets within 10 s.
660	- Each user: GET seats → pick 1–4 random free seats → hold → confirm on 201.
661	- It prints:
662	  - seats booked;
663	  - double bookings, from the DB: `bookings ⋈ hold_seats` grouped by seat with count > 1, plus seats whose `current_booking_id` disagrees with hold_seats;
664	  - failures by error code;
665	  - p95 latency;
666	  - total time.
667	- It uses its own fresh event, so it can be re-run.
668	
669	## 6. Compose services and startup order
670	
671	| Service          | Image / command                                                                            | Depends on                                                  | Host port |
672	| ---------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | --------- |
673	| postgres         | postgres:17-alpine, `-c idle_in_transaction_session_timeout=30s`; healthcheck `pg_isready` | —                                                           | none      |
674	| redis            | redis:7-alpine; healthcheck `redis-cli ping`                                               | —                                                           | none      |
675	| migrate          | backend: `node-pg-migrate up`, then `node dist/seed.js` (idempotent, fixed event UUID); exits 0 | postgres healthy                                            | none      |
676	| api1, api2       | backend: `node dist/main.js`, `INSTANCE_ID=api1/api2`, pg pool 20; healthcheck `/health`   | migrate completed, redis healthy                            | none      |
677	| worker1, worker2 | backend: `node dist/worker.main.js` (Nest application context, no HTTP), `INSTANCE_ID=worker1/worker2`, pg pool 5; no healthcheck (no port) | migrate completed | none |
678	| nginx            | nginx:1.31-alpine, round robin (shared `zone`), keepalive (`keepalive_timeout 4s`, below Node's 5 s); upstreams re-resolved through Docker DNS (`resolver 127.0.0.11`, `server ... resolve`) so a recreated API container's new IP is picked up; default `proxy_next_upstream` (does not retry POSTs) | api1 + api2 healthy                                         | 8080      |
679	| web              | web image: `next start`, rewrites `/api/*` → `http://nginx/*`                              | nginx                                                       | 3000      |
680	| tools            | backend, profile `tools`: runs Vitest or the load script                                   | — (checks `/health` first, fails fast with a clear message) | none      |
681	
682	Startup order: postgres + redis → migrate → api ×2 + worker ×2 → nginx → web.
683	
684	Restart policy: every long-running service (postgres, redis, api1, api2, worker1, worker2, nginx, web) has `restart: unless-stopped`, so the whole stack comes back after a Docker restart. migrate (one-shot) and tools have none.
685	
686	Connection budget: 2×20 (api) + 2×5 (worker) + about 20 (tools) is under Postgres's default of 100 connections.
687	
688	`npm test` = `docker compose run --rm --build tools npm run test -w tests`. `npm run load` = `docker compose run --rm tools npm run load -w load`.
689	
690	## 7. Build order
691	
692	Each step ends with output shown to you, and you commit it.
693	
694	1. **Skeleton.**
695	   - Workspaces, Dockerfile, compose with every service.
696	   - nginx, migration 001 + seed, `/health` + `X-Instance`, a `worker.main.ts` stub (WorkerModule context whose sweeper only logs), a placeholder web page.
697	   - The `tools` service, with a smoke test that sees both instances.
698	   - Verified from clean: `docker compose down -v && docker compose up`.
699	2. **Reads:** GET /events, /events/:id, /events/:id/seats; the error format; the X-User-Id guard.
700	3. **Create hold**, then T1.
701	4. **Confirm, cancel, and the worker release** (no waitlist yet), then T2.
702	5. **Rate limiter**, then T4. Then **idempotency** (lookup before the limiter), then T5.
703	6. **Waitlist** join/cancel, GET /me, offers inside the release transaction, then T3: the throw variant, then the SIGKILL variant.
704	7. **Load script.** I'll ask before the first full run.
705	8. **Web page, time-boxed to 2 hours**, built in this priority order:
706	   1. seat grid with 1 s polling (plus the name field and the event time it needs);
707	   2. hold/confirm/cancel with the countdown;
708	   3. error messages for every code (including the 429 wait);
709	   4. the waitlist and the offer notice (plus the bookings list);
710	   5. EN/AR with RTL.
711	   Whatever doesn't fit in the 2 hours goes into the README's "skipped" section.
712	9. **DESIGN.md and README.**
713	   - "Where the AI was wrong" is kept up to date from step 1. Entries so far:
714	     - `AT TIME ZONE` without the `TIMESTAMP` keyword: you caught it by running it.
715	     - The worker's lock order deadlock: you caught it by reasoning about the lock order.
716	   - NOTIFY goes in DESIGN.md as a later improvement.
717	   - The README documents A27: a section can have free seats and waiting entries at the same time.
718	
719	## 8. Assumptions (go into the README)
720	
721	| #   | Assumption                                                                                                                                                         |
722	| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
723	| A1  | R6/R7 conflict: a cancel ends the hold at once; a worker releases the seats, waitlist first, within the 500 ms poll. Until then they show as "held".               |
724	| A2  | R4: a hold is logically dead at `expires_at` (confirm is rejected from that instant); the seats are physically released within one poll interval.                  |
725	| A3  | A seat bound to a dead hold that hasn't been released yet is not free to the public. It goes to the waitlist first.                                                |
726	| A4  | On release, the worker loops over waiting entries in join order and skips any that don't fit. Large groups can be starved; this follows from the brief's own rule. |
727	| A5  | "Fits the free seats" means all free seats in the section, not only the released ones.                                                                             |
728	| A6  | A waitlisted user who has an active hold (including one past expiry that hasn't been processed yet) is skipped and stays waiting.                                  |
729	| A7  | An entry stays `offered` after its offer expires or is confirmed; it gets no second offer. The user may join again.                                                |
730	| A8  | T4 "accepted" means "not 429": 10 non-429 responses and 5 × 429.                                                                                                   |
731	| A9  | Every POST /holds that passes the X-User-Id check counts toward R8, including ones that end in 400 or 409. Two exceptions: idempotent replays (answered before the limiter) and 429s (not added to the window). A malformed JSON body is rejected by the body parser before the X-User-Id check, so it doesn't count either. |
732	| A10 | 404/409 responses are stored and replayed under an idempotency key for 24 h; 400s, 429s and 500s are not stored.                                                   |
733	| A11 | An idempotency key is scoped to the user; the fingerprint includes the method and path. The 24 h runs from the first request; older keys count as absent.          |
734	| A12 | Confirming or cancelling someone else's hold → 404. Cancelling someone else's waitlist entry → 404. Cancelling an already-cancelled entry → 204.                   |
735	| A13 | A missing or empty X-User-Id, or one over 50 characters (counted as code points), → 400 INVALID_REQUEST. Exact match, not trimmed.                                 |
736	| A14 | Unknown eventId → 404 EVENT_NOT_FOUND (a new code).                                                                                                                |
737	| A15 | `bookings` in GET /me is `[{ bookingId, seatIds, createdAt }]`.                                                                                                    |
738	| A16 | The seed uses a fixed event UUID; GET /events is added so the page can find it.                                                                                    |
739	| A17 | Waitlist position is 1-based among waiting entries in that section, by join order; null once offered or cancelled.                                                 |
740	| A18 | Load script: 1,000 users start at random offsets within 10 s, on a fresh event each run.                                                                           |
741	| A19 | Cancelling a hold that is past expiry but not yet processed → 409 HOLD_NOT_ACTIVE.                                                                                 |
742	| A20 | A hold may span sections. On release, each affected section is matched separately, in alphabetical order.                                                          |
743	| A21 | Redis unavailable → POST /holds returns 503 (fail closed, because R8 is graded); other endpoints keep working.                            |
744	| A22 | Two concurrent first-time requests with the same key both pass the limiter (2 slots used); only one executes.                                                      |
745	| A23 | "Identical responses" means the same status and body; `X-Instance` may differ.                                                                                     |
746	| A24 | Offer seats: the lowest row with enough consecutive seat numbers, lowest numbers first; otherwise the first free seats in (section, row, number) order.            |
747	| A25 | Poison holds: skipped after 3 failed attempts per worker process (so up to 6 in total), logged as errors; the count resets on restart.                             |
748	| A26 | Seat ids in the hold response follow the request order.                                                                                                            |
749	| A27 | Joining a waitlist does not trigger matching; matching runs only when seats are released. A section can therefore have free seats and waiting entries at the same time, until the next release in that section. Also documented in the README. |
750
````

**Tool call: Bash**

```
{
  "command": "git log --stat --oneline | head -80 && cat .claude/rules/*.md && ls -a && cat package.json && find apps/backend -path '*/node_modules' -prune -o -path '*/dist' -prune -o -type f -print && ls tests",
  "description": "Show history, rules and backend file list"
}
```

**Tool result:**

```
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
.claude/
.git/
ai-session/
apps/
nginx/
node_modules/
tests/
.dockerignore  73B
.gitignore  102B
.prettierignore  61B
.prettierrc  73B
CLAUDE.local.md  349B
CLAUDE.md  1.3K
Dockerfile  540B
PLAN.md  40.3K
README.md  422B
TASK.md  11.0K
docker-compose.yml  2.2K
package-lock.json  147.9K
package.json  356B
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
apps/backend/package.json
apps/backend/src/config/config.module.ts
apps/backend/src/seed.ts
apps/backend/src/health.controller.ts
apps/backend/src/app.module.ts
apps/backend/src/main.ts
apps/backend/src/worker.main.ts
apps/backend/src/db/db.module.ts
apps/backend/src/redis.module.ts
apps/backend/src/worker/sweeper.service.ts
apps/backend/src/worker/worker.module.ts
apps/backend/src/seed-event.ts
apps/backend/tsconfig.json
apps/backend/migrations/001_init.sql
global-setup.ts  313B
helpers.ts  62B
package.json  157B
smoke.test.ts  583B
vitest.config.ts  127B
```

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking/apps/backend && for f in package.json tsconfig.json src/*.ts src/config/*.ts src/db/*.ts src/worker/*.ts; do echo \"=== $f\"; cat $f; done; cd ../..; for f in tests/*.ts tests/package.json docker-compose.yml Dockerfile nginx/nginx.conf README.md; do echo \"=== $f\"; cat $f; done",
  "description": "Read backend source, tests and compose files"
}
```

**Tool result:**

````
=== package.json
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
=== tsconfig.json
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
=== src/app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module';
import { DbModule } from './db/db.module';
import { HealthController } from './health.controller';
import { RedisModule } from './redis.module';

@Module({
  imports: [ConfigModule, DbModule, RedisModule],
  controllers: [HealthController],
})
export class AppModule {}
=== src/health.controller.ts
import { Controller, Get, Inject } from '@nestjs/common';
import Redis from 'ioredis';
import { Pool } from 'pg';

@Controller()
export class HealthController {
  constructor(
    @Inject(Pool) private readonly pool: Pool,
    @Inject(Redis) private readonly redis: Redis,
  ) {}

  // Always 200, as the API spec requires; the body says which connection is down.
  @Get('health')
  async health() {
    const [postgres, redis] = await Promise.all([
      this.pool.query('SELECT 1').then(
        () => 'ok',
        () => 'down',
      ),
      this.redis.ping().then(
        () => 'ok',
        () => 'down',
      ),
    ]);
    return { postgres, redis };
  }
}
=== src/main.ts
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
=== src/redis.module.ts
import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { required } from './config/config.module';

@Global()
@Module({
  providers: [
    {
      provide: Redis,
      // fail a command after one reconnect attempt instead of queueing it forever
      useFactory: () => new Redis(required('REDIS_URL'), { maxRetriesPerRequest: 1 }),
    },
  ],
  exports: [Redis],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(Redis) private readonly redis: Redis) {}

  onApplicationShutdown() {
    this.redis.disconnect();
  }
}
=== src/seed-event.ts
// Fixed id so the seed is idempotent and the page can find the event (PLAN.md A16).
export const SEED_EVENT_ID = '00000000-0000-4000-8000-000000000001';
=== src/seed.ts
import { Client } from 'pg';
import { SEED_EVENT_ID } from './seed-event';

async function seed() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO events (id, name, starts_at, timezone)
       VALUES ($1, 'Summer Concert', TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman', 'Asia/Amman')
       ON CONFLICT (id) DO NOTHING`,
      [SEED_EVENT_ID],
    );
    const seats = await client.query(
      `INSERT INTO seats (event_id, section, row_number, seat_number)
       SELECT $1, s, r, n
       FROM unnest(ARRAY['A','B','C','D','E']) s, generate_series(1, 10) r, generate_series(1, 10) n
       ON CONFLICT DO NOTHING`,
      [SEED_EVENT_ID],
    );
    await client.query('COMMIT');
    console.log(`seed: event ${SEED_EVENT_ID}, ${seats.rowCount} seats inserted`);
  } finally {
    await client.end();
  }
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
=== src/worker.main.ts
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { SweeperService } from './worker/sweeper.service';
import { WorkerModule } from './worker/worker.module';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  app.get(SweeperService).start();
}

void bootstrap();
=== src/config/config.module.ts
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
=== src/db/db.module.ts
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
=== src/worker/sweeper.service.ts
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
=== src/worker/worker.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module';
import { DbModule } from '../db/db.module';
import { SweeperService } from './sweeper.service';

@Module({
  imports: [ConfigModule, DbModule],
  providers: [SweeperService],
})
export class WorkerModule {}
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
export const API_URL = process.env.API_URL ?? 'http://nginx';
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
=== tests/vitest.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { globalSetup: './global-setup.ts' },
});
=== tests/package.json
{
  "name": "tests",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest run"
  },
  "devDependencies": {
    "vitest": "^5.1.2"
  }
}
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
=== nginx/nginx.conf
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
=== README.md
# Event Seat Booking Service

A seat booking backend (NestJS, PostgreSQL, Redis), background workers and a Next.js page for one event, built as a take-home task.

The task brief is not included in this repository.

## Run

```sh
docker compose up
```

- API (nginx in front of two instances): http://localhost:8080
- Web page: http://localhost:3000

Tests run in a container against the running stack:

```sh
npm test
```
````

**Tool call: Bash**

```
{
  "command": "docker compose ps --format '{{.Service}} {{.State}}'; grep -rn \"entity.parse\\|bodyParser\\|registerParserMiddleware\" node_modules/@nestjs/platform-express/adapters/express-adapter.js node_modules/@nestjs/core/nest-application.js | head -20; ls tests/node_modules 2>/dev/null | head; cat .prettierignore",
  "description": "Check stack state and how Nest registers the body parser"
}
```

**Tool result:**

```
api1 running
api2 running
nginx running
postgres running
redis running
web running
worker1 running
worker2 running
node_modules/@nestjs/platform-express/adapters/express-adapter.js:466:    registerParserMiddleware(prefix, rawBody) {
node_modules/@nestjs/platform-express/adapters/express-adapter.js:467:        const bodyParserJsonOptions = getBodyParserOptions('json', rawBody);
node_modules/@nestjs/platform-express/adapters/express-adapter.js:468:        const bodyParserUrlencodedOptions = getBodyParserOptions('urlencoded', rawBody, { extended: true });
node_modules/@nestjs/platform-express/adapters/express-adapter.js:470:            jsonParser: express.json(bodyParserJsonOptions),
node_modules/@nestjs/platform-express/adapters/express-adapter.js:471:            urlencodedParser: express.urlencoded(bodyParserUrlencodedOptions),
node_modules/@nestjs/core/nest-application.js:134:            const useBodyParser = this.appOptions && this.appOptions.bodyParser !== false;
node_modules/@nestjs/core/nest-application.js:135:            useBodyParser && this.registerParserMiddleware();
node_modules/@nestjs/core/nest-application.js:153:    registerParserMiddleware() {
node_modules/@nestjs/core/nest-application.js:156:        this.httpAdapter.registerParserMiddleware(prefix, rawBody);
ai-session/
dist/
.next/
coverage/
package-lock.json
PLAN.md
```

## Claude

I've read TASK.md, PLAN.md, the rules and the step-1 code. Next I'm writing the guard, the error filter and the events controller, then testing them against the stack.

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking/apps/backend/src && mkdir -p http && cat > http/api-error.ts <<'EOF'\nimport { HttpException } from '@nestjs/common';\n\n// A domain error with one of the API's error codes; HttpErrorFilter renders it.\nexport class ApiError extends HttpException {\n  constructor(\n    status: number,\n    readonly code: string,\n    message: string,\n  ) {\n    super(message, status);\n  }\n}\nEOF\ncat > http/http-error.filter.ts <<'EOF'\nimport { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';\nimport type { Response } from 'express';\nimport { ApiError } from './api-error';\n\n// Every error leaves the API as { error: { code, message } }, including Nest's own\n// (unknown route) and the body parser's (malformed JSON).\n@Catch()\nexport class HttpErrorFilter implements ExceptionFilter {\n  private readonly logger = new Logger(HttpErrorFilter.name);\n\n  catch(exception: unknown, host: ArgumentsHost) {\n    const res = host.switchToHttp().getResponse<Response>();\n    const { status, code, message } = this.describe(exception);\n    res.status(status).json({ error: { code, message } });\n  }\n\n  private describe(exception: unknown) {\n    if (exception instanceof ApiError) {\n      return { status: exception.getStatus(), code: exception.code, message: exception.message };\n    }\n    // Nest's own exceptions, and body-parser errors (they carry a 4xx `status`)\n    const status =\n      exception instanceof HttpException\n        ? exception.getStatus()\n        : ((exception as { status?: unknown })?.status ?? 500);\n    if (typeof status === 'number' && status >= 400 && status < 500) {\n      const code = status === 404 ? 'NOT_FOUND' : 'INVALID_REQUEST';\n      return { status, code, message: (exception as Error).message };\n    }\n    this.logger.error(exception);\n    return { status: 500, code: 'INTERNAL_ERROR', message: 'Internal server error' };\n  }\n}\nEOF\ncat > http/user-id.guard.ts <<'EOF'\nimport { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';\nimport type { Request } from 'express';\nimport { HealthController } from '../health.controller';\nimport { ApiError } from './api-error';\n\n// PLAN.md §4.1 step 1: X-User-Id is 1-50 characters, counted as code points, not trimmed.\n// /health is exempt: Docker's healthcheck calls it without a user.\n@Injectable()\nexport class UserIdGuard implements CanActivate {\n  canActivate(context: ExecutionContext) {\n    if (context.getClass() === HealthController) return true;\n    const userId = context.switchToHttp().getRequest<Request>().header('x-user-id');\n    const length = userId === undefined ? 0 : [...userId].length;\n    if (length < 1 || length > 50) {\n      throw new ApiError(400, 'INVALID_REQUEST', 'X-User-Id header must be 1 to 50 characters');\n    }\n    return true;\n  }\n}\nEOF\ncat > events.controller.ts <<'EOF'\nimport { Controller, Get, Headers, Inject, Param } from '@nestjs/common';\nimport { Pool } from 'pg';\nimport { ApiError } from './http/api-error';\n\nconst UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;\n\nconst EVENT_COLUMNS = `\n  e.id, e.name, e.starts_at AS \"startsAt\", e.timezone,\n  ARRAY(SELECT DISTINCT section::text FROM seats WHERE event_id = e.id ORDER BY 1) AS sections`;\n\n@Controller('events')\nexport class EventsController {\n  constructor(@Inject(Pool) private readonly pool: Pool) {}\n\n  @Get()\n  async list() {\n    const { rows } = await this.pool.query(\n      `SELECT ${EVENT_COLUMNS} FROM events e ORDER BY e.starts_at, e.id`,\n    );\n    return rows;\n  }\n\n  @Get(':eventId')\n  async get(@Param('eventId') eventId: string) {\n    return this.findEvent(eventId);\n  }\n\n  // Status rules: PLAN.md §4.8. A hold past its expiry shows as \"held\" even to its owner.\n  @Get(':eventId/seats')\n  async seats(@Param('eventId') eventId: string, @Headers('x-user-id') userId: string) {\n    if (!UUID.test(eventId)) throw eventNotFound();\n    const { rows } = await this.pool.query(\n      `SELECT s.seat_id AS \"seatId\", s.section, s.row_number AS \"row\", s.seat_number AS \"number\",\n              CASE\n                WHEN s.current_booking_id IS NOT NULL THEN 'booked'\n                WHEN h.user_id = $2 AND h.status = 'active' AND h.expires_at > clock_timestamp() THEN 'mine'\n                WHEN s.current_hold_id IS NOT NULL THEN 'held'\n                ELSE 'free'\n              END AS status\n         FROM seats s\n         LEFT JOIN holds h ON h.id = s.current_hold_id\n        WHERE s.event_id = $1\n        ORDER BY s.section, s.row_number, s.seat_number`,\n      [eventId, userId],\n    );\n    // An event always has seats, so only an empty result needs the existence check.\n    if (rows.length === 0) await this.findEvent(eventId);\n    return rows;\n  }\n\n  private async findEvent(eventId: string) {\n    if (!UUID.test(eventId)) throw eventNotFound();\n    const { rows } = await this.pool.query(`SELECT ${EVENT_COLUMNS} FROM events e WHERE e.id = $1`, [\n      eventId,\n    ]);\n    if (rows.length === 0) throw eventNotFound();\n    return rows[0];\n  }\n}\n\nfunction eventNotFound() {\n  return new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found');\n}\nEOF\ncat > app.module.ts <<'EOF'\nimport { Module } from '@nestjs/common';\nimport { APP_FILTER, APP_GUARD } from '@nestjs/core';\nimport { ConfigModule } from './config/config.module';\nimport { DbModule } from './db/db.module';\nimport { EventsController } from './events.controller';\nimport { HealthController } from './health.controller';\nimport { HttpErrorFilter } from './http/http-error.filter';\nimport { UserIdGuard } from './http/user-id.guard';\nimport { RedisModule } from './redis.module';\n\n@Module({\n  imports: [ConfigModule, DbModule, RedisModule],\n  controllers: [HealthController, EventsController],\n  providers: [\n    { provide: APP_GUARD, useClass: UserIdGuard },\n    { provide: APP_FILTER, useClass: HttpErrorFilter },\n  ],\n})\nexport class AppModule {}\nEOF\ncd .. && ls ../../node_modules/@types | grep -i express; npx tsc -p tsconfig.json --noEmit && echo TSC OK",
  "description": "Write guard, error filter, events controller and wire them up"
}
```

**Tool result:**

```
Exit code 1
src/http/http-error.filter.ts(2,31): error TS7016: Could not find a declaration file for module 'express'. '/home/own/shlenpower-seat-booking/node_modules/express/index.js' implicitly has an 'any' type.
  Try `npm i --save-dev @types/express` if it exists or add a new declaration (.d.ts) file containing `declare module 'express';`
src/http/user-id.guard.ts(2,30): error TS7016: Could not find a declaration file for module 'express'. '/home/own/shlenpower-seat-booking/node_modules/express/index.js' implicitly has an 'any' type.
  Try `npm i --save-dev @types/express` if it exists or add a new declaration (.d.ts) file containing `declare module 'express';`
```

## Claude

No `@types/express` installed. Instead of adding a dependency, I'll use Nest's `HttpAdapterHost` and Node's `IncomingMessage` types.

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking/apps/backend && python3 - <<'EOF'\nimport re\np='src/http/http-error.filter.ts'\ns=open(p).read()\ns=s.replace(\"import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';\\nimport type { Response } from 'express';\\n\",\n\"import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';\\nimport { HttpAdapterHost } from '@nestjs/core';\\n\")\ns=s.replace(\"\"\"  private readonly logger = new Logger(HttpErrorFilter.name);\n\n  catch(exception: unknown, host: ArgumentsHost) {\n    const res = host.switchToHttp().getResponse<Response>();\n    const { status, code, message } = this.describe(exception);\n    res.status(status).json({ error: { code, message } });\n  }\"\"\",\"\"\"  private readonly logger = new Logger(HttpErrorFilter.name);\n\n  constructor(private readonly adapterHost: HttpAdapterHost) {}\n\n  catch(exception: unknown, host: ArgumentsHost) {\n    const { status, code, message } = this.describe(exception);\n    const res = host.switchToHttp().getResponse();\n    this.adapterHost.httpAdapter.reply(res, { error: { code, message } }, status);\n  }\"\"\")\nopen(p,'w').write(s)\np='src/http/user-id.guard.ts'\ns=open(p).read()\ns=s.replace(\"import type { Request } from 'express';\",\"import type { IncomingMessage } from 'node:http';\")\ns=s.replace(\"const userId = context.switchToHttp().getRequest<Request>().header('x-user-id');\",\"const userId = context.switchToHttp().getRequest<IncomingMessage>().headers['x-user-id'];\")\nopen(p,'w').write(s)\nEOF\nnpx tsc -p tsconfig.json --noEmit && echo TSC OK",
  "description": "Switch to adapter reply and node http types, typecheck"
}
```

**Tool result:**

```
TSC OK
```

## Claude

Typecheck passes. Rebuilding the stack so the APIs run the new code:

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking && docker compose up -d --build 2>&1 | tail -5 && docker compose ps --format '{{.Service}} {{.Status}}'",
  "description": "Rebuild and restart the compose stack",
  "timeout": 600000
}
```

**Tool result:**

```
 Container shlenpower-seat-booking-api1-1 Waiting 
 Container shlenpower-seat-booking-api2-1 Waiting 
 Container shlenpower-seat-booking-worker1-1 Started 
 Container shlenpower-seat-booking-api2-1 Healthy 
 Container shlenpower-seat-booking-api1-1 Healthy 
api1 Up 2 seconds (healthy)
api2 Up 3 seconds (healthy)
nginx Up 13 minutes
postgres Up 22 minutes (healthy)
redis Up 22 minutes (healthy)
web Up 12 minutes
worker1 Up 2 seconds
worker2 Up 2 seconds
```

**Tool call: Bash**

```
{
  "command": "B=http://localhost:8080; E=00000000-0000-4000-8000-000000000001\nshow(){ echo; echo \"### $1\"; shift; curl -s -i \"$@\" | grep -iv '^\\(date\\|connection\\|keep-alive\\|server\\|etag\\)' ; echo; }\nshow \"GET /events\" -H 'X-User-Id: alice' $B/events\nshow \"GET /events/:id\" -H 'X-User-Id: alice' $B/events/$E\necho; echo \"### GET /events/:id/seats (first 3 + last of $(curl -s -H 'X-User-Id: alice' $B/events/$E/seats | python3 -c 'import json,sys;print(len(json.load(sys.stdin)))') seats)\"\ncurl -s -H 'X-User-Id: alice' $B/events/$E/seats | python3 -c 'import json,sys;d=json.load(sys.stdin);[print(json.dumps(x)) for x in d[:3]+d[-1:]]'\nshow \"missing X-User-Id\" $B/events\nshow \"51-char X-User-Id\" -H \"X-User-Id: $(printf 'a%.0s' $(seq 51))\" $B/events\nshow \"50-char X-User-Id (boundary, ok)\" -o /dev/null -w '%{http_code}\\n' -H \"X-User-Id: $(printf 'a%.0s' $(seq 50))\" $B/events\nshow \"unknown event id\" -H 'X-User-Id: alice' $B/events/00000000-0000-4000-8000-0000000000ff\nshow \"malformed event id\" -H 'X-User-Id: alice' $B/events/not-a-uuid/seats\nshow \"malformed JSON body\" -X POST -H 'X-User-Id: alice' -H 'Content-Type: application/json' -d '{\"seatIds\": [' $B/events/$E/holds\nshow \"unknown route\" -H 'X-User-Id: alice' $B/nope\nshow \"/health without X-User-Id\" $B/health",
  "description": "Curl every endpoint and error case through nginx"
}
```

**Tool result:**

```
### GET /events
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Content-Length: 166
X-Powered-By: Express
X-Instance: api1

[{"id":"00000000-0000-4000-8000-000000000001","name":"Summer Concert","startsAt":"2027-06-20T17:00:00.000Z","timezone":"Asia/Amman","sections":["A","B","C","D","E"]}]


### GET /events/:id
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Content-Length: 164
X-Powered-By: Express
X-Instance: api2

{"id":"00000000-0000-4000-8000-000000000001","name":"Summer Concert","startsAt":"2027-06-20T17:00:00.000Z","timezone":"Asia/Amman","sections":["A","B","C","D","E"]}


### GET /events/:id/seats (first 3 + last of 500 seats)
{"seatId": "A-1-1", "section": "A", "row": 1, "number": 1, "status": "free"}
{"seatId": "A-1-2", "section": "A", "row": 1, "number": 2, "status": "free"}
{"seatId": "A-1-3", "section": "A", "row": 1, "number": 3, "status": "free"}
{"seatId": "E-10-10", "section": "E", "row": 10, "number": 10, "status": "free"}

### missing X-User-Id
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8
Content-Length: 92
X-Powered-By: Express
X-Instance: api1

{"error":{"code":"INVALID_REQUEST","message":"X-User-Id header must be 1 to 50 characters"}}


### 51-char X-User-Id
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8
Content-Length: 92
X-Powered-By: Express
X-Instance: api2

{"error":{"code":"INVALID_REQUEST","message":"X-User-Id header must be 1 to 50 characters"}}


### 50-char X-User-Id (boundary, ok)
200


### unknown event id
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8
Content-Length: 64
X-Powered-By: Express
X-Instance: api2

{"error":{"code":"EVENT_NOT_FOUND","message":"Event not found"}}


### malformed event id
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8
Content-Length: 64
X-Powered-By: Express
X-Instance: api1

{"error":{"code":"EVENT_NOT_FOUND","message":"Event not found"}}


### malformed JSON body
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8
Content-Length: 77
X-Powered-By: Express
X-Instance: api2

{"error":{"code":"INVALID_REQUEST","message":"Unexpected end of JSON input"}}


### unknown route
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8
Content-Length: 59
X-Powered-By: Express
X-Instance: api1

{"error":{"code":"NOT_FOUND","message":"Cannot GET /nope"}}


### /health without X-User-Id
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Content-Length: 30
X-Powered-By: Express
X-Instance: api2

{"postgres":"ok","redis":"ok"}
```

**Tool call: Bash**

```
{
  "command": "npm install -w tests -D pg@^8.23.1 2>&1 | tail -2 && git diff --stat && cat tests/package.json",
  "description": "Add pg to the tests workspace"
}
```

**Tool result:**

```
found 0 vulnerabilities
 apps/backend/src/app.module.ts | 10 +++++++++-
 package-lock.json              |  1 +
 tests/package.json             |  1 +
 3 files changed, 11 insertions(+), 1 deletion(-)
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
```

**Tool call: Bash**

```
{
  "command": "cat > tests/helpers.ts <<'EOF'\nimport { randomUUID } from 'node:crypto';\nimport pg from 'pg';\n\nexport const API_URL = process.env.API_URL ?? 'http://nginx';\n\n// Appended to every user id so reruns never collide (rate limit window, idempotency keys).\nexport const RUN = randomUUID().slice(0, 8);\n\nexport const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 20 });\n\n// Each test file gets its own event with the 500 seats (A-E, rows 1-10, seats 1-10).\nexport async function createEvent(name = 'Test event'): Promise<string> {\n  const id = randomUUID();\n  await db.query(\n    `INSERT INTO events (id, name, starts_at, timezone)\n     VALUES ($1, $2, TIMESTAMP '2027-06-20 20:00' AT TIME ZONE 'Asia/Amman', 'Asia/Amman')`,\n    [id, name],\n  );\n  await db.query(\n    `INSERT INTO seats (event_id, section, row_number, seat_number)\n     SELECT $1, s, r, n\n     FROM unnest(ARRAY['A','B','C','D','E']) s, generate_series(1, 10) r, generate_series(1, 10) n`,\n    [id],\n  );\n  return id;\n}\n\nexport function api(path: string, init: RequestInit & { userId?: string } = {}) {\n  const headers = new Headers(init.headers);\n  if (init.userId !== undefined) headers.set('X-User-Id', init.userId);\n  return fetch(`${API_URL}${path}`, { ...init, headers });\n}\nEOF\ncat > tests/reads.test.ts <<'EOF'\nimport { afterAll, beforeAll, describe, expect, test } from 'vitest';\nimport { RUN, api, createEvent, db } from './helpers';\n\nconst owner = `owner-${RUN}`;\nconst other = `other-${RUN}`;\nconst late = `late-${RUN}`;\nlet eventId: string;\n\n// Inserts a hold the same way the API will: both timestamps from one clock_timestamp().\nasync function hold(userId: string, seatId: string, ageMinutes = 0, status = 'active') {\n  const { rows } = await db.query(\n    `INSERT INTO holds (event_id, user_id, status, created_at, expires_at)\n     SELECT $1, $2, $3, t, t + interval '10 minutes'\n       FROM (SELECT clock_timestamp() - make_interval(mins => $4) AS t) c\n     RETURNING id`,\n    [eventId, userId, status, ageMinutes],\n  );\n  return rows[0].id as string;\n}\n\nbeforeAll(async () => {\n  eventId = await createEvent('Reads test');\n  // A-1-1: owner's live hold. A-1-2: other's booking. A-1-3: late's hold, past expiry, not yet released.\n  const live = await hold(owner, 'A-1-1');\n  await db.query(\n    `UPDATE seats SET current_hold_id = $2, updated_at = clock_timestamp() WHERE event_id = $1 AND seat_id = 'A-1-1'`,\n    [eventId, live],\n  );\n  const confirmed = await hold(other, 'A-1-2', 0, 'confirmed');\n  const booking = await db.query(\n    `INSERT INTO bookings (event_id, hold_id, user_id) VALUES ($1, $2, $3) RETURNING id`,\n    [eventId, confirmed, other],\n  );\n  await db.query(\n    `UPDATE seats SET current_booking_id = $2, updated_at = clock_timestamp() WHERE event_id = $1 AND seat_id = 'A-1-2'`,\n    [eventId, booking.rows[0].id],\n  );\n  const dead = await hold(late, 'A-1-3', 11);\n  await db.query(\n    `UPDATE seats SET current_hold_id = $2, updated_at = clock_timestamp() WHERE event_id = $1 AND seat_id = 'A-1-3'`,\n    [eventId, dead],\n  );\n});\n\nafterAll(() => db.end());\n\nasync function seatStatuses(userId: string) {\n  const res = await api(`/events/${eventId}/seats`, { userId });\n  expect(res.status).toBe(200);\n  const seats: { seatId: string; section: string; row: number; number: number; status: string }[] =\n    await res.json();\n  return seats;\n}\n\ndescribe('GET /events', () => {\n  test('lists the events, including this one', async () => {\n    const res = await api('/events', { userId: owner });\n    expect(res.status).toBe(200);\n    const events = await res.json();\n    expect(events).toContainEqual({\n      id: eventId,\n      name: 'Reads test',\n      startsAt: '2027-06-20T17:00:00.000Z',\n      timezone: 'Asia/Amman',\n      sections: ['A', 'B', 'C', 'D', 'E'],\n    });\n  });\n});\n\ndescribe('GET /events/:id', () => {\n  test('returns the event', async () => {\n    const res = await api(`/events/${eventId}`, { userId: owner });\n    expect(res.status).toBe(200);\n    expect(await res.json()).toEqual({\n      id: eventId,\n      name: 'Reads test',\n      startsAt: '2027-06-20T17:00:00.000Z',\n      timezone: 'Asia/Amman',\n      sections: ['A', 'B', 'C', 'D', 'E'],\n    });\n  });\n\n  test.each([\n    ['unknown', '00000000-0000-4000-8000-0000000000ff'],\n    ['malformed', 'not-a-uuid'],\n  ])('%s id -> 404 EVENT_NOT_FOUND, also for /seats', async (_, id) => {\n    for (const path of [`/events/${id}`, `/events/${id}/seats`]) {\n      const res = await api(path, { userId: owner });\n      expect(res.status).toBe(404);\n      expect(await res.json()).toEqual({\n        error: { code: 'EVENT_NOT_FOUND', message: 'Event not found' },\n      });\n    }\n  });\n});\n\ndescribe('GET /events/:id/seats', () => {\n  test('500 seats in (section, row, number) order', async () => {\n    const seats = await seatStatuses(other);\n    expect(seats).toHaveLength(500);\n    const sorted = [...seats].sort(\n      (a, b) => a.section.localeCompare(b.section) || a.row - b.row || a.number - b.number,\n    );\n    expect(seats.map((s) => s.seatId)).toEqual(sorted.map((s) => s.seatId));\n    expect(seats[0]).toEqual({ seatId: 'A-1-1', section: 'A', row: 1, number: 1, status: 'held' });\n    expect(seats.at(-1)?.seatId).toBe('E-10-10');\n  });\n\n  test('status depends on who asks; a hold past expiry is \"held\" even to its owner', async () => {\n    const pick = (seats: { seatId: string; status: string }[]) =>\n      Object.fromEntries(seats.slice(0, 4).map((s) => [s.seatId, s.status]));\n    expect(pick(await seatStatuses(owner))).toEqual({\n      'A-1-1': 'mine',\n      'A-1-2': 'booked',\n      'A-1-3': 'held',\n      'A-1-4': 'free',\n    });\n    expect(pick(await seatStatuses(other))).toEqual({\n      'A-1-1': 'held',\n      'A-1-2': 'booked',\n      'A-1-3': 'held',\n      'A-1-4': 'free',\n    });\n    expect(pick(await seatStatuses(late))['A-1-3']).toBe('held');\n  });\n});\n\ndescribe('errors', () => {\n  const invalidUser = { error: { code: 'INVALID_REQUEST', message: 'X-User-Id header must be 1 to 50 characters' } };\n\n  test('missing or empty X-User-Id -> 400', async () => {\n    for (const userId of [undefined, '']) {\n      const res = await api('/events', { userId });\n      expect(res.status).toBe(400);\n      expect(await res.json()).toEqual(invalidUser);\n    }\n  });\n\n  test('X-User-Id: 50 characters pass, 51 are rejected', async () => {\n    expect((await api('/events', { userId: 'a'.repeat(50) })).status).toBe(200);\n    const res = await api('/events', { userId: 'a'.repeat(51) });\n    expect(res.status).toBe(400);\n    expect(await res.json()).toEqual(invalidUser);\n  });\n\n  test('malformed JSON body -> 400 INVALID_REQUEST in our format', async () => {\n    const res = await api(`/events/${eventId}/holds`, {\n      method: 'POST',\n      userId: owner,\n      headers: { 'Content-Type': 'application/json' },\n      body: '{\"seatIds\": [',\n    });\n    expect(res.status).toBe(400);\n    expect((await res.json()).error.code).toBe('INVALID_REQUEST');\n  });\n\n  test('unknown route -> 404 NOT_FOUND in our format', async () => {\n    const res = await api('/nope', { userId: owner });\n    expect(res.status).toBe(404);\n    expect(await res.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Cannot GET /nope' } });\n  });\n\n  test('/health needs no X-User-Id', async () => {\n    expect((await api('/health')).status).toBe(200);\n  });\n});\nEOF\nnpx prettier --write tests apps/backend/src >/dev/null && docker compose run --rm --build tools npm run test -w tests -- reads.test.ts 2>&1 | tail -30",
  "description": "Write test helpers and reads test, run only that file",
  "timeout": 600000
}
```

**Tool result:**

```
#16 exporting layers
#16 exporting layers 40.9s done
#16 exporting manifest sha256:a3f5de570a96a1ec487f4cbcde95459171f64e91458e86377f93ab24472efaf8 0.0s done
#16 exporting config sha256:5624241cbf733c3cc5f4a802490b37995d01f982a29befdd33bfeac060cc4b0b 0.0s done
#16 exporting attestation manifest sha256:75dd6377ec3c8dd161b64c1516574250ba83546da8dffaf7d7f4c21c52d19476 0.0s done
#16 exporting manifest list sha256:1720493eacf9992eb4c75031a9b8360c3a7b7e12300f201f7d7c06a8d05f2c10 done
#16 naming to docker.io/library/seat-booking-backend:latest done
#16 unpacking to docker.io/library/seat-booking-backend:latest
#16 unpacking to docker.io/library/seat-booking-backend:latest 8.2s done
#16 DONE 49.1s

#17 resolving provenance for metadata file
#17 DONE 0.0s
 Image seat-booking-backend Built 
 Container shlenpower-seat-booking-tools-run-d6a9c13febc1 Creating 
 Container shlenpower-seat-booking-tools-run-d6a9c13febc1 Created 

> test
> vitest run reads.test.ts


[1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/app/tests[39m

 [32m✓[39m reads.test.ts [2m([22m[2m11 tests[22m[2m)[22m[33m 334[2mms[22m[39m

[2m Test Files [22m [1m[32m1 passed[39m[22m[90m (1)[39m
[2m      Tests [22m [1m[32m11 passed[39m[22m[90m (11)[39m
[2m   Start at [22m 12:52:27
[2m   Duration [22m 819ms[2m (tests 75%, import 13%, transform 9%, worker 2%)[22m
```

## Claude

11/11 pass. One cleanup: the test's `hold()` helper takes a `seatId` it never uses. I'm removing it, then re-running the file and `format:check`:

**Tool call: Bash**

```
{
  "command": "sed -i \"s/async function hold(userId: string, seatId: string, ageMinutes/async function hold(userId: string, ageMinutes/; s/hold(owner, 'A-1-1')/hold(owner)/; s/hold(other, 'A-1-2', 0, 'confirmed')/hold(other, 0, 'confirmed')/; s/hold(late, 'A-1-3', 11)/hold(late, 11)/\" tests/reads.test.ts && grep -n \"hold(\" tests/reads.test.ts && docker compose run --rm --build tools npm run test -w tests -- reads.test.ts 2>&1 | grep -E \"✓|✗|×|Tests|FAIL\" ; npm run format:check 2>&1 | tail -3",
  "description": "Drop unused param, rerun the reads test and format check",
  "timeout": 600000
}
```

**Tool result:**

```
10:async function hold(userId: string, ageMinutes = 0, status = 'active') {
24:  const live = await hold(owner);
29:  const confirmed = await hold(other, 0, 'confirmed');
38:  const dead = await hold(late, 11);
 [32m✓[39m reads.test.ts [2m([22m[2m11 tests[22m[2m)[22m[33m 313[2mms[22m[39m
[2m      Tests [22m [1m[32m11 passed[39m[22m[90m (11)[39m

Checking formatting...
All matched files use Prettier code style!
```

**Tool call: Bash**

```
{
  "command": "git status --short",
  "description": "List changed files"
}
```

**Tool result:**

```
 M apps/backend/src/app.module.ts
 M package-lock.json
 M tests/helpers.ts
 M tests/package.json
?? apps/backend/src/events.controller.ts
?? apps/backend/src/http/
?? tests/reads.test.ts
```

## Claude

Step 2 is built and working on the rebuilt stack: the X-User-Id check, one error format, and the three read endpoints. The new test file passes (11/11) and `format:check` passes. Nothing is committed; I've stopped here for your review.

**Files**
- `apps/backend/src/http/user-id.guard.ts`: a global guard that rejects a missing X-User-Id, or one outside 1–50 code points, with 400 INVALID_REQUEST.
- `apps/backend/src/http/http-error.filter.ts`: one global filter that turns every error into `{ error: { code, message } }`. Our own errors keep their code. Nest's and the body parser's errors map to 404 → `NOT_FOUND`, any other 4xx → `INVALID_REQUEST`, and everything else → 500 `INTERNAL_ERROR`, which is logged. Malformed JSON does reach this filter; I checked by running it.
- `apps/backend/src/http/api-error.ts`: a small error class that carries the code.
- `apps/backend/src/events.controller.ts`: GET /events, /events/:id and /events/:id/seats. The seat status follows §4.8 and is decided in SQL using `clock_timestamp()`. Seats are sorted by `ORDER BY section, row_number, seat_number`. An id that isn't a UUID gets 404 before any query runs.
- `tests/helpers.ts`: adds `createEvent()`, a `db` pool, a per-run `RUN` suffix and an `api()` fetch helper. Later tests will reuse these.
- `tests/reads.test.ts`: the new test file.
- `pg` added to the `tests` workspace, so `package-lock.json` changes by one line.

**curl through nginx (:8080), trimmed**
```
GET /events                → 200 [{"id":"00000000-…-000000000001","name":"Summer Concert","startsAt":"2027-06-20T17:00:00.000Z","timezone":"Asia/Amman","sections":["A","B","C","D","E"]}]
GET /events/:id            → 200 {same object}
GET /events/:id/seats      → 200, 500 seats: {"seatId":"A-1-1","section":"A","row":1,"number":1,"status":"free"} … E-10-10
missing X-User-Id          → 400 {"error":{"code":"INVALID_REQUEST","message":"X-User-Id header must be 1 to 50 characters"}}
51-char X-User-Id          → 400 (same body); 50 chars → 200
unknown event id           → 404 {"error":{"code":"EVENT_NOT_FOUND","message":"Event not found"}}
malformed id (/seats)      → 404 EVENT_NOT_FOUND
malformed JSON body        → 400 {"error":{"code":"INVALID_REQUEST","message":"Unexpected end of JSON input"}}
unknown route GET /nope    → 404 {"error":{"code":"NOT_FOUND","message":"Cannot GET /nope"}}
/health, no X-User-Id      → 200 {"postgres":"ok","redis":"ok"}
```
There are no POST routes yet, so the malformed-JSON request went to `POST /events/:id/holds`. The body parser rejects it before routing happens.

**Test run** (`docker compose run --rm --build tools npm run test -w tests -- reads.test.ts`): 11 passed. The test creates its own event and sets up three seats through SQL: a live hold, a booking, and a hold that is past its expiry but not yet released. It checks that each seat shows the right status depending on who asks (`mine`, `held`, `booked`, `free`), and that a hold past expiry shows as `held` even to its owner. It also checks the sort order, every error case above, and the 50/51-character boundary.

**Running list of assumptions for the README**
1. (step 1) /health always answers 200 and reports each connection in the body.
2. (step 1) The seeded event has the fixed id `00000000-0000-4000-8000-000000000001`.
3. (step 1) `PG_POOL_SIZE` and `REDIS_URL` are required at startup.
4. **New:** /health doesn't need X-User-Id. The brief says every request needs it, but Docker's healthcheck calls /health without one, and assumption 1 says it always answers 200. Please confirm this.
5. **New:** the X-User-Id check is a Nest guard, so it runs only on routes that exist. An unknown route gets 404 even without the header, and malformed JSON gets 400 before the header is checked.
6. **New:** the error codes for errors Nest raises itself are `NOT_FOUND` (unknown route), `INVALID_REQUEST` (any other 4xx) and `INTERNAL_ERROR` (500). The brief doesn't name codes for these.
7. **New:** an event id that isn't a UUID gets 404 EVENT_NOT_FOUND, never 400.
8. **New:** `sections` comes from the event's seats in the database, not a fixed list.

**Risk:** Node reads header values as latin1. An Arabic name sent as UTF-8 is therefore counted in bytes, not characters, and is stored garbled. Browsers also refuse to send non-latin1 header values in `fetch`. This matters for the web page in step 8. The smaller fix is to have the page encode the name; the other option is to decode the header on the server.

Not tested: header values with non-ASCII characters, since `fetch` can't send them.

## User



<pasted_content id="1658">
Review of step 2 (mine plus an independent review). No correctness bug; decisions and fixes before I commit:

Your new assumptions: 4 (/health without X-User-Id) is accepted: a grader may curl /health without the header and must get 200. Also accepted: 5 (guard only on existing routes), 6 (NOT_FOUND / INVALID_REQUEST / INTERNAL_ERROR for Nest's own errors), 7 (non-UUID event id gives 404), 8 (sections from the seats table).

Fix now:
1. Non-ASCII user names are counted in bytes: a 30-letter Arabic name gets 400. Node reads header values as latin1. In the guard, decode once: Buffer.from(raw, 'latin1').toString('utf8'); if the bytes are not valid UTF-8, keep the raw value. Apply the 1-50 code point limit to the decoded value, put it on the request, and have every controller read the user id from there instead of @Headers('x-user-id'). Step 3 starts storing user ids, so this must land first. Test it: 50 Arabic letters pass, 51 are rejected, and an Arabic user sees "mine" on their own seat. In step 8 the page will send the name's UTF-8 bytes as a latin1 string; note that in PLAN.md step 8.
2. reads.test.ts will become flaky in step 4: seat A-1-3's hold is past expiry, and once the real workers run they release it within 500 ms while the test is reading. Have the test open its own client, BEGIN, lock that hold row with SELECT ... FOR NO KEY UPDATE, run the GET calls, then ROLLBACK. The sweeper uses SKIP LOCKED, so it leaves the row alone. Lock the cancelled hold from fix 3 the same way.
3. Add a seat whose hold the owner cancelled but the worker hasn't released yet: it must show "held" to everyone, the owner included. Today a version that checked only expires_at would pass every test.
4. Seat status SQL: use statement_timestamp() instead of clock_timestamp(), so one response can't show the same hold as "mine" on some seats and "held" on others.
5. PLAN.md step 8 notes: the page loads the event by the seeded id from an env var, never "the first event" (GET /events grows with every test run); and the page must cope with non-JSON error bodies (nginx answers malformed URLs, 502 and 504 with HTML).

Add to your README assumptions list: Node strips spaces at both ends of header values; a 413 comes back as INVALID_REQUEST; nginx's own errors are HTML, not our JSON format.

For later steps, no code now: ApiError carries no headers. The 429 in step 5 needs Retry-After and the 503 needs to keep its status, so when you get there, make the filter able to set a header from the error, and throw those as ApiError, not HttpException (the filter turns any non-ApiError 5xx into 500).

I added one line to README.md myself (tests leave their events; docker compose down -v resets). Keep it.

Then rebuild (docker compose up -d --build), run only reads.test.ts, show it passing and format:check. Stop there.
</pasted_content id="1658">


**Tool call: Bash**

```
{
  "command": "git diff README.md; cat apps/backend/src/http/user-id.guard.ts; grep -n \"^8\\. \\*\\*Web page\" -A8 PLAN.md; ls /home/own/.claude/projects/-home-own-shlenpower-seat-booking/memory/",
  "description": "Check README change, guard, PLAN step 8, memory dir"
}
```

**Tool result:**

````
README.md | 2 ++
 1 file changed, 2 insertions(+)

Changes:

README.md
@@ -18,3 +18,5 @@ Tests run in a container against the running stack:
 ```sh
 npm test
 ```
+
+Each test file creates its own event and leaves it in the database afterwards, so a failed run can still be inspected. To reset everything (data, migrations and seed), run `docker compose down -v && docker compose up -d`.
  +2 -0
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import { HealthController } from '../health.controller';
import { ApiError } from './api-error';

// PLAN.md §4.1 step 1: X-User-Id is 1-50 characters, counted as code points, not trimmed.
// /health is exempt: Docker's healthcheck calls it without a user.
@Injectable()
export class UserIdGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    if (context.getClass() === HealthController) return true;
    const userId = context.switchToHttp().getRequest<IncomingMessage>().headers['x-user-id'];
    const length = userId === undefined ? 0 : [...userId].length;
    if (length < 1 || length > 50) {
      throw new ApiError(400, 'INVALID_REQUEST', 'X-User-Id header must be 1 to 50 characters');
    }
    return true;
  }
}
513:8. **Web page, time-boxed to 2 hours**, built in this priority order:
514-   1. seat grid with 1 s polling (plus the name field and the event time it needs);
515-   2. hold/confirm/cancel with the countdown;
516-   3. error messages for every code (including the 429 wait);
517-   4. the waitlist and the offer notice (plus the bookings list);
518-   5. EN/AR with RTL.
519-   Whatever doesn't fit in the 2 hours goes into the README's "skipped" section.
520-9. **DESIGN.md and README.**
521-   - "Where the AI was wrong" is kept up to date from step 1. Entries so far:
(empty)
````

## Claude

Now the guard (fix 1), the controller change (fixes 1 and 4) and the PLAN.md notes (fixes 1 and 5):

**Tool call: Bash**

```
{
  "command": "cat > apps/backend/src/http/user-id.guard.ts <<'EOF'\nimport { CanActivate, ExecutionContext, Injectable, createParamDecorator } from '@nestjs/common';\nimport type { IncomingMessage } from 'node:http';\nimport { HealthController } from '../health.controller';\nimport { ApiError } from './api-error';\n\ntype UserRequest = IncomingMessage & { userId?: string };\n\nconst utf8 = new TextDecoder('utf-8', { fatal: true });\n\n// PLAN.md §4.1 step 1: X-User-Id is 1-50 characters, counted as code points, not trimmed.\n// /health is exempt: Docker's healthcheck calls it without a user.\n@Injectable()\nexport class UserIdGuard implements CanActivate {\n  canActivate(context: ExecutionContext) {\n    if (context.getClass() === HealthController) return true;\n    const req = context.switchToHttp().getRequest<UserRequest>();\n    const userId = decode(req.headers['x-user-id']);\n    const length = userId === undefined ? 0 : [...userId].length;\n    if (length < 1 || length > 50) {\n      throw new ApiError(400, 'INVALID_REQUEST', 'X-User-Id header must be 1 to 50 characters');\n    }\n    req.userId = userId;\n    return true;\n  }\n}\n\n// Node reads header values as latin1, so a UTF-8 name arrives as one char per byte.\n// Recover the UTF-8 text; bytes that are not valid UTF-8 keep their latin1 reading.\nfunction decode(raw: string | string[] | undefined) {\n  if (typeof raw !== 'string') return raw?.join(', ');\n  try {\n    return utf8.decode(Buffer.from(raw, 'latin1'));\n  } catch {\n    return raw;\n  }\n}\n\n// The validated, decoded X-User-Id. Controllers read it here, never from the raw header.\nexport const UserId = createParamDecorator(\n  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<UserRequest>().userId!,\n);\nEOF\ncd apps/backend/src && python3 - <<'EOF'\np='events.controller.ts'\ns=open(p).read()\ns=s.replace(\"import { Controller, Get, Headers, Inject, Param } from '@nestjs/common';\",\"import { Controller, Get, Inject, Param } from '@nestjs/common';\")\ns=s.replace(\"import { ApiError } from './http/api-error';\",\"import { ApiError } from './http/api-error';\\nimport { UserId } from './http/user-id.guard';\")\ns=s.replace(\"@Headers('x-user-id') userId: string\",\"@UserId() userId: string\")\ns=s.replace(\"\"\"  // Status rules: PLAN.md §4.8. A hold past its expiry shows as \"held\" even to its owner.\"\"\",\n\"\"\"  // Status rules: PLAN.md §4.8. A hold past its expiry shows as \"held\" even to its owner.\n  // statement_timestamp(), not clock_timestamp(): one time for every row, so a hold expiring\n  // mid-scan can't show as \"mine\" on some seats and \"held\" on others.\"\"\")\ns=s.replace(\"h.expires_at > clock_timestamp() THEN 'mine'\",\"h.expires_at > statement_timestamp() THEN 'mine'\")\nopen(p,'w').write(s)\nEOF\ngrep -n \"statement_timestamp\\|UserId\\|Headers\" events.controller.ts; cd ../../.. && python3 - <<'EOF'\np='PLAN.md'\ns=open(p).read()\nold=\"\"\"   5. EN/AR with RTL.\n   Whatever doesn't fit\"\"\"\nnew=\"\"\"   5. EN/AR with RTL.\n   Notes for the page:\n   - It loads the event by the seeded id from an env var, never \"the first event\": GET /events grows with every test run.\n   - It sends the name as X-User-Id encoded as its UTF-8 bytes in a latin1 string (`fetch` refuses other header values);\n     the API's X-User-Id guard decodes it back.\n   - It copes with non-JSON error bodies: nginx answers malformed URLs, 502 and 504 with HTML.\n   Whatever doesn't fit\"\"\"\nassert s.count(old)==1\nopen(p,'w').write(s.replace(old,new))\nEOF\ncd apps/backend && npx tsc -p tsconfig.json --noEmit && echo TSC OK",
  "description": "Decode X-User-Id in guard, use it in controller, add PLAN notes"
}
```

**Tool result:**

```
4:import { UserId } from './http/user-id.guard';
30:  // statement_timestamp(), not clock_timestamp(): one time for every row, so a hold expiring
33:  async seats(@Param('eventId') eventId: string, @UserId() userId: string) {
39:                WHEN h.user_id = $2 AND h.status = 'active' AND h.expires_at > statement_timestamp() THEN 'mine'
TSC OK
```

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking && python3 - <<'EOF'\np='tests/reads.test.ts'\ns=open(p).read()\nstart=s.index(\"const owner =\")\nend=s.index(\"async function seatStatuses\")\nnew='''const owner = `owner-${RUN}`;\nconst other = `other-${RUN}`;\nconst late = `late-${RUN}`;\nconst quitter = `quitter-${RUN}`;\n// The page sends UTF-8 bytes as a latin1 string; the guard decodes them back.\nconst arabic = 'م'.repeat(42) + RUN; // 50 code points, 92 bytes\nconst asHeader = (name: string) => Buffer.from(name, 'utf8').toString('latin1');\nconst latin1 = `Jos\\\\u00e9-${RUN}`; // é sent as the single byte 0xE9: not UTF-8, kept as is\nlet eventId: string;\n\n// Holds the row locks on the dead holds for the whole file: the sweeper claims with SKIP LOCKED,\n// so it can't release them while the tests read.\nconst lock = new pg.Client({ connectionString: process.env.DATABASE_URL });\n\n// Inserts a hold the same way the API will: both timestamps from one clock_timestamp().\nasync function hold(userId: string, ageMinutes = 0, status = 'active') {\n  const { rows } = await db.query(\n    `INSERT INTO holds (event_id, user_id, status, created_at, expires_at)\n     SELECT $1, $2, $3, t, t + interval '10 minutes'\n       FROM (SELECT clock_timestamp() - make_interval(mins => $4) AS t) c\n     RETURNING id`,\n    [eventId, userId, status, ageMinutes],\n  );\n  return rows[0].id as string;\n}\n\nasync function pointSeat(seatId: string, column: 'current_hold_id' | 'current_booking_id', id: string) {\n  await db.query(\n    `UPDATE seats SET ${column} = $3, updated_at = clock_timestamp() WHERE event_id = $1 AND seat_id = $2`,\n    [eventId, seatId, id],\n  );\n}\n\n// A hold the worker would release, locked before it can. A worker can still claim it between\n// the INSERT's commit and our lock; then it is already released and we try a new one.\nasync function lockedDeadHold(userId: string, seatId: string, ageMinutes: number, status: string) {\n  for (let attempt = 0; attempt < 5; attempt++) {\n    const id = await hold(userId, ageMinutes, status);\n    const { rows } = await lock.query(\n      'SELECT released_at FROM holds WHERE id = $1 FOR NO KEY UPDATE',\n      [id],\n    );\n    if (rows[0].released_at === null) return pointSeat(seatId, 'current_hold_id', id);\n  }\n  throw new Error(`a worker released every hold for ${seatId} before the test could lock it`);\n}\n\nbeforeAll(async () => {\n  eventId = await createEvent('Reads test');\n  await lock.connect();\n  await lock.query('BEGIN');\n  // A-1-1: owner's live hold. A-1-2: other's booking.\n  await pointSeat('A-1-1', 'current_hold_id', await hold(owner));\n  const confirmed = await hold(other, 0, 'confirmed');\n  const booking = await db.query(\n    `INSERT INTO bookings (event_id, hold_id, user_id) VALUES ($1, $2, $3) RETURNING id`,\n    [eventId, confirmed, other],\n  );\n  await pointSeat('A-1-2', 'current_booking_id', booking.rows[0].id);\n  // A-1-3: late's hold, past expiry. A-1-4: quitter's cancelled hold. Neither released yet.\n  await lockedDeadHold(late, 'A-1-3', 11, 'active');\n  await lockedDeadHold(quitter, 'A-1-4', 0, 'cancelled');\n  // A-1-5, A-1-6: live holds of the Arabic and the latin1 user.\n  await pointSeat('A-1-5', 'current_hold_id', await hold(arabic));\n  await pointSeat('A-1-6', 'current_hold_id', await hold(latin1));\n});\n\nafterAll(async () => {\n  await lock.query('ROLLBACK');\n  await lock.end();\n  await db.end();\n});\n\n'''\ns=s[:start]+new+s[end:]\ns=s.replace(\"import { RUN, api, createEvent, db } from './helpers';\",\"import pg from 'pg';\\nimport { RUN, api, createEvent, db } from './helpers';\")\nold_status=s[s.index(\"  test('status depends on who asks\"):s.index(\"describe('errors'\")]\nnew_status='''  test('status depends on who asks; dead holds are \"held\" to everyone, the owner included', async () => {\n    const pick = (seats: { seatId: string; status: string }[]) =>\n      Object.fromEntries(seats.slice(0, 7).map((s) => [s.seatId, s.status]));\n    const base = {\n      'A-1-1': 'held',\n      'A-1-2': 'booked',\n      'A-1-3': 'held',\n      'A-1-4': 'held',\n      'A-1-5': 'held',\n      'A-1-6': 'held',\n      'A-1-7': 'free',\n    };\n    expect(pick(await seatStatuses(other))).toEqual(base);\n    expect(pick(await seatStatuses(owner))).toEqual({ ...base, 'A-1-1': 'mine' });\n    expect(pick(await seatStatuses(late))).toEqual(base);\n    expect(pick(await seatStatuses(quitter))).toEqual(base);\n    expect(pick(await seatStatuses(asHeader(arabic)))).toEqual({ ...base, 'A-1-5': 'mine' });\n    expect(pick(await seatStatuses(latin1))).toEqual({ ...base, 'A-1-6': 'mine' });\n  });\n});\n\n'''\ns=s.replace(old_status,new_status)\nold_len=s[s.index(\"  test('X-User-Id: 50 characters pass\"):s.index(\"  test('malformed JSON body\")]\nnew_len=old_len+'''  test('X-User-Id is counted in code points after UTF-8 decoding: 50 Arabic letters pass, 51 are rejected', async () => {\n    expect((await api('/events', { userId: asHeader('ع'.repeat(50)) })).status).toBe(200);\n    const res = await api('/events', { userId: asHeader('ع'.repeat(51)) });\n    expect(res.status).toBe(400);\n    expect(await res.json()).toEqual(invalidUser);\n  });\n\n'''\ns=s.replace(old_len,new_len)\nopen(p,'w').write(s)\nEOF\ngrep -n \"seats\\[0\\]\" tests/reads.test.ts; npx prettier --write tests apps/backend/src PLAN.md >/dev/null; docker compose up -d --build 2>&1 | grep -E \"Healthy|Error|error\" ; docker compose run --rm --build tools npm run test -w tests -- reads.test.ts 2>&1 | grep -vE \"^#|^ (Image|Container)\" | tail -25",
  "description": "Update reads test, rebuild stack, run reads test",
  "timeout": 600000
}
```

**Tool result:**

```
136:    expect(seats[0]).toEqual({ seatId: 'A-1-1', section: 'A', row: 1, number: 1, status: 'held' });
 Container shlenpower-seat-booking-postgres-1 Healthy 
 Container shlenpower-seat-booking-redis-1 Healthy 
 Container shlenpower-seat-booking-redis-1 Healthy 
 Container shlenpower-seat-booking-api2-1 Healthy 
 Container shlenpower-seat-booking-api1-1 Healthy 












> test
> vitest run reads.test.ts


[1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/app/tests[39m

 [32m✓[39m reads.test.ts [2m([22m[2m12 tests[22m[2m)[22m[33m 396[2mms[22m[39m

[2m Test Files [22m [1m[32m1 passed[39m[22m[90m (1)[39m
[2m      Tests [22m [1m[32m12 passed[39m[22m[90m (12)[39m
[2m   Start at [22m 13:21:27
[2m   Duration [22m 793ms[2m (tests 81%, import 10%, transform 7%, worker 1%)[22m
```

## Claude

12/12 pass. Next, `format:check`:

**Tool call: Bash**

```
{
  "command": "npm run format:check 2>&1 | tail -2; git status --short",
  "description": "Run format check and list changed files"
}
```

**Tool result:**

```
Checking formatting...
All matched files use Prettier code style!
 M PLAN.md
 M README.md
 M apps/backend/src/app.module.ts
 M package-lock.json
 M tests/helpers.ts
 M tests/package.json
?? apps/backend/src/events.controller.ts
?? apps/backend/src/http/
?? tests/reads.test.ts
```

## Claude

Saving the running assumptions list and the ApiError note to memory, so they're still there in the next step's session:

**Tool call: Write**

```
{
  "file_path": "/home/own/.claude/projects/-home-own-shlenpower-seat-booking/memory/readme-assumptions-running-list.md",
  "content": "---\nname: readme-assumptions-running-list\ndescription: Running list of assumptions the user accepted for the README, beyond PLAN.md §8 (A1-A27); append each build step\nmetadata:\n  type: project\n---\n\nThe user asked to keep a running list of README assumptions as the build goes (in addition to PLAN.md §8 A1-A27).\nAccepted so far (steps 1-2, Dec 2026):\n- /health always answers 200, reports each connection in the body, and needs no X-User-Id.\n- Seeded event has fixed id 00000000-0000-4000-8000-000000000001.\n- PG_POOL_SIZE and REDIS_URL are required at startup.\n- X-User-Id guard runs only on existing routes: unknown route is 404 even without the header; malformed JSON is 400 before the header check.\n- Nest's own errors map to NOT_FOUND (404), INVALID_REQUEST (other 4xx), INTERNAL_ERROR (500). A 413 comes back as INVALID_REQUEST.\n- Non-UUID event id gives 404 EVENT_NOT_FOUND.\n- Event `sections` comes from the seats table.\n- X-User-Id is decoded from latin1 to UTF-8 (raw value kept if not valid UTF-8); the 1-50 limit counts code points of the decoded value.\n- Node strips spaces at both ends of header values.\n- nginx's own errors (malformed URL, 502, 504) are HTML, not the JSON error format.\n\n**How to apply:** append new assumptions after each step; the README is written in PLAN step 9. See [[apierror-headers-later]].\n"
}
```

**Tool result:**

```
File created successfully at: /home/own/.claude/projects/-home-own-shlenpower-seat-booking/memory/readme-assumptions-running-list.md
```

**Tool call: Write**

```
{
  "file_path": "/home/own/.claude/projects/-home-own-shlenpower-seat-booking/memory/apierror-headers-later.md",
  "content": "---\nname: apierror-headers-later\ndescription: Step 5 must let ApiError carry headers (Retry-After) and throw 429/503 as ApiError, not HttpException\nmetadata:\n  type: project\n---\n\nApiError (apps/backend/src/http/api-error.ts) carries no headers. HttpErrorFilter turns any 5xx that is not an ApiError into 500 INTERNAL_ERROR.\n\n**Why:** in step 5 the 429 RATE_LIMITED needs a Retry-After header, and the 503 for Redis down (A21) has to keep its status.\n**How to apply:** in step 5, let the filter set a header from the error, and throw both as ApiError. Related: [[readme-assumptions-running-list]].\n"
}
```

**Tool result:**

```
File created successfully at: /home/own/.claude/projects/-home-own-shlenpower-seat-booking/memory/apierror-headers-later.md
```

**Tool call: Bash**

```
{
  "command": "cd /home/own/.claude/projects/-home-own-shlenpower-seat-booking/memory && printf '%s\\n' '- [README assumptions, running list](readme-assumptions-running-list.md) — accepted assumptions beyond PLAN §8, append per step' '- [ApiError headers in step 5](apierror-headers-later.md) — 429 Retry-After and 503 must be ApiError with headers' >> MEMORY.md && cat MEMORY.md",
  "description": "Add memory index entries"
}
```

**Tool result:**

```
- [README assumptions, running list](readme-assumptions-running-list.md) — accepted assumptions beyond PLAN §8, append per step
- [ApiError headers in step 5](apierror-headers-later.md) — 429 Retry-After and 503 must be ApiError with headers
Shell cwd was reset to /home/own/shlenpower-seat-booking
```

## Claude

All five fixes are in. After `docker compose up -d --build`, `reads.test.ts` passes (12/12) and `format:check` passes. Nothing is committed, and your README line is unchanged.

**What changed**
1. **UTF-8 user ids** (`apps/backend/src/http/user-id.guard.ts`): the guard decodes the header from latin1 back to UTF-8 once. If the bytes aren't valid UTF-8, it keeps the raw value. It applies the 1–50 code point limit to the decoded value and puts the result on the request. Controllers now read it with a `@UserId()` parameter decorator; `@Headers('x-user-id')` is gone. I used `TextDecoder` with `fatal: true` rather than `Buffer.toString('utf8')`, because the latter silently replaces invalid bytes with U+FFFD and so can't tell you the bytes were invalid.
2. **Locked dead holds** (`tests/reads.test.ts`): the test opens its own client, runs BEGIN, and locks the past-expiry hold and the cancelled hold with `FOR NO KEY UPDATE`. It keeps the lock for the whole file and rolls back in `afterAll`. There is one gap your version didn't cover: a hold is claimable as soon as its INSERT commits, which is before the test can lock it. So the helper checks `released_at` right after taking the lock, and if a worker got there first it tries again with a new hold, up to 5 times.
3. **Cancelled hold** on seat A-1-4: it shows `held` to everyone, its owner included. Every test user's view is now compared against the same expected seat map.
4. **Seat status SQL**: the expiry check now uses `statement_timestamp()`.
5. **PLAN.md step 8** now has three notes for the page: load the event by the seeded id from an env var; send the name as UTF-8 bytes in a latin1 string; handle error bodies that aren't JSON. I didn't change §4.1 to describe the decoding. Should I add it there too, so the design section matches the code?

**New test cases**
- 50 Arabic letters pass and 51 are rejected.
- A user with an Arabic name (50 code points, 92 bytes) sees `mine` on their own seat.
- A user named `José-…`, whose é is sent as the single byte 0xE9, sees `mine` on theirs. That byte isn't valid UTF-8, so this covers the keep-the-raw-value path.

**Running assumptions list** is updated with your three additions: Node strips spaces at both ends of header values; a 413 comes back as INVALID_REQUEST; nginx's own errors are HTML. I've also saved the list and the ApiError note for step 5 to memory, so the next session has them.

The workers are still stubs, so the locking in fix 2 has nothing to race against yet. It first gets a real test in step 4. The lock client sits idle inside its transaction, so the file must finish within Postgres's 30 s `idle_in_transaction_session_timeout`; it currently takes about 0.4 s.

## User



<pasted_content id="1658">
Review of the fixes: verified. Decoding works with raw bytes from curl (30 and 50 Arabic letters pass, 51 rejected, 50 raw 0xE9 bytes pass, 51 rejected), the Arabic and José tests really send non-ASCII bytes, nothing reads the raw header any more, and the lock keeps the sweeper off the dead holds. TextDecoder with fatal: true and the retry in the lock helper are both good calls.

Last fixes before I commit step 2:

Code

1. Leading BOM: TextDecoder strips it by default, so "a" and "a" become the same user and a header that is only a BOM gets 400. Use new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).
2. user-id.guard.ts comment says "not trimmed", but Node already trims header values. Fix the comment.
3. reads.test.ts: if anything in beforeAll throws before lock.connect(), afterAll sends ROLLBACK to a client that never connected, pg waits forever, and Vitest's hook timeout hides the real error. Make lock.connect() and BEGIN the first lines of beforeAll.
4. reads.test.ts: add lock.on('error', ...) so a dropped lock connection (for example past the 30 s idle timeout) fails clearly instead of crashing the file with an uncaught exception.

PLAN.md 5. §4.1 step 1: describe the /health exemption and the latin1 -> UTF-8 decoding (raw value kept when the bytes are not valid UTF-8, BOM kept, 1-50 code points counted on the decoded value). The /health exemption is currently written nowhere in the repo. 6. Rewrite A13: the value is decoded as above, Node trims spaces at both ends, and the limit counts code points of the decoded value. "Exact match, not trimmed" is wrong now. 7. Step 8 note: the page uses the seeded event id as a constant, not an env var. 8. Move your running assumptions list from memory into §8 as A28 onward, and the step 5 ApiError note into PLAN.md's step 5 entry. Then delete both memory files: reviewers never see memory, and the repo is the single source of truth. Correct and complete the list while moving it:

- Required env vars: INSTANCE_ID, DATABASE_URL and PG_POOL_SIZE for every process; REDIS_URL only for the API (the worker doesn't load RedisModule).
- Two X-User-Id headers merge into "a, b" and are accepted.
- The same name sent as UTF-8 or as latin1 bytes is the same user ("José" either way); a name mixing valid UTF-8 with an invalid byte is kept whole as raw latin1, so its non-ASCII part looks garbled.
- The page sends the name as UTF-8 bytes in a latin1 string.
- Keep the items already on it (health 200 and no X-User-Id, fixed event id, guard only on existing routes, Nest error codes incl. 413, non-UUID 404, sections from seats, Node trims headers, nginx errors are HTML) unless A1-A27 already cover them.

Then rebuild (docker compose up -d --build), run only reads.test.ts, and show me it passing, the PLAN.md diff, and format:check. Stop there.
</pasted_content id="1658">


**Tool call: Bash**

```
{
  "command": "grep -n \"^### 4.1\" -A14 PLAN.md; grep -n \"^5\\. \\*\\*Rate\" -A2 PLAN.md; grep -n \"A13\\|A16\\|A14\\|A27\" PLAN.md; grep -n \"Notes for the page\" -A6 PLAN.md; sed -n 1,5p tests/reads.test.ts; grep -n \"beforeAll(async\" -A4 tests/reads.test.ts",
  "description": "Show the PLAN sections and test lines to edit"
}
```

**Tool result:**

```
198:### 4.1 Request pipeline (API), in order
199-
200-1. **X-User-Id:** present and 1–50 characters (counted as code points), otherwise 400 INVALID_REQUEST. Not counted toward R8.
201-2. **Idempotency lookup** (POST /holds and POST /holds/:id/confirm, only when an Idempotency-Key is present): the read-only lookup in §4.6. It either replays the stored response, returns 422, or lets the request continue.
202-3. **Rate limiter** (POST /holds only, §4.7). Every hold request that gets here counts, including ones that later end in 400. A replay never gets here.
203-4. **Request validation:**
204-   - eventId exists, else 404 EVENT_NOT_FOUND.
205-   - seatIds: 1–6 items, no duplicates, each matching `^[A-E]-(10|[1-9])-(10|[1-9])$`, else 400.
206-   - holdId is a uuid, else 404.
207-   - Idempotency-Key, if present, is 1–255 characters, else 400. An over-long key simply isn't found by the lookup in step 2.
208-   - No 400 is ever stored under an idempotency key.
209-   - A malformed JSON body is rejected by Nest's body parser before step 1, so it doesn't count toward R8.
210-5. **Business transaction**, which includes the idempotency claim when a key is present.
211-
212-### 4.2 Create hold — `POST /events/:eventId/holds`
510:5. **Rate limiter**, then T4. Then **idempotency** (lookup before the limiter), then T5.
511-6. **Waitlist** join/cancel, GET /me, offers inside the release transaction, then T3: the throw variant, then the SIGKILL variant.
512-7. **Load script.** I'll ask before the first full run.
530:   - The README documents A27: a section can have free seats and waiting entries at the same time.
548:| A13 | A missing or empty X-User-Id, or one over 50 characters (counted as code points), → 400 INVALID_REQUEST. Exact match, not trimmed.                                 |
549:| A14 | Unknown eventId → 404 EVENT_NOT_FOUND (a new code).                                                                                                                |
551:| A16 | The seed uses a fixed event UUID; GET /events is added so the page can find it.                                                                                    |
562:| A27 | Joining a waitlist does not trigger matching; matching runs only when seats are released. A section can therefore have free seats and waiting entries at the same time, until the next release in that section. Also documented in the README. |
519:   Notes for the page:
520-   - It loads the event by the seeded id from an env var, never "the first event": GET /events grows with every test run.
521-   - It sends the name as X-User-Id encoded as its UTF-8 bytes in a latin1 string (`fetch` refuses other header values);
522-     the API's X-User-Id guard decodes it back.
523-   - It copes with non-JSON error bodies: nginx answers malformed URLs, 502 and 504 with HTML.
524-   Whatever doesn't fit in the 2 hours goes into the README's "skipped" section.
525-9. **DESIGN.md and README.**
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import pg from 'pg';
import { RUN, api, createEvent, db } from './helpers';

const owner = `owner-${RUN}`;
56:beforeAll(async () => {
57-  eventId = await createEvent('Reads test');
58-  await lock.connect();
59-  await lock.query('BEGIN');
60-  // A-1-1: owner's live hold. A-1-2: other's booking.
```

**Tool call: Bash**

```
{
  "command": "python3 - <<'EOF'\nimport re\ndef rep(p, old, new):\n    s=open(p).read(); assert s.count(old)==1, (p, old); open(p,'w').write(s.replace(old,new))\n\ng='apps/backend/src/http/user-id.guard.ts'\nrep(g,\"const utf8 = new TextDecoder('utf-8', { fatal: true });\",\n\"// ignoreBOM keeps a leading BOM: stripping it would make \\\"\\\\uFEFFa\\\" the same user as \\\"a\\\".\\nconst utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });\")\nrep(g,\"// PLAN.md §4.1 step 1: X-User-Id is 1-50 characters, counted as code points, not trimmed.\",\n\"// PLAN.md §4.1 step 1: X-User-Id is 1-50 code points after decoding. Node has already trimmed\\n// spaces at both ends of the value.\")\n\nt='tests/reads.test.ts'\nrep(t,\"\"\"const lock = new pg.Client({ connectionString: process.env.DATABASE_URL });\n\"\"\",\"\"\"const lock = new pg.Client({ connectionString: process.env.DATABASE_URL });\nlet lockOpen = false;\nlet lockError: Error | undefined;\n// A dropped connection (e.g. past Postgres's 30 s idle-in-transaction timeout) emits 'error';\n// unhandled, it would crash the file. Record it and fail in afterAll with the cause.\nlock.on('error', (err) => (lockError = err));\n\"\"\")\nrep(t,\"\"\"beforeAll(async () => {\n  eventId = await createEvent('Reads test');\n  await lock.connect();\n  await lock.query('BEGIN');\n\"\"\",\"\"\"beforeAll(async () => {\n  await lock.connect();\n  await lock.query('BEGIN');\n  lockOpen = true;\n  eventId = await createEvent('Reads test');\n\"\"\")\nrep(t,\"\"\"afterAll(async () => {\n  await lock.query('ROLLBACK');\n  await lock.end();\n  await db.end();\n});\"\"\",\"\"\"afterAll(async () => {\n  if (lockOpen && !lockError) await lock.query('ROLLBACK');\n  await lock.end();\n  await db.end();\n  if (lockError) throw new Error(`lock connection dropped, dead holds were unprotected: ${lockError.message}`);\n});\"\"\")\n\np='PLAN.md'\nrep(p,\"1. **X-User-Id:** present and 1–50 characters (counted as code points), otherwise 400 INVALID_REQUEST. Not counted toward R8.\",\n\"\"\"1. **X-User-Id:** a global guard, so it runs only on routes that exist; GET /health is exempt (Docker's healthcheck and graders call it without a user).\n   - Node reads header values as latin1 and has already trimmed spaces at both ends. The guard decodes the bytes as UTF-8\n     (`TextDecoder` with `fatal: true, ignoreBOM: true`, so a leading BOM is kept); if they are not valid UTF-8, the raw latin1 value is kept.\n   - The decoded value must be 1–50 code points, otherwise 400 INVALID_REQUEST. Not counted toward R8.\n   - The guard puts the decoded value on the request; controllers read it with `@UserId()`, never from the raw header.\"\"\")\nrep(p,\"\"\"5. **Rate limiter**, then T4. Then **idempotency** (lookup before the limiter), then T5.\"\"\",\n\"\"\"5. **Rate limiter**, then T4. Then **idempotency** (lookup before the limiter), then T5.\n   - `ApiError` carries no headers yet, and `HttpErrorFilter` turns any 5xx that is not an `ApiError` into 500 INTERNAL_ERROR.\n     Let the filter set headers from the error, and throw the 429 (with `Retry-After`) and the 503 (Redis down, A21) as `ApiError`.\"\"\")\nrep(p,\"\"\"   - It loads the event by the seeded id from an env var, never \"the first event\": GET /events grows with every test run.\"\"\",\n\"\"\"   - It loads the event by the seeded id, kept as a constant in the page, never \"the first event\": GET /events grows with every test run.\"\"\")\ns=open(p).read()\nold13=re.search(r\"\\| A13 \\|[^\\n]*\\n\", s).group(0)\ns=s.replace(old13,\"| A13 | X-User-Id is decoded from latin1 bytes to UTF-8 (the raw value is kept when the bytes are not valid UTF-8; a leading BOM is kept), after Node has trimmed spaces at both ends. Missing, empty, or over 50 code points of the decoded value → 400 INVALID_REQUEST. |\\n\")\nold27=re.search(r\"\\| A27 \\|[^\\n]*\\n\", s).group(0)\nnew=old27+\"\"\"| A28 | GET /health always answers 200, reports each connection (Postgres, Redis) in the body, and needs no X-User-Id. |\n| A29 | The seeded event's fixed id is `00000000-0000-4000-8000-000000000001`. The page uses it as a constant. |\n| A30 | Required env vars, checked at startup: INSTANCE_ID, DATABASE_URL and PG_POOL_SIZE for every process; REDIS_URL only for the API (the worker doesn't load RedisModule). |\n| A31 | The X-User-Id check runs only on routes that exist: an unknown route is 404 even without the header, and a malformed JSON body is 400 before the header is checked. |\n| A32 | Errors Nest raises itself use the same format with these codes: 404 → NOT_FOUND (unknown route), any other 4xx → INVALID_REQUEST (malformed JSON; a 413 body too large), anything else → 500 INTERNAL_ERROR. |\n| A33 | An event id that is not a UUID → 404 EVENT_NOT_FOUND, never 400. |\n| A34 | An event's `sections` come from its seats in the database, not from a fixed list. |\n| A35 | Two X-User-Id headers are merged by Node into \"a, b\" and accepted as that one user id. |\n| A36 | The same name sent as UTF-8 or as latin1 bytes is the same user (\"José\" either way). A name that mixes valid UTF-8 with an invalid byte is kept whole as raw latin1, so its non-ASCII part looks garbled. |\n| A37 | The page sends the name as its UTF-8 bytes in a latin1 string, because `fetch` refuses other header values. |\n| A38 | nginx's own errors (malformed URL, 502, 504) are HTML from nginx, not the JSON error format. |\n\"\"\"\ns=s.replace(old27,new)\nopen(p,'w').write(s)\nEOF\nrm /home/own/.claude/projects/-home-own-shlenpower-seat-booking/memory/readme-assumptions-running-list.md /home/own/.claude/projects/-home-own-shlenpower-seat-booking/memory/apierror-headers-later.md && sed -i '/readme-assumptions-running-list.md\\|apierror-headers-later.md/d' /home/own/.claude/projects/-home-own-shlenpower-seat-booking/memory/MEMORY.md && ls /home/own/.claude/projects/-home-own-shlenpower-seat-booking/memory/ && wc -c /home/own/.claude/projects/-home-own-shlenpower-seat-booking/memory/MEMORY.md\nnpx prettier --write PLAN.md tests apps/backend/src >/dev/null; cd apps/backend && npx tsc -p tsconfig.json --noEmit && echo TSC OK",
  "description": "Apply code, test and PLAN fixes; delete memory files"
}
```

**Tool result:**

```
MEMORY.md
0 /home/own/.claude/projects/-home-own-shlenpower-seat-booking/memory/MEMORY.md
TSC OK
```

## Claude

I'm adding one assertion so the BOM fix is checked: a header that is only a BOM must now pass, because it is one code point. Then rebuilding and running the file:

**Tool call: Bash**

```
{
  "command": "cd /home/own/shlenpower-seat-booking && python3 - <<'EOF'\np='tests/reads.test.ts'; s=open(p).read()\nold=\"    expect((await api('/events', { userId: asHeader('ع'.repeat(50)) })).status).toBe(200);\\n\"\nassert s.count(old)==1\ns=s.replace(old, old+\"    // a leading BOM is kept, not stripped: a BOM alone is one code point\\n    expect((await api('/events', { userId: asHeader('\\\\uFEFF') })).status).toBe(200);\\n\")\nopen(p,'w').write(s)\nEOF\nnpx prettier --write tests >/dev/null; docker compose up -d --build 2>&1 | grep -E \"Healthy|rror\"; docker compose run --rm --build tools npm run test -w tests -- reads.test.ts 2>&1 | grep -E \"✓|×|FAIL|Tests |Error\"; npm run format:check 2>&1 | tail -1",
  "description": "Add BOM assertion, rebuild, run reads test and format check",
  "timeout": 600000
}
```

**Tool result:**

```
 Container shlenpower-seat-booking-postgres-1 Healthy 
 Container shlenpower-seat-booking-redis-1 Healthy 
 Container shlenpower-seat-booking-redis-1 Healthy 
 Container shlenpower-seat-booking-api2-1 Healthy 
 Container shlenpower-seat-booking-api1-1 Healthy 
 [32m✓[39m reads.test.ts [2m([22m[2m12 tests[22m[2m)[22m[33m 448[2mms[22m[39m
[2m      Tests [22m [1m[32m12 passed[39m[22m[90m (12)[39m
All matched files use Prettier code style!
```

**Tool call: Bash**

```
{
  "command": "git diff PLAN.md",
  "description": "Show the PLAN.md diff"
}
```

**Tool result:**

```
PLAN.md | 26 ++++++++++++++++++++++++--
 1 file changed, 24 insertions(+), 2 deletions(-)

Changes:

PLAN.md
@@ -197,7 +197,11 @@ All transactions run at READ COMMITTED.
 
 ### 4.1 Request pipeline (API), in order
 
-1. **X-User-Id:** present and 1–50 characters (counted as code points), otherwise 400 INVALID_REQUEST. Not counted toward R8.
+1. **X-User-Id:** a global guard, so it runs only on routes that exist; GET /health is exempt (Docker's healthcheck and graders call it without a user).
+   - Node reads header values as latin1 and has already trimmed spaces at both ends. The guard decodes the bytes as UTF-8
+     (`TextDecoder` with `fatal: true, ignoreBOM: true`, so a leading BOM is kept); if they are not valid UTF-8, the raw latin1 value is kept.
+   - The decoded value must be 1–50 code points, otherwise 400 INVALID_REQUEST. Not counted toward R8.
+   - The guard puts the decoded value on the request; controllers read it with `@UserId()`, never from the raw header.
 2. **Idempotency lookup** (POST /holds and POST /holds/:id/confirm, only when an Idempotency-Key is present): the read-only lookup in §4.6. It either replays the stored response, returns 422, or lets the request continue.
 3. **Rate limiter** (POST /holds only, §4.7). Every hold request that gets here counts, including ones that later end in 400. A replay never gets here.
 4. **Request validation:**
@@ -508,6 +512,8 @@ Each step ends with output shown to you, and you commit it.
 3. **Create hold**, then T1.
 4. **Confirm, cancel, and the worker release** (no waitlist yet), then T2.
 5. **Rate limiter**, then T4. Then **idempotency** (lookup before the limiter), then T5.
+   - `ApiError` carries no headers yet, and `HttpErrorFilter` turns any 5xx that is not an `ApiError` into 500 INTERNAL_ERROR.
+     Let the filter set headers from the error, and throw the 429 (with `Retry-After`) and the 503 (Redis down, A21) as `ApiError`.
 6. **Waitlist** join/cancel, GET /me, offers inside the release transaction, then T3: the throw variant, then the SIGKILL variant.
 7. **Load script.** I'll ask before the first full run.
 8. **Web page, time-boxed to 2 hours**, built in this priority order:
@@ -516,6 +522,11 @@ Each step ends with output shown to you, and you commit it.
    3. error messages for every code (including the 429 wait);
    4. the waitlist and the offer notice (plus the bookings list);
    5. EN/AR with RTL.
+   Notes for the page:
+   - It loads the event by the seeded id, kept as a constant in the page, never "the first event": GET /events grows with every test run.
+   - It sends the name as X-User-Id encoded as its UTF-8 bytes in a latin1 string (`fetch` refuses other header values);
+     the API's X-User-Id guard decodes it back.
+   - It copes with non-JSON error bodies: nginx answers malformed URLs, 502 and 504 with HTML.
    Whatever doesn't fit in the 2 hours goes into the README's "skipped" section.
 9. **DESIGN.md and README.**
    - "Where the AI was wrong" is kept up to date from step 1. Entries so far:
@@ -540,7 +551,7 @@ Each step ends with output shown to you, and you commit it.
 | A10 | 404/409 responses are stored and replayed under an idempotency key for 24 h; 400s, 429s and 500s are not stored.                                                   |
 | A11 | An idempotency key is scoped to the user; the fingerprint includes the method and path. The 24 h runs from the first request; older keys count as absent.          |
 | A12 | Confirming or cancelling someone else's hold → 404. Cancelling someone else's waitlist entry → 404. Cancelling an already-cancelled entry → 204.                   |
-| A13 | A missing or empty X-User-Id, or one over 50 characters (counted as code points), → 400 INVALID_REQUEST. Exact match, not trimmed.                                 |
+| A13 | X-User-Id is decoded from latin1 bytes to UTF-8 (the raw value is kept when the bytes are not valid UTF-8; a leading BOM is kept), after Node has trimmed spaces at both ends. Missing, empty, or over 50 code points of the decoded value → 400 INVALID_REQUEST. |
 | A14 | Unknown eventId → 404 EVENT_NOT_FOUND (a new code).                                                                                                                |
 | A15 | `bookings` in GET /me is `[{ bookingId, seatIds, createdAt }]`.                                                                                                    |
 | A16 | The seed uses a fixed event UUID; GET /events is added so the page can find it.                                                                                    |
@@ -555,3 +566,14 @@ Each step ends with output shown to you, and you commit it.
 | A25 | Poison holds: skipped after 3 failed attempts per worker process (so up to 6 in total), logged as errors; the count resets on restart.                             |
 | A26 | Seat ids in the hold response follow the request order.                                                                                                            |
 | A27 | Joining a waitlist does not trigger matching; matching runs only when seats are released. A section can therefore have free seats and waiting entries at the same time, until the next release in that section. Also documented in the README. |
+| A28 | GET /health always answers 200, reports each connection (Postgres, Redis) in the body, and needs no X-User-Id. |
+| A29 | The seeded event's fixed id is `00000000-0000-4000-8000-000000000001`. The page uses it as a constant. |
+| A30 | Required env vars, checked at startup: INSTANCE_ID, DATABASE_URL and PG_POOL_SIZE for every process; REDIS_URL only for the API (the worker doesn't load RedisModule). |
+| A31 | The X-User-Id check runs only on routes that exist: an unknown route is 404 even without the header, and a malformed JSON body is 400 before the header is checked. |
+| A32 | Errors Nest raises itself use the same format with these codes: 404 → NOT_FOUND (unknown route), any other 4xx → INVALID_REQUEST (malformed JSON; a 413 body too large), anything else → 500 INTERNAL_ERROR. |
+| A33 | An event id that is not a UUID → 404 EVENT_NOT_FOUND, never 400. |
+| A34 | An event's `sections` come from its seats in the database, not from a fixed list. |
+| A35 | Two X-User-Id headers are merged by Node into "a, b" and accepted as that one user id. |
+| A36 | The same name sent as UTF-8 or as latin1 bytes is the same user ("José" either way). A name that mixes valid UTF-8 with an invalid byte is kept whole as raw latin1, so its non-ASCII part looks garbled. |
+| A37 | The page sends the name as its UTF-8 bytes in a latin1 string, because `fetch` refuses other header values. |
+| A38 | nginx's own errors (malformed URL, 502, 504) are HTML from nginx, not the JSON error format. |
  +24 -2
```

## Claude

All eight fixes are in. After `docker compose up -d --build`, `reads.test.ts` passes (12/12) and `format:check` passes. The PLAN.md diff is above. Nothing is committed.

**Code**
1. The decoder now uses `new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })`. I added one assertion to the existing boundary test: a header that is only a BOM now gets 200, because it is one code point. With the BOM stripped it would be empty and get 400, so the test fails if the fix is undone.
2. The guard comment now says Node has already trimmed spaces at both ends of the value.
3. `lock.connect()` and `BEGIN` are now the first lines of `beforeAll`. `afterAll` sends ROLLBACK only if BEGIN ran, so it no longer hangs when `connect()` itself fails, which reordering alone didn't cover.
4. `lock.on('error')` records the error. `afterAll` then fails with "lock connection dropped, dead holds were unprotected: …" instead of the file crashing on an uncaught exception.

**PLAN.md**
5. §4.1 step 1 now describes the /health exemption, the guard running only on routes that exist, the decoding (raw value kept when the bytes aren't valid UTF-8, BOM kept, Node's trimming), the 1–50 code point limit on the decoded value, and `@UserId()`.
6. A13 is rewritten to match.
7. The step 8 note now says the page keeps the seeded id as a constant.
8. The step 5 entry now has the ApiError note. The assumptions moved to A28–A38, corrected and completed as you listed:
   - A30 now has the right env vars.
   - A35 is the merged "a, b" headers.
   - A36 is "José" either way, and garbled mixed names.
   - A37 is how the page encodes the name.

   I left the fixed event id as its own row (A29) because A16 doesn't give the value. Both memory files are deleted, and `MEMORY.md` is now empty.

The new table rows aren't padded to the column width like A1–A26. Prettier skips padding once a table has rows this long, as A27 already does, so `format:check` still passes. Nothing was skipped; the stack is up on the new code.

## User



<pasted_content id="1658">
Verified, one last PLAN.md fix before I commit:

- Fold A29 into A16 and delete A29: "The seed uses the fixed event id 00000000-0000-4000-8000-000000000001; the page uses it as a constant. GET /events is added to list events." A16's old "so the page can find it" contradicts the step 8 note.
- A31: drop the part about malformed JSON being rejected before the X-User-Id check; A9 already says it.
  Leave A29 as a gap (write "A29 merged into A16") rather than renumbering, so no existing reference breaks. Show me the diff of §8 and format:check. Stop there.
</pasted_content id="1658">


**Tool call: Bash**

```
{
  "command": "python3 - <<'EOF'\nimport re\np='PLAN.md'; s=open(p).read()\ndef row(n, text):\n    global s\n    m=re.findall(rf\"\\| A{n} \\|[^\\n]*\\n\", s); assert len(m)==1, n\n    s=s.replace(m[0], f\"| A{n} | {text} |\\n\")\nrow(16,\"The seed uses the fixed event id `00000000-0000-4000-8000-000000000001`; the page uses it as a constant. GET /events is added to list events.\")\nrow(29,\"A29 merged into A16.\")\nrow(31,\"The X-User-Id check runs only on routes that exist: an unknown route is 404 even without the header.\")\nopen(p,'w').write(s)\nEOF\nnpx prettier --write PLAN.md >/dev/null; grep -rn \"A29\\|A31\\|A16\" --include=*.md --include=*.ts . 2>/dev/null | grep -v node_modules | grep -v \"^./ai-session\"; git diff -U0 PLAN.md | sed -n '/^@@ -5[45]/,$p'; npm run format:check 2>&1 | tail -1",
  "description": "Edit A16, A29, A31, check references, show diff and format check"
}
```

**Tool result:**

````
<persisted-output>
Output too large (82.2KB). Full output saved to: /home/own/.claude/projects/-home-own-shlenpower-seat-booking/af99cfa7-7ad0-4282-830b-4e841b429771/tool-results/b6yiie0h3.txt

Preview (first 2KB):
PLAN.md:557:| A16 | The seed uses the fixed event id `00000000-0000-4000-8000-000000000001`; the page uses it as a constant. GET /events is added to list events. |
PLAN.md:570:| A29 | A29 merged into A16. |
PLAN.md:572:| A31 | The X-User-Id check runs only on routes that exist: an unknown route is 404 even without the header. |
apps/backend/src/seed-event.ts:1:// Fixed id so the seed is idempotent and the page can find the event (PLAN.md A16).
ai-session/01-planning.md:412:  "content": "# PLAN: Event Seat Booking Service\n\nTASK.md is the source of truth. This file records the agreed design and the build order.\n\"Done\" for any step means it was run against `docker compose up` and the output was shown.\n\n## 1. Repo layout\n\n```\npackage.json              npm workspaces; scripts: test, load (both: docker compose run --rm tools ...)\ndocker-compose.yml\nDockerfile                multi-stage: \"backend\" image (api, worker, migrate, tools) and \"web\" image\nnginx/nginx.conf          upstream api1 + api2, round robin, port 80 (host 8080)\npackages/db/              pg Pool factory, SQL migrations (node-pg-migrate, .sql files), seed script\napps/api/                 NestJS, plain pg (no ORM): controllers, X-User-Id guard, rate limiter, idempotency\napps/worker/              plain Node process: sweeper loop, releaseHold(), idempotency key cleanup\napps/web/                 Next.js page; rewrites /api/* -> http://nginx (same origin, no CORS)\ntests/                    Vitest integration tests T1-T5 + helpers (per-test event fixture)\nload/                     load script\nPLAN.md  DESIGN.md  README.md\n```\n\nTests and the load script run inside the `tools` container on the compose network. Only ports 8080 (nginx) and 3000 (web) are published.\nPostgres and Redis get no host ports, which avoids the clash with whatever already uses 6379 on the host.\n\n## 2. Schema\n\nMigration `001_init.sql` is the reviewed schema from `~/Downloads/shlenpower-schema.sql`, unchanged:\n\n
...
</persisted-output>
````

**Tool call: Bash**

```
{
  "command": "git diff -U0 PLAN.md | awk '/^@@ -5[4-9][0-9]/{p=1} p'; npm run format:check 2>&1 | tail -1",
  "description": "Show the §8 part of the PLAN.md diff and run format check"
}
```

**Tool result:**

```
@@ -543 +554 @@ Each step ends with output shown to you, and you commit it.
-| A13 | A missing or empty X-User-Id, or one over 50 characters (counted as code points), → 400 INVALID_REQUEST. Exact match, not trimmed.                                 |
+| A13 | X-User-Id is decoded from latin1 bytes to UTF-8 (the raw value is kept when the bytes are not valid UTF-8; a leading BOM is kept), after Node has trimmed spaces at both ends. Missing, empty, or over 50 code points of the decoded value → 400 INVALID_REQUEST. |
@@ -546 +557 @@ Each step ends with output shown to you, and you commit it.
-| A16 | The seed uses a fixed event UUID; GET /events is added so the page can find it.                                                                                    |
+| A16 | The seed uses the fixed event id `00000000-0000-4000-8000-000000000001`; the page uses it as a constant. GET /events is added to list events. |
@@ -557,0 +569,11 @@ Each step ends with output shown to you, and you commit it.
+| A28 | GET /health always answers 200, reports each connection (Postgres, Redis) in the body, and needs no X-User-Id. |
+| A29 | A29 merged into A16. |
+| A30 | Required env vars, checked at startup: INSTANCE_ID, DATABASE_URL and PG_POOL_SIZE for every process; REDIS_URL only for the API (the worker doesn't load RedisModule). |
+| A31 | The X-User-Id check runs only on routes that exist: an unknown route is 404 even without the header. |
+| A32 | Errors Nest raises itself use the same format with these codes: 404 → NOT_FOUND (unknown route), any other 4xx → INVALID_REQUEST (malformed JSON; a 413 body too large), anything else → 500 INTERNAL_ERROR. |
+| A33 | An event id that is not a UUID → 404 EVENT_NOT_FOUND, never 400. |
+| A34 | An event's `sections` come from its seats in the database, not from a fixed list. |
+| A35 | Two X-User-Id headers are merged by Node into "a, b" and accepted as that one user id. |
+| A36 | The same name sent as UTF-8 or as latin1 bytes is the same user ("José" either way). A name that mixes valid UTF-8 with an invalid byte is kept whole as raw latin1, so its non-ASCII part looks garbled. |
+| A37 | The page sends the name as its UTF-8 bytes in a latin1 string, because `fetch` refuses other header values. |
+| A38 | nginx's own errors (malformed URL, 502, 504) are HTML from nginx, not the JSON error format. |
All matched files use Prettier code style!
```

## Claude

I've made both changes to PLAN.md §8, and `format:check` passes. The diff of §8 is above, compared with the last commit, so it also shows the earlier A13 and A28–A38 edits.

- **A16** now reads: "The seed uses the fixed event id `00000000-0000-4000-8000-000000000001`; the page uses it as a constant. GET /events is added to list events."
- **A29** now just says "A29 merged into A16." No later rows were renumbered.
- **A31** no longer mentions malformed JSON, since A9 already covers it.

In the repo, outside `ai-session/`, only `apps/backend/src/seed-event.ts` mentions A16, and its comment ("the page can find the event") still fits the new wording.

When I checked which files mention A16, A29 or A31, my search covered `ai-session/` by mistake, and a bit of a transcript appeared in the output preview. I didn't use any of it and didn't open the saved output file.
