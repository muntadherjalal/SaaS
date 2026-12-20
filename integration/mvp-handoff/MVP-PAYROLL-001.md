# MVP-PAYROLL-001 — Payroll preview

- Owner: Codex Cloud
- Status: Done for the approved synthetic preview
- Date: 2026-12-20 (UTC)

## Implementation revision

- Source worktree: `mvp-payroll-001` in the original Cloud workspace
- Branch: `fix/mvp-payroll-001`
- Baseline: `f10100db2147843d7d5c9f1a5936267292056860` on `integration/v2-auth`, accessible on GitHub
- Final commit: `7db3f13`, recorded in the original Cloud worktree. Full SHA unknown from the available evidence. The implementation branch and commit were unavailable on GitHub at publication.
- Worktree status: Clean at implementation handoff, with zero uncommitted changes. The original Cloud worktree was outside the publication environment.

## Changes

- `apps/api/src/attendance.ts`, `apps/api/src/domain.ts`, `apps/api/src/fixtures.ts`, `apps/api/src/payroll.ts` — share attendance and payroll logic with the web test fixture while preserving the existing server calculation.
- `apps/web/src/api/fixtureClient.ts` — use the API’s synthetic rates and calculation for cross-month attendance, whole-IQD rounding and zero adjustments.
- `apps/web/src/components/PayrollPanel.tsx`, `apps/web/src/App.test.tsx` — show payroll amounts only for the selected employee and month. Add regression coverage for stale amounts and fixture calculation.

## Verification

- `apps/api`: `npm test` with `DAWAM_TEST_DATABASE_URL` set to a disposable PostgreSQL 16 container seeded with synthetic data. 23 passed, 0 failed, 0 skipped. Coverage included tenant and employee isolation, attendance pairing and payroll.
- `apps/api`: `npm run typecheck && npm run build` passed.
- `apps/web`: `npm test && npm run build` passed. Vitest ran in jsdom with a test fixture. 33 passed, 0 failed, 0 skipped. Live browser coverage is unknown.
- `apps/web`: `npm test -- src/App.test.tsx -t 'only shows payroll|calculates fixture payroll'` reproduced both defects before the fix (2 failed, 14 skipped). Both passed in the final suite.
- `git diff --cached --check` passed. A scripted comparison confirmed that the server calculation matched the baseline and checked that fixture markers were absent from the production web bundle.

## Integration

Employee-specific salary formulas, overtime, deductions, advances and approvals still require owner decisions. See the [approved preview contract](https://github.com/muntadherjalal/SaaS/issues/6) and [discovery decisions](https://github.com/muntadherjalal/SaaS/issues/2). Integration conflicts are unknown because the implementation was verified against `integration/v2-auth`. Resolve the full revision in the original Cloud worktree and arrange an approved transfer before reviewing and applying the commit to the consolidation baseline.
