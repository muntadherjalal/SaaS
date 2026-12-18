# Dawam synthetic V2 API

The V2 API uses server-side PostgreSQL sessions and is limited to the local synthetic pilot. Run the commands below from `apps/api` with Node.js 22.18 or later. Install only the locked dependencies with the owner's approval.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run build
npm test
```

## Run locally

Use the existing, owner-configured loopback PostgreSQL database `dawam_demo_auth`. Make its connection URL available as `DATABASE_URL` in the local process environment without printing it. Startup, migration, and seeding require `DAWAM_DEMO=synthetic` and refuse production mode. The API uses PostgreSQL and binds to `127.0.0.1:3002`. The browser uses `http://127.0.0.1:5174` through the Vite proxy.

```powershell
$env:DAWAM_DEMO = 'synthetic'
npm run db:migrate
npm run auth:seed -- employee-1
npm start
```

Before each seed command, supply the owner-set `DAWAM_AUTH_SEED_PASSWORD` through the local process environment. Use a strong password of 15–128 characters. Remove the password from the environment after seeding. The seed accepts one username and fails if that account already exists. Available accounts are `admin`, `accountant`, `employee-1`, `employee-2`, and `kiosk` in company 1, and `admin-2` and `employee-3` in company 2.

Migration applies the existing synthetic attendance schema and adds account and session tables. It populates synthetic companies, branches, and employees. Account creation is explicit. Use V2's dedicated database and ports throughout this procedure.

## Contract behavior

- `GET /health` is public. `POST /api/v1/auth/login` takes JSON credentials and returns the current actor and CSRF token along with the session cookie. `GET /api/v1/auth/me` returns the current actor and CSRF token for an active session. `POST /api/v1/auth/logout` revokes the session and expires the cookie.
- Login, logout, and attendance capture require the exact origin `http://127.0.0.1:5174`. Logout and attendance capture require `X-Dawam-CSRF`. Login and capture require JSON. API responses use `Cache-Control: no-store`.
- `dawam_session` is host-only, HttpOnly, and SameSite=Strict with Path=/. Session validation enforces eight hours absolute and 30 minutes idle. Login replaces the presented session. Disabling an account revokes all its sessions in the same database transaction. Independently established sessions can coexist. Requests already authorized before revocation may finish.
- Bootstrap returns the scoped branch and minimal employee directory. Admins and accountants read company attendance and payroll. Kiosks capture `KIOSK` events with `DEMO_PIN` within their configured branch. Employees capture their own `PHONE` events with `DEMO_QR` and read their own attendance and payroll.
- Capture preserves the submitted event, enforces the tenant-local client event ID, and returns the original record for an identical authorized retry. A changed payload under the same ID returns 409. Unmatched, duplicate, equal-time, and late punches are retained as `REVIEW`.
- Payroll previews use UTC calendar months and paired accepted intervals, with whole worked minutes and whole-IQD rounding. Open and review punches are excluded from calculations and reported when relevant.

## Verification and V2-003 handoff

The independent pre-implementation review passed. The ChatGPT Project Coordinator approved the revised F01–F06 plan before implementation. V2-003 owns implementation review and joint V2 browser/proxy verification.

V2-001 delivery checks on Windows with Node.js 24.15.0 passed typecheck and build. The API test run had 22 passes, zero failures, and one skip. PostgreSQL migration, constraints, revocation, and restart coverage was skipped because the fresh disposable test URL was unset.

`npm test` runs HTTP and business regressions using test-only repositories and runs PostgreSQL coverage when `DAWAM_TEST_DATABASE_URL` is available. For PostgreSQL verification, an owner-authorized, fresh disposable database named `dawam_demo_test_auth` or `dawam_demo_test_<alphanumeric suffix>` is required. The test suite leaves synthetic rows in that database. Use a fresh database for each run. The suite reports a skip when no test URL is provided.

Cookies are scoped by host and path and can be sent to another service on the same host at a different TCP port. V2-003 should verify the approved V2 hosts and Origin checks using only the V2 environment. The cookie omits Secure for the approved loopback HTTP pilot. An eventual HTTPS design requires Secure. Single-process login limits reset on process restart. A kiosk login establishes a synthetic device-account identity, and DEMO PIN/QR do not verify presence. MFA, reset, registration, device enrollment, and production deployment are outside this pilot.
