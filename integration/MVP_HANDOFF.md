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
