# MVP-QA-001 — Independent read-only security and functional review of Dawam V4

- Task ID: `MVP-QA-001`
- Owner: Antigravity
- Status: Done (read-only independent review complete; **V4 verdict: Changes requested / Blocked for MVP**)
- Date: 2026-12-20 (UTC)

## Audited revision baseline

Read-only review across preserved local worktrees (zero repository files modified, no push, no merge, no live DB mutations):

- API worktree `SaaS-v4-api`, branch `feat/v4-core-hr-api`: baseline and final commit `b35c625e60fe745ea1a4192a63ed738c782fe577` (accessible on GitHub)
- Web worktree `SaaS-v4-web`, branch `feat/v4-core-hr-web`: baseline and final commit `c4005735a8c677e673de97f9fa79353c9ba130aa` (accessible on GitHub)
- Contracts worktree `SaaS-ops` (detached HEAD), matching `origin/ops/coordination`: `1db0240fef6e112f2d950a89c995d674460f7e36` (accessible on GitHub)
- Root worktree `SaaS`, branch `main`: `d67622b60f81ddd1981ed261c7bcfd2a396885f1` (accessible on GitHub)
- Worktree status: Clean across `SaaS`, `SaaS-v4-api`, `SaaS-v4-web`, and `SaaS-ops` (zero uncommitted or untracked changes)

## Changes

- No code changes (read-only independent QA review).

## Prioritized defects found

### Critical (MVP-blocking)
1. **Missed check-out silently pairs across days/months, inflating hourly payroll** (`apps/api/src/domain.ts:54-71`, `92-107`) — Reproduced synthetically: Day 1 `IN` (08:00), missed Day 1 `OUT`, Day 2 `IN` (08:00 -> `REVIEW`), Day 2 `OUT` (17:00 -> `ACCEPTED`) pairs Day 1 `IN` with Day 2 `OUT` (`workedMinutes: 1980`, `totalAmount: 148533` IQD instead of 9h / `40509` IQD).
2. **Unbounded client-supplied `occurredAt` and unverified presence (`DEMO_PIN`/`DEMO_QR`)** (`apps/api/src/app.ts:205-217`, `apps/api/src/domain.ts:31-71`, `apps/web/src/components/PunchCard.tsx:41-73`) — Reproduced synthetically: arbitrary backdated month interval `2026-12-01T00:00:00Z` to `2026-12-31T23:59:00Z` accepted (`workedMinutes: 44639`, `totalAmount: 3348669` IQD); a single future-dated `IN` (`2099-01-01`) becomes `latestAccepted` and forces all subsequent real-time punches into `REVIEW`. `demoCode` is never sent or verified.

### High (MVP-blocking)
3. **Cross-tab offline logout bypass leaves session active and data/queue accessible** (`apps/web/src/App.tsx:733-745`, `869-884`, `1002-1023`) — Tab 1 sets `dawam_v4_pending_logout` and broadcasts `'session_changed'`, but Tab 2's `reverifyActiveSession` ignores `readPendingLogoutMarker()`, stays `authenticated`, continues displaying payroll/attendance, and allows queuing/flushing punches while the server session remains unrevoked.
4. **Stale protected salary and attendance data survive offline transition and session expiry** (`apps/web/src/App.tsx:545-548`, `911-913`, `1304-1361`) — Offline/connectivity lock clears HR state but leaves `events` and `payroll` rendered in DOM; no client-side idle (30m) or absolute (8h) expiry timer clears an unattended focused tab.
5. **Payroll UI misattributes previous employee/month salary on selection change & omits other branches** (`apps/web/src/App.tsx:1347-1357`, `apps/web/src/components/PayrollPanel.tsx:44-95`, `apps/api/src/app.ts:195-203`) — Changing employee/month does not clear or refetch `payroll` and `PayrollPanel` does not show `preview.employeeId`/`preview.month`; `/api/v1/demo/bootstrap` filters employees to `actor.branch.id` only. *(Note: overlap with `MVP-PAYROLL-001` on `PayrollPanel` staleness should be reconciled during consolidation.)*
6. **Monthly payroll pays 100% with zero attendance, uses UTC boundaries, and leaks prior-month warnings** (`apps/api/src/domain.ts:83-111`) — Reproduced synthetically: `calculatePayroll('employee-1', '2099-12', ...)` with `[]` events returns `totalAmount: 750000`, `warnings: []`; an unresolved `IN` from `2026-01-15` emits `'An open check-in was excluded.'` for `2026-12`.
7. **Global in-memory login throttling enables cross-tenant auth DoS and account lockout** (`apps/api/src/login-limits.ts:15-50`, `apps/api/src/app.ts:103`) — Reproduced synthetically: 2 concurrent invalid logins exhaust `active >= 2` and return `429` globally for all tenants; 5 failed attempts from arbitrary IPs lock out a known username for 15m; `ipCapacity = 64` fails closed globally and `trustProxy: false` collapses reverse-proxied clients into one IP bucket.
8. **Auth identity schema breaks multi-tenant isolation and blocks UUIDv4 employee accounts** (`apps/api/migrations/002_auth.sql:1-18`, `apps/api/src/auth.ts:34-55`) — Globally unique `username` with `^[a-z][a-z0-9-]{0,63}$` and `employee_id = username` blocks digit-leading UUIDv4 employee IDs (~62.5%) and prevents admins/accountants from having linked employee records.
9. **Session cookie missing `Secure` flag & production transport blocked** (`apps/api/src/auth.ts:33`, `apps/api/src/config.ts:1-23`) — Reproduced synthetically: `Set-Cookie` omits `Secure`; `config.ts` rejects `NODE_ENV === 'production'`; `POST /auth/logout` on expired sessions returns `401` without `Max-Age=0` cookie clearing.

