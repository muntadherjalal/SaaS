# MVP-CONSOLIDATION-001 — Dawam MVP consolidation

- **Owner:** Codex, local consolidation. **Date:** 2026-12-21 (Baghdad).
- **Status:** Blocked on the exact attendance revision and transfer/review of the V2 payroll patch. The available UI and API revisions are pinned below. The MVP release verdict remains blocked.
- **Task registry and write claim:** The owner's request and the [report-only handoff](../MVP_HANDOFF.md) authorize read-only implementation inspection and publication of this one new file, `integration/mvp-handoff/MVP-CONSOLIDATION-001.md`, on `ops/mvp-handoff`. Reporting parent at preflight: `2adec2157ae563e42411a6728a1427aea593ac7f`. The report records candidate baselines and tips, QA dispositions, missing evidence and release gates. Source changes, source integration and changes to `main` are outside this task.
- **Inputs:** Read all reports present at the fetched branch tip: [MVP-PAYROLL-001](MVP-PAYROLL-001.md), [MVP-QA-001](MVP-QA-001.md) and [MVP-READINESS-001](MVP-READINESS-001.md). UI, API and attendance had no separate published handoff files at that tip. For UI and API, the committed local task records supply additional evidence.

## Exact revisions

| Component | Baseline and final revision | Evidence and disposition |
| --- | --- | --- |
| V4 Web substrate | V2 fork point `f10100db2147843d7d5c9f1a5936267292056860`. QA baseline and V4 Web tip `c4005735a8c677e673de97f9fa79353c9ba130aa` (`feat/v4-core-hr-web`) | Published and present locally. Already an ancestor of the frozen UI candidate. |
| UI-IMPLEMENT-001 | Baseline `c4960edbf24126ff036a397c65a8e29ca986ffa0`. Final `8aab4906bb2dbbbbd9759a196091d3e210db2882` (`SaaS-v4-design-002`, `codex/v4-design-002`) | Both commits are local; GitHub could not resolve the final SHA. The chain from V4 Web is `6d1889662db56c95a30830af290c9d84fbf56ff3` (claim), `1311ce3d31c696787a7e4b4af9ef63c59dabfb58` (refresh), `59d283e1520702171b5d0908a0f380d72b7c6389` (published handoff), `c4960edbf24126ff036a397c65a8e29ca986ffa0` (local Liquid Glass styling), then the frozen UI final. Use the final tip and preserve its ancestry in a later authorized integration. |
| MVP-API-001 | Baseline `b35c625e60fe745ea1a4192a63ed738c782fe577` (`feat/v4-core-hr-api`, QA baseline, published). Final `243275fc048e57659158a34e66415b72bb9775c8` (local `mvp-api-001` checkout, `codex/mvp-api-001`) | GitHub could not resolve the final SHA. Its only source change is the occupied-port startup diagnostic in `apps/api/src/main.ts`; the other two paths are `MVP_API_001.md` and `PROJECT_MEMORY.md`. Treat the diagnostic as available and exact-port integration as pending. |
| MVP-ATTENDANCE-001 | Source worktree, branch, baseline and final SHA unknown | No task report, corresponding commit, branch, uncommitted changes or registered checkout was located. The historical V1 API and PWA commits in the inventory provide DEMO pairing enforcement and are already ancestors of V2. They supply no evidence of task completion. Obtain the original task evidence and exact revision before selecting a patch. |
| MVP-PAYROLL-001 | Published V2 baseline `f10100db2147843d7d5c9f1a5936267292056860`. Reported Cloud branch `fix/mvp-payroll-001`, final prefix `7db3f13` | Full SHA unknown. Local Git could not resolve the prefix and the private repository API returned no commit. The Cloud worktree was reported clean at handoff. The patch stays out of the candidate set until the full revision or a verified patch can be obtained and reviewed against V4. |

The frozen UI commit changes `PROJECT_MEMORY.md` and 12 Web files covering entry-page metadata, the PWA manifest, login, app shell, theme tokens, copy, styles and UI tests. Its only `App.tsx` hunk changes the accent state type. Neither the UI delta nor the API diagnostic changes the attendance, payroll, logout, expiry or authorization paths cited by QA.

The pinned API and Web tips have merge base `f10100db2147843d7d5c9f1a5936267292056860`. Their changes from that base intersect only at `PROJECT_MEMORY.md` (18 API-side paths, 34 Web-side paths). This identifies a records reconciliation point. Combined runtime behavior still needs verification.

