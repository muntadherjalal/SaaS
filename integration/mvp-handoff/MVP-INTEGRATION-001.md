# MVP-INTEGRATION-001 — Assemble Dawam V4

- Owner approval: 2026-12-21, approved local integration of the pinned UI and API tips into a dedicated branch without modifying main or deploying.
- Executor: Codex Local (Windows). State: Active; waiting for the local execution. Coordinator: ChatGPT. Independent review remains pending.
- Baselines: UI `8aab4906bb2dbbbbd9759a196091d3e210db2882` (includes V4 Web and frozen Silver/Graphite); API `243275fc048e57659158a34e66415b72bb9775c8`. Both local-only; GitHub returned no commit for either. Do not substitute older remote tips.
- Read [consolidation](MVP-CONSOLIDATION-001.md), [QA](MVP-QA-001.md), [UI](UI-IMPLEMENT-001.md), [API](MVP-API-001.md), and DESIGN.md from ops/ui-foundation. Preserve the existing worktrees.

## Execute once
1. From the local shared Git repository, resolve both full SHAs, inspect status and merge base; verify source worktrees clean and preserve their refs. Create a new isolated worktree and local branch `integration/mvp-001` from the pinned UI tip. If the branch exists, inspect it and do not reset or overwrite it.
2. Merge the pinned API tip into that local integration branch, only if it is not already an ancestor. Reconcile PROJECT_MEMORY.md preserving both histories. Inspect all conflicts; stop on unexpected source conflicts rather than guessing. Record the merge SHA and verify both tips are ancestors. Never modify main or push source.
3. Use existing synthetic-only environment, disposable synthetic database for tests, and intended web/API loopback contract 5175/3003. Inspect occupied ports and process ownership; do not stop unrelated processes, weaken origin/security checks, expose credentials, or use production data. If the exact ports remain occupied report the blocker; do not claim success from an unrelated listener.
4. Run existing API and web test/typecheck/build suites, real synthetic PostgreSQL migrations and authenticated smoke; browser verify actual synthetic sign-in, overview and sign-out in both themes. Verify protected/offline/reconnect behavior as far as possible. Record failures precisely. Do not bypass authentication or use fixture success as live evidence.
5. Publish one concise execution result to this task report on ops/mvp-handoff under the existing report-only authorization. Keep source commit locally. Report the new worktree, exact merge SHA, passed/failed/skipped tests, preview URL if observed and blockers. Do not call the MVP release-ready.

## Deferred / explicitly excluded
Attendance has no verified candidate; do not merge an unidentified change. Cloud payroll is based on V2 and unavailable; do not merge it. All 13 existing QA findings remain open at this task’s start; remediate in scoped follow-up tasks on the integrated baseline, with specific policy decisions and independent verification. No redesign, deployment, dependency/tool installation beyond existing lockfile setup as needed, source push, or main changes.
