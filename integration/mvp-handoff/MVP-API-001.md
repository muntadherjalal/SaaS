# MVP-API-001 — V4 API and database startup

- **Owner** — Codex. **Status** — Blocked on a fresh paired start on ports 3003 and 5175. **Date** — 2026-12-21 (Baghdad).
- **Source** — `mvp-api-001/SaaS`, branch `codex/mvp-api-001`. Baseline `b35c625e60fe745ea1a4192a63ed738c782fe577` is accessible on GitHub. Final `243275fc048e57659158a34e66415b72bb9775c8` resolves locally. GitHub could not resolve the final SHA. Git status was clean during recovery, with zero staged, unstaged or non-ignored untracked changes.

## Implementation

`apps/api/src/main.ts` now identifies the occupied loopback address on `EADDRINUSE`. The other changed paths are `MVP_API_001.md` and `PROJECT_MEMORY.md`. The API checkout still carries the older V2 Web proxy settings for 5174 and 3002. The V4 Web configuration on `feat/v4-core-hr-web` routes the 5175 proxy to API port 3003.

## Verification

- From `apps/api`, `npm.cmd run typecheck` and `npm.cmd run build` passed. `npm.cmd test` against disposable synthetic PostgreSQL passed 37 tests, with 0 failures and 0 skips. Coverage included fresh, populated, repeated and concurrent migrations, rollback, tenant isolation and PostgreSQL-backed Core HR requests.
- Built migration and seed checks applied migrations 001–003 on an empty synthetic database, reran migration, seeded a synthetic login and confirmed startup rejected an unmigrated schema. Built startup exited with code 1 as expected for an occupied port and for invalid synthetic configuration.
- Existing listeners returned HTTP 200 for `GET /health` on 3003 and through 5175. The proxy returned 401 for anonymous `GET /api/v1/auth/me`. An isolated build and real Vite proxy on alternate loopback ports passed HTTP smoke checks for health, origin enforcement, synthetic sign-in, cookie and session continuity, protected HR and bootstrap requests, logout and revoked-cookie rejection. No browser run was recorded.
- Recovery checked the committed task record, the baseline-to-final path list, and `git diff --check`. It ran no new implementation tests. The source task record says independent review was unnecessary for the startup diagnostic.

## Report handoff

The owner authorized recovery and publication of this single Markdown path under the [report-only handoff](../MVP_HANDOFF.md). Codex owns the publication path through verified readback, then returns it to the coordinator. The project owner controls port reassignment. After an approved source transfer, repeat the authenticated smoke test on a fresh pair of listeners on 3003 and 5175. The [consolidation report](MVP-CONSOLIDATION-001.md) records the shared registry path to reconcile during integration.
