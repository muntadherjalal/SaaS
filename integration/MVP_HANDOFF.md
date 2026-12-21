# DAWAM MVP — Agent handoff

Owner approved this private branch for concise, sanitized task evidence only. No source changes, code pushes to other branches, merge to main, deployment, credentials, raw logs, personal data, or real company data are authorized. Existing task scopes and repository AGENTS.md remain in force.

## Task reports
Each task owner publishes **one** Markdown report under `integration/mvp-handoff/<TASK-ID>.md` on `ops/mvp-handoff`. Use the exact ID from the task (or the matching audit ID below):
- UI-IMPLEMENT-001 — frozen UI integration
- MVP-API-001 — API/DB integration
- MVP-PAYROLL-001 — payroll
- MVP-ATTENDANCE-001 — attendance
- MVP-QA-001 — independent QA
- MVP-READINESS-001 — Antigravity readiness audit
- MVP-CONSOLIDATION-001 — local consolidation

## Required format (brief)
- Task ID, owner, status (Done / In review / Blocked), date.
- Actual source worktree and branch (no private personal paths if not needed), full baseline and final commit SHA, whether commit is local/cloud/accessible on GitHub.
- Changed paths and concise implementation summary; if read-only, say no code changes.
- Exact verification commands/methods, pass/fail/skipped counts, real synthetic DB vs fixture/browser coverage.
- Remaining blockers, known conflicts and suggested next integration action.
- Whether the working tree is clean and whether there are uncommitted changes.
- Do not claim completion for untested work. If evidence is unavailable, label it unknown.

## Publication procedure
Use GitHub's file API or an isolated reporting worktree, never switch the active implementation worktree. Fetch the latest `origin/ops/mvp-handoff`, add only the task's Markdown report, then commit and push strictly to `ops/mvp-handoff`. Verify the published file. If rejected due to a concurrent report, fetch and rebase the reporting commit only (no force push); if conflict, stop and report. Do not overwrite another agent's report. If your environment cannot publish, preserve the report locally or in the cloud task response and state the blocker. Code remains in its implementation worktree; publishing a report does not publish its code.

Coordinator can read this branch directly and use the commit IDs to plan a single local MVP integration. Local-only or cloud-only commits must later be transferred through an explicitly approved mechanism; no automatic code pushes are authorized.


## Owner authorization update — 2026-12-21 (Baghdad)

The owner explicitly approved publishing the integrated source and isolated remediation branches to this private repository. This supersedes the previous report-only restriction **only** for these named branches. No main changes, production deployment, final release merge, force-push, secrets, real company data, or unrelated work. Preserve completed Silver/Graphite design, existing worktrees and pinned history. Do not reactivate custom dispatchers or unattended automation.

### MVP delivery wave (coordinator: ChatGPT)

- **Codex Local / MVP-INTEGRATION-001:** Continue the existing integration task from its exact pinned local tips; inspect an existing integration worktree rather than recreate it. Verify both ancestors, reconcile shared records, publish verified source to `integration/mvp-001` (non-force push, source-only synthetic-safe review). If paired runtime is blocked, publish the clean integrated source with an explicit blocker, never a false test pass. Obtain a fresh exact-port 3003/5175 run against disposable synthetic PostgreSQL and live authenticated browser checks; update the existing task report with the exact remote SHA and verification results. No substitute older tip.
- **Antigravity / MVP-WEB-FIX-001:** In parallel, first recover any original attendance task evidence; do not invent a candidate. Once `integration/mvp-001` is available, branch from its verified exact SHA as `fix/mvp-web-001`. Own frontend-only fixes for QA #3, #4, #5 (stale payroll selection), #13 (web/outbox portion) including regression tests. Preserve frozen design, do not change API files or overwrite Cloud's recovered payroll history. Review any recovered payroll patch first, reuse applicable existing changes, avoid duplicate implementation. Run web typecheck/build/tests and live synthetic-browser coverage where feasible. Publish branch and a single concise result in the task report.
- **Codex Cloud / MVP-API-FIX-001:** In parallel, obtain the original payroll worktree's full SHA and reviewed source (reported prefix `7db3f13`); if it exists, publish the recovered exact commit on `fix/mvp-payroll-001` without rewriting it or merging V2 into V4. If unavailable, state precisely why. After integration SHA is available, create `fix/mvp-api-001` from it. Own backend-only remediation and regression tests: QA #5 bootstrap scope, #7 login throttling, #9 expired logout cookie clearing (keep synthetic-only transport), #10 transactional authorization, #11 idempotency scope, #12 validation/idle ordering, #13 bounded reads and submission protection. Review existing code first; flag semantic choices needing owner policy rather than inventing payroll, attendance verification or production/security settings. Run API tests/typecheck/build and real disposable synthetic PostgreSQL tests if available. Publish branch and one concise task result.
- **Shared next gate:** Work on exact integration SHA; no agent independently integrates or merges others' fixes. Coordinator reviews branch diffs and test evidence before source consolidation. QA #1, #2, #6 require a consistent attendance/payroll policy before changing financial semantics; #8 identity/provisioning and #9 HTTPS pilot runtime remain open until scoped correctly. Treat QA's other pilot feature gaps as separate scope decisions, not silently completed. Do not call MVP release-ready until Critical/High findings and independent verification are resolved.
- **Reporting:** Only existing integration report and one concise result per new implementation task; GitHub branch/commit and test counts are the handoff. No repeated approval requests for the specifically authorized work. Stop on secrets, real data, unexpected conflicts, or owner policy changes. No final release merge or deployment without owner approval.
