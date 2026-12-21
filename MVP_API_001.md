# MVP-API-001

Owner: Codex. State: Blocked on a fresh exact-port start. The project owner retains integration authority.

The owner authorized an isolated branch from `feat/v4-core-hr-api`, local synthetic verification, confirmed API or startup fixes, and a local commit. Baseline: `b35c625`. The read-only V4 frontend reference was `c400573`. The path claim covered this record, its registry row, and `apps/api/src/main.ts` in the isolated checkout. The active UI worktree and its services stayed under existing ownership.

## Evidence

- `npm.cmd run typecheck` and `npm.cmd run build` passed after the startup change. The full `npm.cmd test` run with a fresh disposable PostgreSQL database passed 37 tests with zero failures or skips. It covered clean, populated, repeated and concurrent migrations, rollback, tenant isolation, and PostgreSQL-backed Core HR requests.
- The built migration command applied migrations 001–003 to a second empty synthetic database and succeeded on rerun. The built seed command created a synthetic employee login. Startup rejected an empty schema before migration.
- At the existing listeners, `GET /health` returned HTTP 200 and `status: ok` both directly on 3003 and through 5175. The proxy returned 401 for anonymous `GET /api/v1/auth/me`. The committed V4 Vite dev and preview configurations both bind 5175 and proxy `/health` and `/api` to 3003. The API branch alone still contains the older V2 frontend proxy on 5174/3002.
- With the built V4 API and a real Vite proxy in isolated listeners on alternate loopback ports, the smoke test preserved the configured upstream Host and sent the configured browser Origin. It verified health, wrong-Origin rejection, synthetic sign-in, cookie attributes and session continuity, HR and bootstrap headers and reads, logout, and rejection of the revoked cookie.
- Startup against the migrated database initially gave a generic error with 3003 occupied. The entry point now names the occupied loopback address on `EADDRINUSE`. The built entry point exited with code 1 and the expected message for both an occupied port and invalid synthetic mode without printing connection details.

## Handoff

The locally committed source change is limited to startup diagnostics. It does not alter authentication, ports, or integration configuration. No independent review was required for this diagnostic change. The task-owned PostgreSQL instance was stopped after verification. Existing 3003 and 5175 listeners were still serving at the final check.

The exact-port gap is starting this isolated build and a matching frontend on 3003 and 5175 and repeating authenticated smoke on those listeners. The project owner controls when those ports can be reassigned. Codex releases the task's write claim at handoff.
