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
