# Dawam operating protocol v1
Approved by the owner on 2026-12-18. One coordinator, one task owner, one authoritative specification. Only the coordinator writes ops/coordination. Existing instructions and owner approvals remain binding. No force-push, main modifications, merges, deployments, real data, extra billing or token extraction. This is an operational convention and helper, not server-enforced access control.

## Model routing and budget
- Git status, SHA verification, fetch, publish, tests, builds: deterministic commands; do not delegate these as standalone AI tasks.
- ChatGPT Instant: routine conversation and explanations. ChatGPT / Codex share usage allowance, so reserve reasoning for decisions and code; Sol Light for narrow fixes, Medium for bounded implementation, higher only for high-impact verified uncertainty.
- Antigravity: choose Gemini 4 Hydrogen Low (if offered) for simple edits, Medium for bounded implementation; Carbon/Neon Medium only when task complexity demands it. Sonnet for substantial focused independent review if justified; Opus for high-risk architecture/security decisions where cheaper methods failed. Do not use Orchestrator or Swarm by default. These are provisional routing choices, not measured cost rankings. Check actual model menu and quota before assignment. When a pool is depleted, stop and use an appropriate available pool, never buy overages automatically.
- Gemini web: scoped research/QA plan, no duplicate implementation. Save only the requested deliverable in a private Google Doc with unique task title. Coordinator reads once per changed revision, not entire exported conversation.
- Never assign the same implementation to multiple models unless explicitly justified. Reserve expensive models instead of spending quotas on orchestration. Record task id/model/reasoning, tests, SHA and blockers. No continuous AI polling.

## One-time Windows setup (owner)
Use existing Git authentication and Node; no gh CLI or API token required. Execute in PowerShell, stop on any error. Preserve existing directories/worktrees; do not reinstall or overwrite. If E:\SaaS-ops already exists, inspect it instead of creating it again.

```powershell
node --version
git -C 'E:\SaaS' fetch --no-tags origin refs/heads/ops/coordination:refs/remotes/origin/ops/coordination
if ($LASTEXITCODE -ne 0) { throw 'Fetch failed' }
if (!(Test-Path 'E:\SaaS-ops')) { git -C 'E:\SaaS' worktree add --detach 'E:\SaaS-ops' origin/ops/coordination; if ($LASTEXITCODE -ne 0) { throw 'Worktree failed' } }
node 'E:\SaaS-ops\ops\test-dawam-git.mjs'
node 'E:\SaaS-ops\ops\dawam-git.mjs' status 'E:\SaaS'
```

Git authentication and GitHub Issues API are separate. Git-only delivery works without Issues or plugin API; optional gh only if genuinely needed. API access in every platform is not assumed. Local setup is not yet verified on the owner's PC. Cloud workers have separate potentially ephemeral environments; use the same verified-remote and task checks once per environment. If a cloud proxy origin differs from the approved URLs, stop and have the coordinator verify it safely instead of broadening the allowlist or printing credentials.

## Task handoff
1. Coordinator sets task ID, model/effort, branch, permitted files, contract, acceptance checks and status in TASKS.md/tasks.json; links issue. Agents read these from ops/coordination; no full chat export. Fetch once before assignment, not repeatedly; refresh only when revision changes. Read files without switching main: `git show origin/ops/coordination:ops/TASKS.md` and `git show origin/ops/coordination:ops/CONTRACT.md`.
2. Reuse existing isolated task worktree (`git worktree list`); preserve any uncommitted changes. Never reset or overwrite existing work. Use the approved branch only. On Windows run `node E:\SaaS-ops\ops\dawam-git.mjs preflight V1-001 <task-worktree>` (substitute actual task and quoted path). Check before coding, not after hours of reasoning. If remote differs, coordinator resolves before proceeding. Clean status is reported; do not lose dirty work. A baseline SHA is not a completed delivery.
3. Implement only the task and run acceptance tests; review diff, stage named task files only, then commit. No credentials, generated dependencies or local logs. No paid services or production data.
4. Run `node E:\SaaS-ops\ops\dawam-git.mjs publish V1-001 <task-worktree>`. Uses explicit normal push of assigned branch only, verifies remote SHA independently, and skips push entirely if equal. Never blindly retry; report precise error and stop after at most one bounded recovery approved for the blocker. A nonzero result is not proof of failed upload; verify remote first. A SHA matching HEAD is delivery evidence, not acceptance or passing tests.
5. Return compact receipt: `TASK | MODEL | SHA OR PRIVATE DOC URL | TESTS pass/fail/not-run | BLOCKER`. Coordinator compares remote head to last reviewed SHA and reads only new work; records result in #10. No repeat review of identical SHA unless specific new evidence. No merge until owner approves.
6. When coordinator announces a new ops revision, fetch exact ref and update the detached ops worktree only if clean and trusted. Do not merge the ops branch into feature branches. Agent must not modify ops files. Issue changes to contract must be synchronized by coordinator into CONTRACT.md before further coding.

## Verified functionality and limits
12 local automated Git cases exercised against disposable bare repositories: status, scoped preflight, successful verified push, repeated publish no-op, dirty worktree, forbidden paths, divergent remote, wrong repository and main unchanged. No model/API calls in scripts; Node built-ins only. The test fixture is not a live GitHub write. Helper checks commit history, paths, remote identity, and SHA; it cannot guarantee absence of secrets, code correctness, access rights, or protection if someone bypasses it. Review content and enforce actual GitHub rules if available under the existing plan. No new plan assumed.

References: https://git-scm.com/docs/git-ls-remote ; https://git-scm.com/docs/git-push ; https://git-scm.com/docs/git-worktree ; https://cli.github.com/manual/gh_issue_view ; https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches .
