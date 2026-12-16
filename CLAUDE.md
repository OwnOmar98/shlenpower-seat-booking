# Working rules for this repo

The brief is TASK.md. It is the source of truth; if anything here or in my messages conflicts with it, point it out and ask.

- Never run git commit, push, or branch commands. I review each phase and commit it myself.
- Don't change an agreed design decision without telling me first and saying why.
- Schema changes go through a new migration file. Never edit an applied migration, never let code create or alter tables.
- "Done" means you ran it and showed me the output: the test run, the curl, the query. Tests run against the stack from `docker compose up` (real Postgres and Redis, no mocks).
- Run only the tests for the part you changed. Ask before running the full load script.
- If you assume something the brief doesn't say, tell me, so it can go in the README.
- Don't add features, options or abstractions I didn't ask for.
- The agreed design is in PLAN.md. Follow it; flag any change before making it.
