# MVP-API-FIX-001 — Dawam backend remediation

- Owner: Codex Cloud. Status: In review. Date: 2026-12-21 (Baghdad).
- Implementation worktree: `mvp-api-001` on `fix/mvp-api-001`, clean with zero uncommitted changes. Verified GitHub baseline `26fd08dbfacce1f2078f98ad27aac1499cf89eaa` on `integration/mvp-001`; verified GitHub final `ee4f915b9490a8115b8b5e491c6c0578eec29e6b` on `fix/mvp-api-001`. The baseline contains both pinned ancestors and their exact app trees.
- Payroll recovery: the original Cloud worktree is outside this environment. `7db3f13` had no matching local Git object, the remote payroll ref was absent, and GitHub's commit lookup found no match. The full SHA and source remain unavailable. Recovery requires access to the original worktree or a Git bundle containing the original commit.

## Changes and verification

- QA #5, #7, #9 and #12: company-wide bootstrap for admin/accountant with kiosk and employee scoping, login limits keyed by direct peer and login name with bounded shared capacity, cookie expiry on expired logout, and legacy role/context validation before payload processing or idle renewal as applicable.
- QA #10, #11 and #13: transaction holds the enabled-admin account lock for HR writes; migration 004 moves capture idempotency to company plus employee; attendance history returns the latest 500 events, payroll uses bounded month reads with neighboring accepted events, and capture returns 429 with Retry-After after 60 submissions per actor per minute. Payroll preview rejects months above 5,000 employee events.
- Changed paths: `apps/api/README.md`, `apps/api/migrations/004_attendance_scope.sql`, `apps/api/src/{app,auth,domain,login-limits,postgres,repository}.ts`, `apps/api/src/hr/postgres.ts`, and `apps/api/test/{api,auth,postgres}.test.ts`.
- From `apps/api`, `npm run typecheck` and `npm run build` passed. `npm test` with `DAWAM_TEST_DATABASE_URL` pointed at a fresh disposable loopback PostgreSQL 16 database: **42 passed, 0 failed, 0 skipped**. Coverage included synthetic fixtures, API injection, and real PostgreSQL migration, concurrency, and authorization. Browser verification remains for consolidation. `git diff --cached --check` passed. The test container was stopped.

## Handoff

Apply migration 004 in the disposable integration runtime before starting this API. The coordinator owns independent review and consolidation. Direct-peer login throttling remains process-local, with a shared peer budget behind the loopback proxy. Review web outbox handling of 429 during consolidation. Attendance and payroll policy (QA #1, #2, #6), identity provisioning (#8), and HTTPS transport (#9) remain open. Implementation and reporting path claims are released.