### Medium (actionable security & integrity defects)
10. **TOCTOU authorization window in `PostgresHrRepository.mutate`** (`apps/api/src/hr/postgres.ts:88-92`) — In-transaction `auth_accounts` lock omits `AND enabled = true AND role = 'admin'`.
11. **Company-wide `clientEventId` namespace allows cross-employee collision/oracle** (`apps/api/migrations/001_demo.sql:41`, `apps/api/src/postgres.ts:200-204`, `apps/api/src/repository.ts:31-32`) — Reproduced synthetically: `employee-2` reusing `employee-1`'s `clientEventId` receives `409 EVENT_CONFLICT`.
12. **Legacy route RBAC ordering & idle-clock touch before context validation** (`apps/api/src/app.ts:117-123`, `205-240`) — Reproduced synthetically: unauthorized roles (`admin` on `/attendance/events`, `kiosk` on `/payroll/preview`) receive `400 INVALID_REQUEST` before `403 FORBIDDEN`; `bindSessionProof` touches `last_seen_at` before validating `X-Dawam-HR-Context`, extending idle timeout on rejected `400`/`409` requests.
13. **Unbounded attendance reads, missing punch rate limit, and outbox edge defects** (`apps/api/src/postgres.ts:185-193`, `apps/web/src/components/PunchCard.tsx:50-55`, `apps/web/src/outbox/indexedDbOutbox.ts:72-76`, `458-469`) — Unbounded history queries, no punch rate limit, `PunchCard` fallback to `'employee-1'` when `employees` is empty, non-CSRF `403` retried as transient in outbox, and synced outbox rows retained across logout on shared browsers.

### Controls verified passing (in tested scope)
- `GET/POST /api/v1/hr/*` enforces `bindSessionProof` + `roleGuard` in `onRequest` before body parsing/DB access, disables `HEAD`, returns uniform `404 RESOURCE_NOT_FOUND` for missing/foreign tenant IDs, and excludes `pay_policy`/`pay_rate` from HR DTOs.
- SQL queries are parameterized and tenant-filtered; HR search uses `strpos(lower(...), lower($2)) > 0` inside `REPEATABLE READ READ ONLY` transactions; `hr_audit` commits atomically with mutations.
- `apps/web/public/sw.js` excludes `/api`, `/health`, and auth/CSRF/HR-context headers; no credentials or HR records are stored in `localStorage`/`sessionStorage`.

## Verification

- **API existing unit suite** (`apps/api`, `DAWAM_TEST_DATABASE_URL=""`, `DATABASE_URL=""`, `npm test` -> `node --disable-warning=ExperimentalWarning --experimental-strip-types --test test/*.test.ts`): **32 passed, 0 failed, 1 skipped** (PostgreSQL integration test intentionally skipped in read-only mode; in-memory/synthetic coverage).
- **Web existing unit suite** (`apps/web`, `npm test` -> `vitest run`): **70 passed, 0 failed, 0 skipped** across 5 test files (`client.test.ts`: 12, `indexedDbOutbox.test.ts`: 11, `ui.test.tsx`: 8, `App.test.tsx`: 21, `hr.test.tsx`: 18; jsdom/fixture coverage).
- **Targeted isolated synthetic checks** (ephemeral Node script outside repo run via `node --disable-warning=ExperimentalWarning --experimental-strip-types` against `createApp`, `MemoryRepository`, `MemoryAuthRepository`, `calculatePayroll`, and `LoginLimits`): **7 isolated checks run, all 7 reproduced the reported API defects** (findings #1, #2, #6, #7, #9, #11, #12).
- **Real synthetic PostgreSQL DB & live browser coverage:** Not run (read-only review scope; PostgreSQL integration and live multi-tab browser execution remain to be verified after fixes and consolidation).

## Remaining blockers, conflicts, and next integration action

- **Blockers:** Critical (#1–#2) and High (#3–#9) findings block MVP release until remediated and independently re-verified.
- **Known overlaps/conflicts:** Finding #5 (`PayrollPanel` stale selection) overlaps with fixes reported in `MVP-PAYROLL-001`; findings #1, #2, #11, #13 intersect `MVP-ATTENDANCE-001` scope; findings #5 (bootstrap scope), #7, #8, #9, #10, #12 intersect `MVP-API-001` / pilot hardening.
- **Suggested next integration action:** Triage Critical/High findings against completed task branches during `MVP-CONSOLIDATION-001`, resolve any unfixed Critical/High defects before merging to an integration baseline, and then run full real synthetic PostgreSQL + live multi-tab browser E2E verification.