## MVP-QA-001 disposition

“Open” means the finding remains on the pinned V4 source based on the relevant files and candidate diffs. QA's earlier reproductions remain scoped to its audited revisions. This consolidation ran no new reproductions.

| Finding | Status on V4 and remaining work |
| --- | --- |
| #1 Critical · Missed check-out can inflate hourly payroll across days/months | **Open.** V4 attendance/payroll pairing is unchanged. The V2 payroll report describes fixture parity and preservation of server behavior. Require reviewed shift pairing and synthetic overnight, missed-punch and month-boundary coverage. |
| #2 Critical · Client timestamp and DEMO presence verification | **Open.** No evidence of approved time-window, offline or presence verification changes. Require the owner-approved attendance policy and synthetic kiosk/phone validation. |
| #3 High · Cross-tab offline logout | **Open.** The UI patch leaves the pending-logout marker and active-session re-verification behavior unchanged. Verify protected rendering and queue access in real browser tabs after remediation. |
| #4 High · Protected data during connectivity loss and expiry | **Open.** Attendance/payroll rendering and session-expiry behavior are unchanged. Verify masking, idle/absolute expiry and reconnect recovery in the live browser. |
| #5 High · Stale payroll selection and branch scope | **Open on V4.** Cloud reports a V2 fix for stale employee/month display only. V4 selection handling and `PayrollPanel` are unchanged. The V4 bootstrap branch filter is unchanged. Verify both selection/request ordering and role-appropriate multi-branch access. |
| #6 High · Monthly amount with zero attendance, UTC boundaries and unrelated warnings | **Open.** V4 server math is unchanged. Cloud describes fixture parity with the V2 calculation. Resolve owner policy for monthly pay, the payroll timezone and month-scoped warnings before sign-off. |
| #7 High · Global login throttling | **Open.** The diagnostic leaves limiter behavior and proxy configuration unchanged. Require scoped limiter behavior and tenant-isolation evidence in the intended runtime. |
| #8 High · Tenant identity and employee linkage | **Open.** V4 auth schema and account mapping are unchanged. Validate tenant-scoped accounts, supported employee IDs and role/employee linkage on PostgreSQL. |
| #9 High · Transport/cookie and expired logout | **Open.** Synthetic-only transport and cookie behavior remain as audited. Before pilot, verify HTTPS cookie attributes, expiry and logout clearing. |
| #10 Medium · HR mutation authorization race | **Open.** Transaction-level authorization is unchanged; requires review and concurrent mutation coverage. |
| #11 Medium · Cross-employee attendance idempotency collision | **Open.** The V4 key scope is unchanged; requires an explicit scope decision and isolation/replay checks. |
| #12 Medium · Legacy RBAC validation ordering and idle-clock touch | **Open.** The V4 session/route wiring is unchanged; verify failure ordering and idle-clock effects after correction. |
| #13 Medium · Attendance query limits, punch limits, outbox behavior | **Open.** The UI/API patches leave these paths unchanged. Bound reads/submission and verify empty-employee, terminal rejection and logout retention behavior. |

## Verification and worktree inventory

- **Consolidation:** Read-only `git ls-tree`, `git show`, `git log --all --reflog`, `git worktree list --porcelain`, per-worktree `git status --porcelain=v1`, `git merge-base`, `git diff --name-only` and targeted source diffs, `git cat-file`, and remote ref/commit lookups. `git diff --check` passed for both individual task patches. The wider V4 Web-to-frozen-UI range flagged a pre-existing trailing blank line in `integration/V4_DESIGN_REFRESH.md`. New executable tests/builds, PostgreSQL and browser runs during consolidation: 0 passed, 0 failed, 0 skipped.
- **UI task record:** From `apps/web`, `npm test` reported 70 passed, 0 failed, 0 skipped. `npm run typecheck` and `npm run build` passed. Chromium covered themes and RTL/LTR at desktop/mobile widths using live login and fixture overview. The live proxy reached the PostgreSQL API and rejected an unknown synthetic login with HTTP 401. Successful live sign-in, protected flows/reconnect, frozen Stitch comparison and independent visual review remain unverified for the frozen tip.
- **API task record:** From `apps/api`, `npm.cmd run typecheck` and `npm.cmd run build` passed. `npm.cmd test` with disposable synthetic PostgreSQL reported 37 passed, 0 failed, 0 skipped. Built migration/seed checks and an authenticated HTTP smoke through a real Vite proxy on alternate loopback ports passed. Existing listeners returned health responses on 3003/5175, but a fresh, attributable run of the paired candidates on those ports was blocked. No live browser coverage was recorded for this task.
- **Independent QA:** On its V4 baselines, API `npm test` with database URLs empty reported 32 passed, 0 failed, 1 skipped. Web `npm test` in jsdom reported 70 passed, 0 failed, 0 skipped. Seven isolated synthetic checks reproduced the cited API defects. QA ran neither a real PostgreSQL nor a live multi-tab browser check. The readiness audit used static inspection only.
- **Cloud payroll:** The report records 23 API tests on disposable PostgreSQL 16 and 33 Web tests under jsdom, with 0 failures and 0 skips in both final runs. API typecheck and both builds passed. The two targeted Web regressions passed after the fix. These are reported V2 results. Live browser coverage is unknown.

