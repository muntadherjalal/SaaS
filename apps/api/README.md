# Dawam synthetic V4 API

The API uses server-side PostgreSQL sessions and is limited to the local synthetic pilot. Run the commands below from `apps/api` with Node.js 22.18 or later. Install only the locked dependencies with the owner's approval.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run build
npm test
```

## Run locally

Use the owner-configured loopback PostgreSQL database `dawam_demo_v4` with a non-superuser role. Make its connection URL available as `DATABASE_URL` in the local process environment without printing it. Startup, migration, and seeding require `DAWAM_DEMO=synthetic` and refuse production mode. The API binds to `127.0.0.1:3003`. The browser uses `http://127.0.0.1:5175` through the Vite proxy.

```powershell
$env:DAWAM_DEMO = 'synthetic'
npm run db:migrate
npm run auth:seed -- employee-1
npm start
```

Before each seed command, supply the owner-set `DAWAM_AUTH_SEED_PASSWORD` through the local process environment. Use a strong password of 15–128 characters. Remove the password from the environment after seeding. The seed accepts one username and fails if that account already exists. Available accounts are `admin`, `accountant`, `employee-1`, `employee-2`, and `kiosk` in company 1, and `admin-2` and `employee-3` in company 2.

Migration applies the attendance, authentication, and Core HR schemas in a single transaction. It seeds missing synthetic companies, branches, and employees. Startup checks the connected database, the required Core HR schema, and the employee-scoped attendance key before listening. Apply the migration before starting this version. The existing seed command provisions only the listed synthetic sign-ins.

## Contract behavior

- `GET /health` is public. `POST /api/v1/auth/login` takes JSON credentials and returns the current actor and CSRF token along with the session cookie. `GET /api/v1/auth/me` returns the current actor, CSRF token, effective deadline in epoch milliseconds, and opaque session reference for an active session. Login returns the same metadata. Session inspection leaves the idle deadline unchanged. Successful authenticated responses provide the remaining deadline in the X-Dawam-Session-Remaining-Ms header. `POST /api/v1/auth/logout` revokes the session and expires the cookie.
- Login, logout, and attendance capture require the exact origin `http://127.0.0.1:5175`. Logout requires `X-Dawam-CSRF` for an active session. An expired session returns 401 and clears the cookie. Login and capture require JSON. API responses use `Cache-Control: no-store`.
- V4 bootstrap, attendance reads, payroll preview, and attendance capture require both the current session's `X-Dawam-CSRF` and the canonical `X-Dawam-HR-Context` bound to the authenticated actor. Web clients must send both headers for these requests.
- `dawam_v4_session` is host-only, HttpOnly, and SameSite=Strict with Path=/. Session validation enforces eight hours absolute and 30 minutes idle. Login replaces the presented session. Disabling an account revokes all its sessions in the same database transaction. Independently established sessions can coexist. Requests already authorized before revocation may finish.
- Bootstrap returns the current branch and a minimal employee directory. Admins and accountants see company-wide employees and can read their attendance and payroll. Kiosks see their assigned branch and capture `KIOSK` events with `DEMO_PIN`. Employees see only themselves, capture their own `PHONE` events with `DEMO_QR`, and read their own attendance and payroll.
- Capture preserves the submitted event and scopes client event IDs to the company and employee. An identical authorized retry returns the original record. A changed payload under that same key returns 409. Unmatched, duplicate, equal-time, and late punches are retained as `REVIEW`. The synthetic API allows 60 authenticated capture attempts per actor per minute, including retries. A 429 carries `Retry-After`.
- Attendance history returns the latest 500 events in chronological order. Payroll previews use UTC calendar months and paired accepted intervals, with whole worked minutes and whole-IQD rounding. The repository includes adjacent accepted events to preserve month-spanning intervals. A month with more than 5,000 events for the selected employee returns 422.

## V4-001a verification and handoff

The approved r2 activation, issue #17, and exact path claim are on the coordination ref. The API worktree baseline is `f10100db2147843d7d5c9f1a5936267292056860` on `feat/v4-core-hr-api`. V4-001a added the data layer for company settings, organization, and existing profiles.

