# Dawam synthetic demo API

V1-001 implements the [V1-000 API contract](https://github.com/muntadherjalal/SaaS/issues/6) in an independent Node.js, TypeScript, and Fastify package. Use Node.js 22.18 or later and npm. Run these commands from `apps/api`.

```sh
npm ci
npm run typecheck
npm run build
npm test
```

## Run locally

The entry point requires `DAWAM_DEMO=synthetic` and refuses startup when `NODE_ENV=production`. It binds to `127.0.0.1` on `PORT` (default `3001`). The Vite origins `http://localhost:5173` and `http://127.0.0.1:5173` are allowed by default. Use `DAWAM_WEB_ORIGIN` for an additional exact loopback HTTP origin.

```sh
DAWAM_DEMO=synthetic DAWAM_STORAGE=memory npm start
curl http://127.0.0.1:3001/health
curl -H 'X-Dawam-Demo-Actor: employee-1' http://127.0.0.1:3001/api/v1/demo/bootstrap
```

The memory adapter is a volatile demo and loses its records at restart. Select PostgreSQL explicitly for durable local storage. Use an existing loopback PostgreSQL server and a dedicated, empty synthetic database named `dawam_demo`. The local role needs permission to create and write the `dawam_demo` schema. Configure database authentication locally and keep credentials out of Git.

```sh
createdb -h 127.0.0.1 dawam_demo
export DATABASE_URL=postgresql://127.0.0.1:5432/dawam_demo
DAWAM_DEMO=synthetic npm run db:migrate
DAWAM_DEMO=synthetic DAWAM_STORAGE=postgres npm start
```

Adjust the loopback port and local role for your installation. The migration is repeatable and seeds two synthetic tenants. PostgreSQL startup fails if the database is unavailable or the schema is missing. The API never falls back to memory after a PostgreSQL error.

To exercise the PostgreSQL tests, create a fresh database named `dawam_demo_test` or `dawam_demo_test_<suffix>` on a loopback server. The test applies the migration and leaves synthetic records in that disposable database. Use a fresh database for each run.

```sh
createdb -h 127.0.0.1 dawam_demo_test
DAWAM_TEST_DATABASE_URL=postgresql://127.0.0.1:5432/dawam_demo_test npm test
```

## Contract behavior

- `GET /health` is available without an actor header. Other routes use `X-Dawam-Demo-Actor` with `admin`, `accountant`, `employee-1`, `employee-2`, or `kiosk`. This header selects a synthetic identity for the local demo. The second tenant supplies repository and authorization test data.
- `GET /api/v1/demo/bootstrap` returns the scoped branch and a minimal employee directory. Employees see their own entry. Admins and accountants read tenant attendance and payroll. Kiosk can capture for an employee in its configured branch, and its read access is limited to bootstrap. Employees capture their own `PHONE` events and read their own attendance and payroll. Kiosk capture uses `KIOSK`.
- `POST /api/v1/attendance/events` accepts ISO UTC timestamps ending in `Z` with optional millisecond precision. It preserves the submitted timestamp and capture fields. The idempotency key is scoped to the tenant. An identical retry, including a retry of a review event, returns the original record. A changed authorized payload under the same key returns 409. Simultaneous PostgreSQL capture operations serialize within a tenant.
- `GET /api/v1/attendance` lists visible events by occurrence time. The capture sequence accepts alternating IN/OUT events strictly after the latest accepted punch. Unmatched, duplicate check-in, equal-time, and late events are retained as `REVIEW` and do not change the accepted sequence. `ACCEPTED` indicates an accepted synthetic record.
- `GET /api/v1/payroll/preview` uses a UTC calendar month. Employee 1 has a fixed monthly example of 750,000 IQD. Employee 2 has an hourly example of 4,501 IQD. The preview counts only paired, accepted intervals and clips them to the selected month. It sums their durations, floors once to whole worked minutes, and rounds hourly pay to the nearest whole IQD (half up). Adjustments are explicitly zero, with no deductions. Review punches and an open check-in affecting the month are excluded and reported as warnings.

## Verification and gaps

- Cloud Node.js 24.22.3 and npm 11.19.1. A clean `npm ci`, `npm run typecheck`, and `npm run build` passed.
- `npm test` passed all nine tests with `DAWAM_TEST_DATABASE_URL` set to disposable loopback PostgreSQL 18.7. Coverage includes tenant and role boundaries, malformed input, exact retries, concurrent capture, database constraints, overnight pairing, and monthly and hourly previews.
- The compiled migration and local HTTP smoke checks passed. The compiled entry point refused production mode, both adapters answered on loopback, and the PostgreSQL adapter retained a synthetic event after API restart.

The prototype uses synthetic identity and payroll policies. Real authentication, presence verification, review resolution, production policies, and financial compliance remain outside the prototype. The API enforces tenant scope in its application queries and composite foreign keys. Production database row-level security, retention, and load testing remain undecided. The frontend outbox and cross-branch browser integration still require the joint V1-000 review.
