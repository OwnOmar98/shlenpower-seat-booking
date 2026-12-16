# Working rules for this repo

The brief is TASK.md. It is the source of truth; if anything here or in my messages conflicts with it, point it out and ask. TASK.md is deliberately not committed (private brief), so never link to it from committed docs; the README says the brief is not included.

- Never run git commands that change history or the working tree (commit, push, branch, checkout, restore, reset, clean, stash...). I review each phase and commit it myself; .claude/settings.json blocks them. Read-only git (status, diff, log) is fine.
- "Done" means you ran it and showed me the output: the test run, the curl, the query. Tests run against the stack from `docker compose up` (real Postgres and Redis, no mocks).
- Run only the tests for the part you changed. Ask before running the full load script.
- If you assume something the brief doesn't say, tell me, so it can go in the README.
- Don't add features, options or abstractions I didn't ask for.
- The agreed design is in PLAN.md. Follow it; before changing any decision in it, tell me and say why.
- ai-session/ holds exported transcripts of past AI sessions, kept for the reviewers. Never read, search or edit them; they contain outdated designs. PLAN.md is the current design.
- Database rules are in .claude/rules/database.md, testing rules in .claude/rules/testing.md.
