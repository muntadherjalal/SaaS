# MVP-READINESS-001 — Dawam MVP readiness audit

- Task ID: `MVP-READINESS-001`
- Owner: Antigravity
- Status: Done (read-only readiness audit complete)
- Date: 2026-12-20 (UTC)

## Audited revision baseline

Read-only audit performed from local `main` worktree (`SaaS`) inspecting GitHub-matching refs without editing files, installing dependencies, fetching, merging, or pushing:

- `main` / `origin/main`: `d67622b60f81ddd1981ed261c7bcfd2a396885f1` (accessible on GitHub)
- `origin/ops/coordination`: `1db0240fef6e112f2d950a89c995d674460f7e36` (accessible on GitHub)
- `origin/feat/v4-core-hr-api`: `b35c625e60fe745ea1a4192a63ed738c782fe577` (accessible on GitHub)
- `origin/feat/v4-core-hr-web`: `c4005735a8c677e673de97f9fa79353c9ba130aa` (accessible on GitHub)
- `origin/feat/v4-liquid-glass`: `59d283e1520702171b5d0908a0f380d72b7c6389` (accessible on GitHub; ancestor `1311ce3d31c696787a7e4b4af9ef63c59dabfb58`)
- `origin/integration/v2-auth`: `f10100db2147843d7d5c9f1a5936267292056860` (accessible on GitHub)
- `origin/ops/automation-tools`: `3e34bdc55c18576403df3bef189f872f07e04904` (accessible on GitHub)
- Local `codex/v4-design-002` inspected at audit time: `c4960edbf24126ff036a397c65a8e29ca986ffa0` (local-only; subsequently advanced locally to `8aab4906bb2dbbbbd9759a196091d3e210db2882`, not on GitHub)
- Final commit: None (read-only audit; no code commit produced)
- Worktree status: Clean (`SaaS`, `SaaS-v4-api`, and `SaaS-v4-web` all have zero uncommitted or untracked changes)

## Changes

- No code changes (read-only audit). UI styling/theme integration was intentionally excluded to avoid duplicating Codex's active UI task (`V4-DESIGN-002` / `UI-IMPLEMENT-001`).

## Summary of prioritized MVP blockers (P0)

1. **V4 API and V4 Web are unintegrated and unverified together** — `feat/v4-core-hr-api` carries old V2 Web and `feat/v4-core-hr-web` carries old V2 API; no `integration/v4` branch or V4 runtime/E2E verifier exists (`ops/tools/Dawam-V2-Verify.mjs` still targets V2 ports/DB). Browser `online` recovery in `apps/web/src/App.tsx` flushes the outbox without triggering `hr.reconnectAndVerify()`.
2. **Hardcoded synthetic-only runtime and schema locks** — `apps/api/src/config.ts` hard-fails unless `NODE_ENV !== 'production'`, `DAWAM_DEMO === 'synthetic'`, fixed loopback `127.0.0.1:3003`/`5175`, and `dawam_demo_v4`. `apps/api/src/auth.ts` omits `Secure` on session cookies, `apps/api/src/app.ts` hardcodes `trustProxy: false`, and `apps/api/src/postgres.ts` unconditionally seeds synthetic fixtures.
3. **Multi-branch bootstrap wiring bug** — `GET /api/v1/demo/bootstrap` (`apps/api/src/app.ts`) filters employees to `actor.branch.id` even for `admin`/`accountant`, making employees in newly created V4 branches unreachable in `AttendanceTable` and `PayrollPanel`.
4. **Incomplete Core HR employee lifecycle** — `POST /api/v1/hr/employees` is absent/gated; `POST /api/v1/hr/employees/:id/update` cannot manage `payPolicy`/`payRate` (omitted from `HrEmployee` DTO), transfer `branchId`, or deactivate/offboard employees.
5. **Missing company operational settings & tenant onboarding** — `companies` lacks `timezone` (`Asia/Baghdad` vs hardcoded UTC) and `currency` (hardcoded `'IQD'`); branches/departments cannot be archived; no real tenant/admin provisioning CLI exists.
6. **No user account lifecycle & rigid username/employee coupling** — `apps/api/src/auth-seed.ts` seeds 7 hardcoded accounts only; `apps/api/migrations/002_auth.sql` enforces `employee_id = username` for employees and `employee_id IS NULL` for non-employees, blocking manager/accountant employee profiles and decoupled login IDs.
7. **Incomplete RBAC boundaries & unreadable audit trail** — Missing `branch_manager` (branch-scoped attendance review) and accountant payroll write permissions; `hr_audit` has no read endpoint or UI.
8. **Unverified attendance capture & untrusted client timestamps** — `PunchCard.tsx` never sends `demoCode`; server checks only `KIOSK -> DEMO_PIN` / `PHONE -> DEMO_QR` string pairing and trusts client-supplied `occurredAt` directly for sequence status and payroll math.
9. **No `REVIEW` exception resolution or bounded attendance queries** — Out-of-order/missed punches remain `REVIEW` permanently and are silently excluded from payroll; `GET /api/v1/attendance` returns unbounded company history without date/branch/status pagination.
10. **Preview-only payroll** — `GET /api/v1/payroll/preview` computes transiently in memory with `adjustmentsAmount: 0`, UTC month boundaries, single-employee scope only, hardcoded default `'2026-12'` in `App.tsx`, and no advances/deductions, persisted runs (`DRAFT` -> `APPROVED` -> `PAID`), locking, or bulk CSV/payslip export.