All 15 registered local worktrees were inspected. Every checkout was clean by Git status, with zero tracked or non-ignored untracked changes. Worktree labels omit personal directory prefixes.

| Worktree | Branch or state | HEAD |
| --- | --- | --- |
| SaaS | main | `d67622b60f81ddd1981ed261c7bcfd2a396885f1` |
| mvp-api-001/SaaS | codex/mvp-api-001 | `243275fc048e57659158a34e66415b72bb9775c8` |
| v4-design-001/SaaS | detached | `1311ce3d31c696787a7e4b4af9ef63c59dabfb58` |
| v4-design-002/SaaS | detached | `59d283e1520702171b5d0908a0f380d72b7c6389` |
| SaaS-api | feat/v1-api-core | `5afbe5fa39ff0f33a4ddb35bc32290ac5c9c06d9` |
| SaaS-auth-api | feat/v2-auth-api | `35aac42ce1650248595924522272f9aa60533d99` |
| SaaS-auth-web | feat/v2-auth-web | `0d08a16d3b789b40914a703f66a03871be31a0f7` |
| SaaS-automation-tools | detached | `3e34bdc55c18576403df3bef189f872f07e04904` |
| SaaS-ops | detached | `1db0240fef6e112f2d950a89c995d674460f7e36` |
| SaaS-unified | integration/v1-foundation | `21dc17009ee0f8a56123f8f86a2b927608ec8e36` |
| SaaS-v2-integration | detached | `f10100db2147843d7d5c9f1a5936267292056860` |
| SaaS-v4-api | feat/v4-core-hr-api | `b35c625e60fe745ea1a4192a63ed738c782fe577` |
| SaaS-v4-design-002 | codex/v4-design-002 | `8aab4906bb2dbbbbd9759a196091d3e210db2882` |
| SaaS-v4-web | feat/v4-core-hr-web | `c4005735a8c677e673de97f9fa79353c9ba130aa` |
| SaaS-web | feat/v1-pwa-shell | `8b856c8dc71ec0c3d44b9e295079235604d1bac8` |

## Remaining gates and handoff

1. Recover the attendance handoff with full baseline/final SHAs, patch scope and test evidence. Obtain the full Cloud payroll revision or an approved transfer of its exact patch. Review its reported shared API/fixture refactor and Web regression changes separately on V4. V4 already changes `App.test.tsx` and `fixtureClient.ts` relative to V2. Even a patch that applies cleanly would still need V4 behavior review. Consider carrying over the specific stale-selection fix and regression test after review; leave server calculation changes pending the approved payroll policy.
2. Close Critical/High QA findings or obtain explicit authorized dispositions before release. Confirm also the readiness audit's pilot scope: operational runtime, tenant provisioning and lifecycle, role/audit coverage, attendance exception review, company timezone/settings and payroll beyond synthetic preview. Those feature and policy decisions remain with the owner. Medium findings require owners and recorded dispositions.
3. After separate owner authorization, assemble the pinned V4 API and frozen Web tips in an isolated checkout. Reconcile the task registry entries and review any transferred fixes before applying them. Run a fresh paired startup on the approved loopback ports, synthetic PostgreSQL migrations and tenant/role tests, and live browser coverage for login/logout, offline storage/replay, cross-tab state, reconnect/expiry, attendance and payroll. Obtain independent review of the resolved findings and the frozen visual references. Existing suite counts from different revisions supply supporting evidence for their own scopes.
4. The report path claim transfers back to the coordinator at publication. The owner retains source integration authority. The prior independent QA verdict remains Changes requested; independent verification of a consolidated candidate is pending. No source merge or deployment occurred.
