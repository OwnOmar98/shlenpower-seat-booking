# Design

## 1. How double booking is prevented, and why

A seat row has one `current_hold_id` and one `current_booking_id`; it is free when both are NULL. Every transaction that writes seats first locks all the seats it will touch in one `SELECT ... ORDER BY section, row_number, seat_number FOR NO KEY UPDATE`, checks them, and only then writes. Two hold requests for the same seat queue on that row; the second sees the first one's hold and gets 409 (T1: 200 users, one 201).

All transactions take locks in one global order (PLAN.md §3): idempotency key row, hold rows, section advisory locks, seats (one sorted SELECT), waitlist entries, new hold rows. So lock waits can't form a cycle. The one exception, an offer checking the waitlisted user's active hold after seats, uses `NOWAIT` and skips the user instead of waiting.

The schema is the backstop if the code is wrong: `CHECK (current_hold_id IS NULL OR current_booking_id IS NULL)`, a partial unique index for one active hold per user, `UNIQUE (bookings.hold_id)`, `UNIQUE (holds.waitlist_entry_id)` (one offer per entry), and `CHECK (expires_at = created_at + 10 minutes)`.

Time comes from the database. Both hold timestamps come from one `clock_timestamp()`, and every expiry decision is a conditional UPDATE (`... AND expires_at > clock_timestamp()`) that runs after the hold row lock is held. Confirm and the worker serialize on that row, and the loser sees the winner's status (R5). A release and its offers are one transaction, claimed with `SKIP LOCKED` and guarded by `released_at`, so a crash rolls all of it back and a second run is a no-op (R10).

Why: one Postgres transaction covers seat, hold, booking and offer, so there is no second store to reconcile. With row locks at READ COMMITTED, a conflict waits milliseconds instead of failing and retrying.

## 2. What breaks first at 50,000 seats and 200,000 people

In the order I expect it to break:

1. **Polling.** Each open page fetches every seat and GET /me once a second: 34 KB for 500 seats, about 3.4 MB from a 50,000-row join for 50,000, times 200,000 pages, every second. Fix: API instances learn seat changes from Postgres LISTEN/NOTIFY (or Redis pub/sub) and push only the changed seats over server-sent events; a reconnect loads a snapshot cached for a second. GET /me rides the same stream.
2. **Connections.** Each API has a pool of 20, opened lazily. Hold transactions waiting on hot seats keep their connection; other requests queue and fail after 2 s. The cold start shows even at 1,000 users: p95 349 ms cold against 69 ms warm, 770 against 32 in another pair. Fix: more API instances behind PgBouncer in transaction mode, pools sized from measurements and opened at startup, and a waiting room that admits buyers at the rate the database can serve.
3. **Hot sections.** A release takes its section's advisory lock and locks every free seat in the section; waitlist joins take the same lock. With thousands of seats per section, releases and joins in the popular sections run one at a time. Fix: lock only as many free seats as the waiting entries need, and key the lock on blocks of rows.
4. **The sweeper.** Two workers, one hold per transaction: 100 cancelled holds took 623 ms, about 160 a second. When tens of thousands of holds expire ten minutes after opening, seats stay "held" for minutes. The idempotency key cleanup runs inline in the same loop. Fix: more workers (`SKIP LOCKED` scales out), batched claims, a NOTIFY wake-up, and the key cleanup on its own timer in small batches.
5. **Redis.** One instance holds every rate-limit window; if it stops, every hold request gets 503 (fail closed). Fix: a replica with automatic failover.
6. **GET /me.** It filters by user across all events, but every user index starts with `event_id`, so it scans. Fix: scope it to an event, or add `user_id` indexes.

## 3. What to monitor and alert on

| Signal                                                       | Alert when                                       |
| ------------------------------------------------------------ | ------------------------------------------------ |
| Expired or cancelled holds with `released_at` NULL           | any older than 5 s, for 1 minute                 |
| Release lag: `released_at - expires_at` of expired holds     | p95 above 2 s                                    |
| Poison holds (the worker's "skipping it from now on" log)    | any                                              |
| 503 SERVICE_UNAVAILABLE on POST /holds (limiter down)        | above 1% of hold requests for 1 minute           |
| Deadlocks (`pg_stat_database.deadlocks`)                     | any increase: the lock order says there are none |
| Lock waits (`log_lock_waits`, waiting rows in `pg_locks`)    | waits over 500 ms, or 50 waiting, for 1 minute   |
| Pool saturation: requests waiting for a client, 2 s timeouts | any timeout; connections above 80% of the max    |
| p95 per endpoint                                             | hold or confirm above 300 ms, seats above 200 ms |
| 5xx rate (a 500 is a bug or a failed invariant assertion)    | above 0.5% for 5 minutes                         |
| The load script's four database invariant checks, hourly     | any row: wake someone up                         |

## 4. Rejected: seat locks in Redis

Redis `SET seat NX PX 600000` per seat is the usual fast answer. An all-or-nothing hold of up to 6 seats needs a Lua script, and the hold, the booking and the offer still live in Postgres, so two stores must agree: a crash between them leaves a seat locked in Redis with no hold, or a hold without its lock. Expiry by key TTL runs on Redis's clock, not the database's (R4), and a confirm in Postgres would race a TTL it can't lock (R5). Postgres row locks give all of this in one transaction. They are slower than Redis, but at this scale polling and connections run out long before lock speed does.