Local checks on Windows with Node.js 24.15.0 passed typecheck and build. The implementation process reported 22 passed, zero failed, and one PostgreSQL skip. The owner subsequently ran the full suite against a fresh disposable V4 PostgreSQL database and reported 26 passed, zero failed, and zero skipped. That run included fresh and populated migration, exact database identity, collision rollback, concurrent migrations, tenant scope, version checks, audit atomicity, and rerun preservation. The checkpoint path list was checked against the r2 manifest, and migrations 001 and 002 matched the pinned baseline checkout byte for byte. V4-001a passed its stage gates. Independent implementation review belongs to V4-003.

Set `DAWAM_TEST_DATABASE_URL` in the owner-local PowerShell session using the approved connection for a fresh, disposable `dawam_demo_test_v4_<alphanumeric>` database. Run the following command from the worktree. The suite rolls back its fresh-schema probe and then commits synthetic V2-style setup and V4 test rows. Use a fresh disposable database for each run.

```powershell
Set-Location 'E:\SaaS-v4-api\apps\api'
if (-not $env:DAWAM_TEST_DATABASE_URL) { throw 'Set the disposable V4 test database URL locally first.' }
npm.cmd test
```

The PostgreSQL suite covers fresh, populated, repeated, and concurrent migration, tenant-scoped repository operations, constraint enforcement, audit rollback, and the legacy attendance/session regressions. Report counts and the PostgreSQL result without connection details. Use a new disposable database for subsequent verification.

## V4-001b verification and handoff

The HR API under `/api/v1/hr` serves company settings, branch and department directories, and existing employee profiles. Every registered HR route requires the current session, its `X-Dawam-CSRF` proof, and canonical `X-Dawam-HR-Context`. Admins can edit company settings and existing profiles and create or rename organizational units. Accountants have directory read access, employees can read their own profile, and all four roles can read company display settings. Employee creation remains prohibited.

Typecheck and build passed at tested code SHA `6a0587fc0b67bf98f17e922dec1d2a771255b20b`. The earlier local run reported 29 passed, zero failed, and one PostgreSQL skip.

The final owner-local full suite at that same SHA used a fresh disposable V4 PostgreSQL database and reported **34 passed, 0 failed, 0 skipped, and 0 cancelled**, with exit code 0. The subtest `Core HR HTTP uses PostgreSQL for bound reads, tenant writes, and atomic versioned audit` passed in 910.6031 ms. The coordinator verified the remote tested SHA and recorded the sanitized owner-local evidence. The exact r2 commit and net paths were verified, and all protected files, including migrations 001 and 002, matched the baseline checkout byte for byte. [Issue #17 evidence](https://github.com/muntadherjalal/SaaS/issues/17#issuecomment-7888456442)

The API test-evidence gate was satisfied for that tested checkpoint. V4-003 independent re-review, combined integration verification, and explicit owner merge approval remain pending.

## V4-000 r2-A1 API verification

Typecheck and build passed. The earlier local API suite reported **32 passed, 0 failed, 1 skipped, and 0 cancelled**. HTTP regressions exercised missing, duplicate, invalid, and foreign proof, A-to-B-to-A session changes, re-login, role denials, repository isolation, and replay. That run skipped PostgreSQL because the disposable database URL was unset. [Owner-approved r2-A1 addendum](https://github.com/muntadherjalal/SaaS/issues/17#issuecomment-7888675073)

The final owner-local PostgreSQL suite at tested SHA `d603441ecbee6ed993b50e4930ed38e635b02435` reported **37 passed, 0 failed, 0 skipped, and 0 cancelled**, with exit code 0. The subtest `Core HR HTTP uses PostgreSQL for bound reads, tenant writes, and atomic versioned audit` passed in 996.0766 ms. This satisfies the r2-A1 API test-evidence gate. Independent re-review, combined integration verification, and explicit owner merge approval remain pending.

Cookies are scoped by host and path and can be sent to another service on the same host at a different TCP port. Combined browser and proxy verification belongs to the integration gate. The cookie omits Secure for the approved loopback HTTP pilot. An eventual HTTPS design requires Secure. Synthetic login throttling uses the direct peer IP and normalized login name, with a bounded process-wide work limit. The loopback proxy shares its direct-peer budget across its callers. Login and capture limits reset on process restart. A kiosk login establishes a synthetic device-account identity, and DEMO PIN/QR simulate presence verification. MFA, reset, registration, device enrollment, and production deployment are outside this pilot.