## Parallel implementation plan proposed

- **Wave 1 (parallel backend/ops, disjoint from active UI theme files):**
  - `T1`: V4 full-stack integration (`integration/v4`), bootstrap company-wide employee scope fix, auto-reconnect HR verification, and V4 verifier (`ops/tools/Dawam-V4-Verify.mjs`).
  - `T2`: Pilot runtime config (`Secure` cookie, `trustProxy`, env-driven host/port/origin/DB), clean schema vs seed separation, and tenant/admin provisioning CLI (`004_pilot_schema.sql`).
  - `T3`: Core HR lifecycle (employee create/pay/transfer/offboard, org archive, audit read) and Identity/RBAC API (`/api/v1/admin/accounts`, relaxed `002_auth.sql` constraint, `branch_manager`, accountant payroll write) (`005_hr_identity_rbac.sql`).
  - `T4`: Attendance integrity (real per-employee kiosk PIN hash, signed/rotating branch QR token, server timestamp/skew policy, paginated attendance, audited `REVIEW` resolution) and persisted payroll runs with advances/adjustments, `Asia/Baghdad` timezone cutoffs, and CSV export (`006_attendance_payroll.sql`).
- **Wave 2 (parallel feature UI after T1 + respective Wave 1 API):** `T5` Core HR & Account Management UI, `T6` Attendance Verification & Exception Review UI, `T7` Payroll Runs & Adjustments UI.
- **Wave 3 (sequential release gate):** `T8` End-to-end pilot verification and independent security sign-off.

## Verification

- Method: Read-only Git inspection (`git ls-tree`, `git log`, `git show`) across the listed branches, migrations, API routes, Web app components, and coordination contracts.
- Automated tests / builds / synthetic DB / live browser coverage: **Not run** (strictly read-only static audit; 0 passed, 0 failed, 0 skipped). Runtime behavior was audited statically and cross-checked in `MVP-QA-001`.

## Remaining blockers, conflicts, and next integration action

- **Blockers:** All 10 P0 gaps above remain open on the current V4 branches; historical branches `ops/evidence-v2` and `ops/ui-foundation` were not fetched during the read-only audit (impact on MVP scope: unknown, expected historical only).
- **Known conflicts:** `feat/v4-core-hr-api` and `feat/v4-core-hr-web` have not yet been consolidated with each other or with `UI-IMPLEMENT-001` (`codex/v4-design-002`).
- **Suggested next integration action:** Use this blocker inventory alongside `MVP-QA-001` findings to sequence `MVP-CONSOLIDATION-001` (combining approved V4 API, V4 Web, frozen UI, and completed MVP fixes onto one local integration baseline) before running Wave 1/2 pilot hardening and real PostgreSQL + browser E2E verification.
