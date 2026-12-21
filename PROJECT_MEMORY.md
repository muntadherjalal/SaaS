# Project memory

## Vision

Build a long-term SaaS product for an initial company, with possible future global commercialization. The company identity, product problem, users, workflows, requirements and success measures are TBD.

## Current state

Phase 00.02 established a documentation-only workspace and initialized local Git metadata. No product discovery has started. The architecture, stack and product scope are TBD. See the [phase handoff](PHASE_00_02_HANDOFF.md).

Phase 00.03 documented the [shared-workspace design](INTEGRATION_ARCHITECTURE.md#executive-summary). The owner authorized a private pilot in Phase 00.04. Local preparation is complete and live operations are blocked by Git's ownership check. The [integration report](PHASE_00_04_INTEGRATION_REPORT.md) records the release allowlist, access test and review draft.

## Roadmap

| Stage | State | Exit evidence |
| --- | --- | --- |
| Phase 00.01 Environment audit | Historical and local-only | Audit excluded from the shared baseline |
| Phase 00.02 Foundation | Completed with a recorded Git inspection limitation | [Phase handoff](PHASE_00_02_HANDOFF.md) |
| Phase 00.03 Shared workspace and AI interoperability | Design delivered | [Architecture](INTEGRATION_ARCHITECTURE.md) and [owner setup](HUMAN_SETUP_REQUIRED.md) |
| Phase 00.04 Live shared workspace | Local preparation complete. Live integration blocked. | [Integration report](PHASE_00_04_INTEGRATION_REPORT.md) |
| Product discovery | Proposed, awaiting authorization | Human-approved problem statement and initial discovery scope |
| Requirements and architecture | Proposed sequence | Validated requirements and approved architecture decisions |
| Implementation and testing | TBD | Acceptance evidence defined by future tasks |

## Decision log

| ID | Decision and rationale | Authority |
| --- | --- | --- |
| D-001 | Keep this phase limited to foundation and defer stack and product decisions. | Phase brief |
| D-002 | Keep `AGENTS.md` canonical and use explicit context transfer across clients to avoid depending on local discovery or a provider. | Phase brief and foundation design |
| D-003 | Consolidate living memory, task registry and protocols in one file. Add purpose-specific records as work produces them. | Foundation design within phase scope |
| D-004 | Initialize empty local Git metadata on `main`, with an empty template. Leave staging and baseline commit for a later authorized session after the audit is reviewed for sharing. | Foundation design within phase scope |
| D-005 | Propose private GitHub with Git and Markdown as the portable baseline, Issues and PRs for coordination, and no Level 3 until separately verified and approved. | Phase 00.03 design, rollout pending owner approval |
| D-006 | Authorize one private `saas-platform` repository, one sanitized baseline and Codex as initial writer. Reserve final merge authority to the owner. | Phase 00.04 owner authorization |

## Risk register

| ID | Risk | Status and response |
| --- | --- | --- |
| R-01 | Git rejects the repository because the workspace and Git metadata have different owners. | Blocking live integration. Resolve through the authorized Windows owner or administrator and rerun Git status. |
| R-02 | Historical audit may contain machine or account details. | Open. Review privately before staging or sharing. |
| R-03 | Clients may miss repository instructions or differ in access, model availability or data handling. | Open. Confirm current context explicitly and verify any client before use. |
| R-04 | Local storage headroom can constrain future runtime setup. | Open. Recheck storage before future runtime setup. |
| R-05 | Connector access, revision fidelity, plan limits and write enforcement vary. | Open. Use the [pilot checks](HUMAN_SETUP_REQUIRED.md#execution-after-approval) before expanding access. |

## Open questions

The actionable question list lives in [Human Decisions Required](HUMAN_DECISIONS_REQUIRED.md). Record confirmed answers here as decisions or in linked records when the human approves them.

## Task registry

| ID | Task | Owner | State | Path claim | Acceptance and next action |
| --- | --- | --- | --- | --- | --- |
| FND-002 | Establish the AI development foundation | Codex | Done | Released at handoff | Workspace inventoried, Git initialized, documentation delivered and checked. Git status limitation recorded in the report. |
| INT-003 | Design shared workspace and interoperability | Codex | Done | Released at approval gate | Five design records delivered and linked. Live account checks deferred to approved pilot. |
| INT-004 | Pilot private repository collaboration | Codex, owner controls merge and account consent | Blocked | Released pending Git ownership fix | [Integration report](PHASE_00_04_INTEGRATION_REPORT.md). Resolve Git preflight before creating the private repository. |
| DISC-001 | Authorize and scope product discovery | Human owner, specific role holder TBD | Planned | None | Name the decision owner and authorize discovery scope. Await human direction. |
| UI-IMPLEMENT-001 | Integrate the frozen Silver/Graphite UI | Codex | Blocked | Codex owns the local UI and preview handoff | Baseline `c4960ed`. `npm test` (70), `npm run typecheck` and `npm run build` passed in `apps/web`. Chromium verified both themes and both reading directions on the live login and fixture overview at 1440, 390 and 320 px. The preview at `http://127.0.0.1:5175/` sends login to the PostgreSQL-backed V4 API, which returned HTTP 401 for an unknown synthetic account. The old fixture preview on 5177 returned 404. Next, verify an authorized synthetic sign-in and protected flows. Frozen Stitch comparison and independent review are pending. |
| MVP-API-001 | Verify V4 API integration and fix confirmed startup defects | Codex | Blocked | Released at handoff | [Task record](MVP_API_001.md). Repeat a fresh exact-port launch when 3003 and 5175 are available. |
| MVP-INTEGRATION-002 | Integrate the pinned API and web fixes and resolve six-agent findings | Codex | Done | Released to the owner for pilot decisions | Owner authorized the isolated branch and push. API 42 and web 81 tests passed without failures or skips, both builds and typechecks passed, and synthetic PostgreSQL and Chrome checks passed. Independent source re-review passed. See MVP integration evidence below. |
| MVP-INTEGRATION-001 | Assemble and publish the pinned Dawam V4 API and frozen UI | Codex Local, coordinator owns review | In review | Isolated integration checkout and this registry row. Runtime processes released. | Owner authorized isolated publication on 2026-12-21. API 37 and Web 70 tests passed. Both builds and typechecks passed. Fresh synthetic PostgreSQL and 3003/5175 Chrome sign-in, overview, sign-out and reconnect checks passed. See the existing MVP-INTEGRATION-001 report on the ops/mvp-handoff branch. Independent review and open QA dispositions are pending. |

For new tasks, add dependencies, required approvals, verification methods and precise path claims in the task record as needed. FND-002 depended on workspace suitability. DISC-001 depends on human authorization.

## Review protocol

Use a reviewer independent of the author for security or data boundary changes, shared governance changes after bootstrap, costly or hard-to-reverse decisions, and material cross-component changes. The coordinator can request review for additional risks. Supply scope, baseline, changed paths, criteria, constraints and verification evidence. The reviewer records severity, location, impact, evidence and required action, followed by Pass, Changes requested, or Blocked. The author records dispositions and rechecks the fixes. Unresolved required findings block completion pending authorized disposition. Record review unavailability explicitly.

## Handoff protocol

Record task ID, ownership and path claim transfer, scope, baseline or file manifest, outputs, acceptance evidence, approvals and review status, open findings, and next authorized action. The recipient reads the canonical instructions, checks the current state against the handoff, and confirms ownership before editing. The registry records the handoff outcome. See the [Phase 00.02 handoff](PHASE_00_02_HANDOFF.md) for an example.

## MVP integration evidence

- Scope and baseline. Owner authorized only integration/mvp-002. Base 26fd08dbfacce1f2078f98ad27aac1499cf89eaa. Both fix heads are ancestors: API ee4f915b9490a8115b8b5e491c6c0578eec29e6b and web e57c856bc3f1a791fbe593086dd0cb222812689e. Work was isolated from main and the other worktrees.
- Disposition. Same-peer login admission uses per-account concurrency and bounded peer and process capacity. Idle renewal is conditional on the inspected principal scope. Browser expiry uses server deadlines and monotonic time. Cross-tab logout fences marker and session changes. Payroll requests share a generation and isolate preview validation failures. Outbox replay preserves event IDs, recovers interrupted claims, and respects scoped Retry-After without spending retry attempts.
- Verification. Ran npm.cmd run typecheck, npm.cmd run build, and npm.cmd test in both apps. API passed 42 tests, including disposable PostgreSQL, and web passed 81. No failures or skips. Applied runtime migrations twice on separate synthetic PostgreSQL. Live Chrome verified anonymous 401, employee sign-in, the server deadline header, Silver/RTL, Graphite/LTR, offline attendance replay to PostgreSQL, and two-tab offline logout with server revocation after reconnect. Theme and direction smoke coverage did not include pixel comparison to the frozen reference.
- Independent review. The plan passed before implementation. Initial source review requested changes for memory-only peer logout, authoritative deadline transport, and interrupted outbox recovery. The reviewer passed the revised code after those findings were addressed. Pilot HTTPS, real identity and provisioning, attendance policy, and payroll policy remain separate release gates.
- Owner policy for the next task. Maximum shift defaults to 16 hours and is configurable. Offline punches beyond 24 hours go to human REVIEW and are retained. Use the company timezone, defaulting to Asia/Baghdad. Missing check-out goes to human review. Payroll is preview only. Future-clock skew and payable calculation rules remain undecided.
