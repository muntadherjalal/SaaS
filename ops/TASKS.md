# Current task registry — 2026-12-18

The coordinator allocates work and changes status. Read WORKFLOW.md and CONTRACT.md once per revision. Only execute an explicitly assigned task. No main write, merge, deployment, purchases, real employee data or secret handling.

| Task | Owner / recommended model | Delivery | State |
|---|---|---|---|
| V1-001 (#7) API | Codex Sol Light for F01; Medium only if needed | feat/v1-api-core, apps/api/ | Delivered 5afbe5fa39ff0f33a4ddb35bc32290ac5c9c06d9; F01 code and scope verified; PostgreSQL rerun passed (10/10, no skips, owner Windows PG19.0) |
| V1-002 (#8) PWA | Antigravity, Gemini 4 Hydrogen Medium if follow-up needed | feat/v1-pwa-shell, apps/web/ | Delivered e2e658c29889940266f388d36fad5641ec3291bc; F02 delivered 8b856c8dc71ec0c3d44b9e295079235604d1bac8; owner browser checks and 13/13 local frontend tests + build passed |
| V1-003 (#9) QA | Gemini web | Private [QA document](https://docs.google.com/document/d/1oMvPcGlkUKyF3cd9zWEIkS2acPeGYDvnBDnKN5QjUdU/edit) | Plan delivered, not evidence of completed integration tests |
| V1-004 (#10) verification | Coordinator, automated tests first | Issue #10 | Integrated local prototype checks passed for tested scope; owner-approved integration completed |

## V1-001 F01 (completed; do not reassign)
Enforce source/verification pairing: KIOSK → DEMO_PIN, PHONE → DEMO_QR. Reject both invalid pairings and test both; preserve role/tenant authorization and replay semantics. Rerun relevant tests and build, commit only apps/api/ and use the publication helper; no unrelated redesign. Report test evidence and SHA. Do not redesign prototype payroll month logic as part of this correction.

Delivery receipt: verified remote head 5afbe5fa39ff0f33a4ddb35bc32290ac5c9c06d9; exactly two changed files in apps/api; both invalid pairings rejected and tested. Codex reports 9 passing tests, typecheck/build pass; PostgreSQL skipped (no demo URL). Coordinator inspected diff. Owner subsequently ran npm test on native PostgreSQL 19.0: 10/10 pass, zero skips/failures, migration, concurrent capture, tenant constraints, persistence passed. Synthetic database migration succeeded.

## V1-002
Existing implementation delivered. F02 confirmed during owner browser integration; assigned to Antigravity Gemini 4 Hydrogen Medium; owner confirmed two successful HTTP 200 responses and summary two synced after QR offline replay; final OUT displayed syncing in screenshot, so confirm via server read-only receipt. Scope: apps/web only. PunchCard initializes DEMO_PIN even for PHONE and allows incompatible verification; enforce PHONE→DEMO_QR and KIOSK→DEMO_PIN, including actor changes/remount and correct demo label/default. Prevent incompatible submissions before enqueue. Outbox must classify HTTP 400 invalid payload as terminal rejection (not repeatedly retried), preserve existing rejected event and immutable payload/id with clear Arabic error; no silent deletion or mutation, preserve 409 conflict and retry transient failures. Add real unit regression tests for both sources, valid offline replay and 400 no retry. Owner screenshots: online QR IN/OUT accepted; offline two PHONE/PIN entries retained locally then HTTP 400 on reconnect, repeated failed requests. Valid QR offline replay produced two successful HTTP responses; final persisted count/uniqueness verification pending. Old invalid entries now terminal rejected, retained with original IDs. Do not clear them. No main/merge/deploy. F02 delivered; do not reassign. No GitHub Issues API needed. Preserve all other behavior and TASK_PACKET.md. No duplicate implementation. Preserve apps/web/TASK_PACKET.md (legacy snapshot); use this registry and CONTRACT.md going forward. Only review exact changes once; do not regenerate code to prove delivery.

## V1-004
Windows ops bootstrap verified by owner. Both existing apps ran locally; no new implementation or AI assignment. API uses 127.0.0.1:3001; web defaults to 3000 for API, so set VITE_API_BASE_URL=http://127.0.0.1:3001 before Vite. Use synthetic memory mode first (volatile), then separately verify PostgreSQL persistence and browser offline replay. Memory-mode integration observed; native PostgreSQL 19.0 now running on Windows; owner created limited dawam_app login and distinct synthetic demo/test databases, migration succeeded and 10/10 tests passed without skips. Owner reports two new records visible after live PostgreSQL backend restart; read-only live API returned exactly two accepted distinct IN/OUT events persistently after restart; earlier entries were not present in the scoped server response (local outbox can retain old receipts). Owner web tests 13/13 passed, three test files, typecheck/Vite build and five PWA artifacts verified. No paid resources or real data. No code change needed for the configurable port mismatch.
Review exact changed commits, scope, test results and contract compatibility; verify API plus PWA against synthetic data, including duplicate offline replay, errors, roles and tenant boundaries. Record failures separately. Do not merge or deploy without new owner approval.

## Foundation checkpoint (owner evidence)
API F01 `5afbe5fa39ff0f33a4ddb35bc32290ac5c9c06d9`: 10/10 tests, no skips; web F02 `8b856c8dc71ec0c3d44b9e295079235604d1bac8`: 13/13 tests, three files, typecheck/build pass, five PWA artifacts. Total 23 automated tests. Live PostgreSQL read after restart: two distinct ACCEPTED IN/OUT events for employee-1; no older local-only records in this scoped API response. Online and valid offline replay observed, permanent rejection observed. No merge, no main change, no deployment. Owner approved integration/v1-foundation; merged and pushed by owner via direct Git, verified at 21dc17009ee0f8a56123f8f86a2b927608ec8e36. Main and feature refs unchanged; compare API→integration only 33 web paths, web→integration only 18 API paths; owner local git diff checks passed. No new runtime tests on combined worktree; no deployment. Treat integration commit as the next phase baseline. Do not reassign existing work. New development branch(es) and permissions require owner approval.

## Phase 02 — owner-approved assignments
Baseline: integration/v1-foundation @ 21dc17009ee0f8a56123f8f86a2b927608ec8e36. No changes to main, integration, former branches, deploy or billing. New contract: AUTH_CONTRACT.md (supersedes V1 transport and actor selection for these tasks). Read only relevant files. Both implementation owners can start in parallel; neither depends on live output from the other.

| Task | Agent/model | Worktree and allowed files | State |
|---|---|---|---|
| V2-001 #13 | Codex GPT-6.2 Sol Medium | E:\\SaaS-auth-api, feat/v2-auth-api, apps/api/ | Delivered and owner local acceptance passed: `35aac42ce1650248595924522272f9aa60533d99` |
| V2-002 #11 | Antigravity Gemini 4 Hydrogen Medium | E:\\SaaS-auth-web, feat/v2-auth-web, apps/web/ | Delivered and owner local acceptance passed: `0d08a16d3b789b40914a703f66a03871be31a0f7` |
| V2-003 #12 | Coordinator | review exact SHAs and test evidence | Completed — combined-worktree automated and live runtime verification passed |

V2-001: implement entire API side of AUTH_CONTRACT.md, preserve existing business contracts. Run relevant tests/build; if no disposable fresh PostgreSQL test URL, do not obtain credentials or install; report skipped. No use of owner's demo DB. Publish using helper for V2-001 only.
V2-002: implement web side using contract and mock tests; no dependency on backend launch, no duplicate API implementation. Keep prior TASK_PACKET.md unchanged. Publish using helper for V2-002 only.
V2-003: verify both deliveries, validate security risks and run joint local tests before any merge request. No other model assignment this round, no Opus/Neon unless a specific finding merits it. Local owner creates isolated worktrees deterministically; do not read old chats, access secrets or retry failed setup. New app ports 3002/5174; dedicated synthetic DB dawam_demo_auth. Do not touch running V1 environment.

## Phase 02 local acceptance and integration authorization — 2026-12-18

Owner explicitly approved documenting Phase 02 results, creating `integration/v2-auth`, and merging only the two reviewed deliveries into it. No main or V1 modifications, production deployment, database changes, or other scope expansion. Coordinator owns this ops record and the new integration branch. Baseline: `21dc17009ee0f8a56123f8f86a2b927608ec8e36`.

- V2-001: `35aac42ce1650248595924522272f9aa60533d99`; one commit, 19 paths exclusively in apps/api. Independent plan review F01–F06 passed per delivery. Owner ran 23/23 tests (zero failures/skips) against fresh disposable PostgreSQL; API typecheck/build reported passed.
- V2-002: `0d08a16d3b789b40914a703f66a03871be31a0f7`; three commits, 11 paths exclusively in apps/web; legacy TASK_PACKET.md untouched. Coordinator review W01–W04 addressed logout CSRF ordering, generation guards, persistent pending logout marker, and guarded outbox recovery/claiming. Delivery reports 31/31 tests, typecheck/build and five PWA artifacts passed.
- Owner live synthetic browser acceptance on separate approved worktrees: login, online IN/OUT, two offline events automatically synchronized on reconnection (four total accepted, zero pending), normal logout and /me 401, offline logout lock persisted after refresh, online completion and login confirmed by owner, API restart and retained events, employee-2 isolation and admin-2 company scope. Direct cross-company payroll request returned FORBIDDEN. Runtime database dawam_demo_auth; separate loopback ports 3002/5174. Evidence is owner screenshots/reports, not a coordinator rerun. 54 automated tests reported across components.
- Residual limitations: synthetic PIN/QR, loopback HTTP only, no production assurance; browser storage failure provides explicitly memory-only logout lock; lease expiry may cause bounded replay protected by stable event ID/server idempotency. No additional implementation authorized.
- Remote preflight verified both approved heads, common baseline and disjoint changed paths; no existing integration/v2-auth commit found. Main and V1 refs match previously approved checkpoints. Integration must preserve both exact commits and verify resulting path sets; repeat test/build and joint runtime checks from integrated worktree before V2-003 final completion. No independent combined-tree test execution yet.

### V2-003 integration checkpoint (remote verified)

- API merge [PR #14](https://github.com/muntadherjalal/SaaS/pull/14): `5af9bd0971bf4621f3a922dc216d423064e411d1`.
- Web merge [PR #15](https://github.com/muntadherjalal/SaaS/pull/15): `f10100db2147843d7d5c9f1a5936267292056860`, verified remote HEAD of integration/v2-auth.
- Both approved heads are ancestors (behind_by=0). Comparison from V1 baseline: exactly 30 changed paths, comprising the 19 approved API and 11 approved Web paths. Comparison from API head: only the 11 Web changes; from Web head: only the 19 API changes. No conflict resolution or extra code changes.
- Post-merge remote checks: main `d67622b60f81ddd1981ed261c7bcfd2a396885f1`, integration/v1-foundation `21dc17009ee0f8a56123f8f86a2b927608ec8e36`, feat/v1-api-core `5afbe5fa39ff0f33a4ddb35bc32290ac5c9c06d9`, feat/v1-pwa-shell `8b856c8dc71ec0c3d44b9e295079235604d1bac8`, and both V2 feature refs unchanged.
- Next owner action: fetch the integration ref and create a separate Windows worktree, verify exact SHA and clean status; run both component suites/builds in the combined worktree using fresh disposable PostgreSQL test DB, then verify joint runtime only on approved V2 ports and existing isolated runtime DB. Preserve existing worktrees and V1. V2-003 remains In review; no combined-worktree tests or deployment performed by coordinator.

### V2-003 final integration verification — 2026-12-19 (Asia/Baghdad)

- Final verification: **PASS / Completed**. Tested integration commit `f10100db2147843d7d5c9f1a5936267292056860` in the owner's isolated detached Windows worktree `E:\SaaS-v2-integration`. No product code change or new merge.
- Sanitized automated receipt: [V2-003.json](https://github.com/muntadherjalal/SaaS/blob/ops/evidence-v2/ops/evidence/V2-003.json). API 23/23, Web 31/31, zero failed/skipped; both typechecks and builds passed. Fresh disposable PostgreSQL test database used for the API suite; combined worktree preflight/postflight passed. The automated receipt intentionally retains its original runtime-pending state as historical evidence.
- Sanitized live runtime receipt: [V2-003-runtime.json](https://github.com/muntadherjalal/SaaS/blob/ops/evidence-v2/ops/evidence/V2-003-runtime.json). Status `runtime_passed`; 19 recorded runtime checks passed using Playwright 1.66.1 and installed Microsoft Edge, on dedicated loopback ports 3002/5174 and the existing synthetic database `dawam_demo_auth`.
- Live results: employee authentication, online attendance, offline queue and automatic reconnect, four new distinct ACCEPTED synthetic attendance events, explicit same-ID replay with no duplicate, persistence after API restart, normal logout and /me 401, employee-2 and admin-2 tenant/employee isolation, cross-employee/cross-company payroll denial, durable offline logout lock across refresh and successful completion after reconnect, all passed.
- Runtime tool revision `3e34bdc55c18576403df3bef189f872f07e04904` on `ops/automation-tools`. The owner resolved an initial port conflict and insufficient application-role schema privileges with targeted grants restricted to the synthetic V2 database. No schema migration/reset, real data, credentials, raw logs or deployment. Verification was executed locally by the owner using the versioned runner; coordinator inspected the published sanitized receipts.
- Final remote comparisons confirmed main, integration/v1-foundation, both V1 feature refs, both V2 feature refs and integration/v2-auth are identical to their previously approved SHAs. The two independently approved implementation deliveries and V1 remain untouched. Synthetic verification does not establish production readiness; the existing PIN/QR, local HTTP and offline limitations remain.

## Phase V3 — product discovery and design (2026-12-19, Asia/Baghdad)

Owner authorized preparation, review and publication of five planning documents on `ops/coordination` only. No change to main, V1, V2, product code, databases, infrastructure, deployment or billing. Accepted V2 baseline: `f10100db2147843d7d5c9f1a5936267292056860`. No repeat of V2-003.

| Task | Owner / delivery | State |
|---|---|---|
| V3-000 | Coordinator; docs-only path claim: five new documents listed below and append-only TASKS.md | Done at publication subject to remote verification; self-review of scope and consistency; no independent reviewer claim |
| V3-001 | Coordinator; product blueprint and consolidated design review | Planned; no code or branch write assignment |

V3-000 acceptance: record owner decisions (integrated HR/supporting finance, SMEs, Smart Adaptive Platform, three experiences, Basic/Advanced/future visual rule builder, all eleven eventual core capabilities, multilingual Arabic/English first, company branding, provisional name, Adaptive Glass/light-dark-system); mark proposed design tokens and future stage sequencing as proposals; preserve V2 evidence and all protected refs. Path claim releases upon publication. No changes to machine-readable publish allowlist.

- [Product vision](PRODUCT_VISION.md)
- [Product architecture](PRODUCT_ARCHITECTURE.md)
- [Design system](DESIGN_SYSTEM.md)
- [Product roadmap](PRODUCT_ROADMAP.md)
- [V3 plan and accelerated workflow](V3_PLAN.md)

Next: prepare V3-001 consolidated product blueprint for owner design review; approval of any subsequent implementation is separate. No external agents have been dispatched for V3.

### V3-001 blueprint draft — owner review pending

Owner explicitly authorized publication of this draft and TASKS.md update in ops/coordination only. Coordinator path claim: ops/PRODUCT_BLUEPRINT.md (new) and append-only ops/TASKS.md. Dependency: V3-000 and accepted V2 baseline f10100db2147843d7d5c9f1a5936267292056860. State: **In review** upon verified publication. [Product blueprint](PRODUCT_BLUEPRINT.md) covers 45 screen groups (18 representative prototype groups and 27 mapped for later design), all 11 eventual core capabilities, three experiences, role/scope templates, 11 journeys, adaptive onboarding and exception states. Coordinator self-review only; no independent review or runtime testing claimed. No product code, auth contract changes, publish-helper authorization, external dispatch, real data or deployment. Path claim released after publication. Owner next action: review and approve or revise the blueprint and V3-002 design-only prototype scope/fidelity. No executable prototype or product implementation authorized by this entry.


### V3-FINAL — consolidated documentation and review checkpoint
Owner approved V3-001 blueprint and authorized V3-002 isolated synthetic executable prototype, then provisionally accepted corrected design ("حاليا خلي نمشي هيج"). Owner authorized consolidation of V3-003/004 on ops/coordination in one batch, analysis afterward and closure only after review. Accepted product SHA remains f10100db2147843d7d5c9f1a5936267292056860.

| Task | State | Delivery / evidence |
|---|---|---|
| V3-001 | Done (design scope approved) | 45 groups, 18 representative, 27 mapped; PRODUCT_BLUEPRINT.md |
| V3-002 | Prototype delivered; provisional direction accepted | corrected standalone Library HTML rev 1, 12 VM checks passed; Playwright launch unavailable, no end-to-end/browser/accessibility assurance |
| V3-003 | Documentation delivered / In review | DESIGN_SYSTEM.md v0.2, real-browser and final identity checks open |
| V3-004 | Documentation delivered / In review | proposed V4_IMPLEMENTATION_PLAN.md; no active assignments |
| V3-FINAL | In review | V3_FINAL_REVIEW.md; consolidated analysis and owner closure decision pending |

Coordinator path claim for this batch: append-only ops/DESIGN_SYSTEM.md, append-only ops/V3_PLAN.md, append-only ops/TASKS.md, new ops/V4_IMPLEMENTATION_PLAN.md and ops/V3_FINAL_REVIEW.md. Release after verified publication. Acceptance for documentation: reconcile approvals, artifact hash and limitations, component/token spec, all eleven capabilities, candidate first V4 slice, disjoint routing, tests and gates. No product code, auth/DB changes, new branches, allowlist edits, external agent dispatch, real data or deployments. Self-review only. Next: single consolidated analysis/review, record findings/owner disposition, close V3 only after approval; then separately authorize V4 scope and exact task/path claims.


### V3 consolidated analysis — 2026-12-20 (Asia/Baghdad)
Owner requested the consolidated analysis. Coordinator reviewed the pinned V3 documents, current private Library prototype source revision 1, selected approved V2 source/schema and both sanitized acceptance receipts; no new runtime/independent reviewer execution. [V3_ANALYSIS.md](V3_ANALYSIS.md) records 12 findings with severity, evidence, recommended dispositions and V4 gates. Four major implementation concerns: historical branch binding, versioned compensation/time semantics, explicit tenant/identity scope, and real rendered UI validation; future finance/rule policies and synthetic-only boundaries remain. Recommendation is conditional V3 closure as conceptual design baseline with the stated deferrals; no final identity/accessibility/security/production assurance. Owner disposition pending; V3-FINAL **In review**, V4-000 **Proposed / not authorized**. Coordinator docs-only scope: new ops/V3_ANALYSIS.md and append-only ops/TASKS.md on ops/coordination. No product code, other ref, allowlist, agent dispatch or database changes.


### V3 closure and V4-000 initiation — 2026-12-20 (Asia/Baghdad)
Owner explicitly approved the V3 consolidated analysis and official closure as a conceptual design baseline with the stated limitations, and authorized V4-000 technical planning only, with no product code before specification approval. **V3-FINAL Closed / Accepted (design/planning only)**. This supersedes prior V3 in-review records; V3-001/002/003/004 are accepted as their documented design/planning deliverables, not as finished implementation. Findings R01–R12 and deferred gates in V3_ANALYSIS.md remain binding; final identity, full rendering/accessibility/performance verification and independent security/technical review not claimed. The 12 DOM-stub prototype checks and historical V2 receipts are not new tests. Current product baseline remains f10100db2147843d7d5c9f1a5936267292056860.

| Task | State | Scope / evidence |
|---|---|---|
| V4-000 | Started / draft r0.1 in review | [V4_CORE_HR_CONTRACT.md](V4_CORE_HR_CONTRACT.md); coordinator docs only, owner and focused independent review pending |
| V4-001 / V4-002 | Not authorized | Proposed API/Web disjoint candidate scopes only |
| V4-003 / V4-004 | Not authorized | Future review/integration and owner acceptance |

V4-000 draft reconciles actual V2 migrations/app/repository/config/fixtures/web API types and client with V3 findings. Proposed API/schema/role/DTO rules, migration invariants, initial pay/identity boundaries, isolated cookie/storage/ports/DB, UI and pass/fail gates; no active code task, branch, database or helper permission change. Coordinator docs-only path claim: new ops/V4_CORE_HR_CONTRACT.md and append-only ops/TASKS.md on ops/coordination, released post-publication. No new runtime tests or external agent invocation. Next: owner review of draft and authorization for focused independent review; resolve findings and obtain explicit approval for exact contract, environment and task/path claims before any product coding.


### V4-000 focused independent review — 2026-12-20 (Asia/Baghdad)
Owner authorized the next review step. Separate ChatGPT agent performed read-only review of contract r0.1 and exact V2 baseline source; coordinator incorporated eight findings (4 High, 4 Medium) and additional cache/runtime/path-scope clarifications in [reviewed r1 proposal](V4_CORE_HR_CONTRACT.md). [V4-000 review receipt](V4_000_REVIEW.md). No architectural blocker found within the constrained synthetic first slice. Findings addressed in specification only; implementation/testing remain pending. **V4-000 in review — r1 awaiting owner approval.** V3 remains closed as conceptual design. V4-001 through V4-004 not authorized; no executable test, external CLI dispatch, environment setup or new branch. Candidate exact file list, roles, contract guard rules, and proposed ports/DB names in r1. Next approval: scope/contract and read-only local preflight, then explicit activation of exact task/path/branch and environment claims before code. Docs-only path claim on ops/coordination: V4_CORE_HR_CONTRACT.md revision, new V4_000_REVIEW.md, append-only TASKS.md. No machine-readable allowlist or product branch changes.


### Strategy, discovery and V4-000 r2 planning — 2026-12-20 (Asia/Baghdad)
Owner approved new strategy documentation, parallel market research and r2 preparation only. [Strategy](PRODUCT_STRATEGY_2026-12-20.md) records owner decisions and actual workflow reports. [Discovery and AI workflow](PRODUCT_DISCOVERY_AND_AI_WORKFLOW.md) starts public-source desk research and proposes practical/field research and actual Google AI Pro capability audit; no account access or agent execution claimed. [V4 external dispositions](V4_EXTERNAL_REVIEW.md) records both user-provided reviews alongside prior internal review. [Contract r2](V4_CORE_HR_CONTRACT.md) and [updated plan](V4_IMPLEMENTATION_PLAN.md) pending owner approval; V4-000 **in review**, V4-001–004 **not authorized**. Explicit employee-create internal gate; retain synthetic-only baseline, no real payroll/account provisioning. Product strategy does not broaden r2. Coordinator docs-only path claim: these five documents and append-only TASKS.md, ops/coordination only; no machine allowlist, new branches, installs, external dispatch, billing or product code. V3 remains closed; V1/V2/main untouched. Next: local read-only capabilities audit and owner contract review; separate explicit authorization before task activation.


### V4-000 r2 owner approval and V4-001/002 activation — 2026-12-20 (Asia/Baghdad)
Owner explicitly approved r2, local read-only checks, then the two feature branches, isolated V4 synthetic environment, scoped implementation/test/push and coordination updates. See [activation record and task packets](V4_ACTIVATION.md). **V4-000 Done (contract/planning approval only)**. r2 original contract content remains immutable at f85d216dab9957e01c6bc94bd2b47b437e3c4119; actual implementation verification not yet performed. V1/V2/V3/main frozen. Employee-create gate not released; Dispatcher frozen. Owner-provided preflight confirms Git baseline, free candidate ports at check time, PostgreSQL service/connection and absent V4 DB, Node/npm and CLI versions; model/quota and browser validation remain pending. No autonomous dispatcher or external CLI execution by coordinator.

| Task | Owner | State | Branch / Issue |
|---|---|---|---|
| V4-001 | Codex CLI | Authorized / local preflight pending | `feat/v4-core-hr-api` [#17](https://github.com/muntadherjalal/SaaS/issues/17) |
| V4-002 | Antigravity CLI | Authorized / local preflight pending | `feat/v4-core-hr-web` [#16](https://github.com/muntadherjalal/SaaS/issues/16) |
| V4-003 / V4-004 | Coordinator / owner | Not authorized | later independent review, explicit merge/acceptance gate |

Base f10100db2147843d7d5c9f1a5936267292056860; exact file claims active only for these two task branches, see [tasks.json](tasks.json). Work sequence 001a → 001b and 002a → 002b; disjoint parallel tracks. No new employee creation route or UI pending separate owner gate. Coordinator owns docs only. Next: verify new remote refs, owner sets up isolated worktrees and local dedicated DB as needed; agents confirm actual model/quota, local preflight, implement, test and publish only assigned branches. No product tests claimed in this entry.
