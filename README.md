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

Each test file creates its own event and leaves it in the database afterwards, so a failed run can still be inspected. To reset everything (data, migrations and seed), run `docker compose down -v && docker compose up -d`.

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

## Skipped

Web page (time-boxed to 2 hours):

- No automated tests for the page itself; it is checked by hand in a browser.
- No Idempotency-Key from the page (double clicks are stopped by disabled buttons instead), and no correction for clock skew between the browser and the server.
- The Hold button stays enabled during a 429 wait; the message counts down the Retry-After seconds instead.
- The event time in brackets shows only the event's local time, as in the brief's example, even when its date differs from the viewer's.
- The waitlist is one form with a section dropdown rather than a button per section.
- Simple styling with a basic narrow-screen layout; no accessibility audit beyond native buttons, labels, `aria-pressed` / `aria-label` on seats and a visible focus outline.
