# Dawam V3 — design and product planning
Owner authorized preparation, review and publication of planning records on ops/coordination only. No product code, new product branches, deployment, paid resources, credentials or real data. V1/V2/main are protected by the existing approval boundary.

## Current checkpoint
V3-000: capture approved decisions in V3 planning documents. Product baseline integration/v2-auth @ f10100db2147843d7d5c9f1a5936267292056860. Existing V2-003 evidence remains valid for its exact tested synthetic baseline; no redundant rerun. Initial visual exploration completed in conversation; no final design or production assurance.

## Proposed work batches (one owner approval per material gate)
| Batch | Deliverable | Acceptance evidence |
| --- | --- | --- |
| V3-001 Product blueprint | Screen inventory, navigation, role/journey map, module dependencies, adaptive company onboarding and exception states | Trace all eleven capabilities, distinguish future from current, review Workspace/Employee/Kiosk paths; no open critical scope ambiguity |
| V3-002 Design prototypes | One cohesive original Adaptive Glass concept across representative pages and flows, using synthetic data | Compare light/dark, RTL/LTR, desktop/mobile/kiosk; privacy and offline states; owner selects or requests changes |
| V3-003 Design system | Versioned tokens, typography, components and behavior specifications | Verify contrast in rendered states, keyboard/target/text expansion, reduced motion and fallback behavior; document unresolved limitations |
| V3-004 Readiness review | Final scope, acceptance scenarios, contracts impacted, isolated branch/path claims and implementation plan | Independent focused review where required; owner accepts unresolved tradeoffs or blocks; no code until separately authorized |

Representative prototype: company onboarding, Workspace overview/people/employee detail/attendance review/payroll preview/settings; Employee home/own attendance/request/pay view; Kiosk PIN/QR conceptual capture/result/offline states. Map other eventual modules, do not try to produce all their final screens in one batch. Prototype fidelity and whether executable throwaway artifacts are acceptable require owner approval before code.

## Speed and cost
- Use GitHub as single authoritative source. Task packet contains task ID, exact relevant refs/paths, acceptance criteria and allowed scope; return compact receipts, not chats.
- Batch decisions into a single review packet. Coordinator proposes sensible reversible defaults and raises only material tradeoffs. One owner approval per gate (no skipping). Avoid repeated design exploration absent new findings.
- Reuse previous accepted work. Deterministic Git checks, scripts, automated tests and Playwright (when authorized executable prototype exists); focus model reasoning on decisions/implementation/review. No repetitive model polling or full repo uploads.
- Potential routing after explicit assignment: ChatGPT coordinates/specifies; Gemini researches or reviews UX independently with approved sanitized context; Codex handles scoped implementation/testing; Antigravity handles disjoint UI work; premium reviewer only for material uncertainty. Verify access, quota, authorization and actual model availability before dispatch. No external sharing or duplicate implementation. Existing workflow and read-only agent access remain unchanged.
- Parallelize independent tasks only after approved scope and disjoint writable paths. Use one shared contract; integration and review remain sequenced. Prefer same accepted tooling; do not reinstall or change infrastructure without approval.
- The local CLI tools are on the owner's Windows device; no assumption of direct launch from the current chat. Use existing Git-based handoffs and automation, not manual transcripts.

## Next authorized action
Owner-approved planning records may be published on ops/coordination. V3-001 design specification is proposed next, with a single consolidated design review packet. No implementation authorization inferred. Record completed/blocked work in TASKS.md. Do not add V3 publish-helper permissions until a new separate branch/task is explicitly authorized. See [WORKFLOW.md](WORKFLOW.md).


## V3-FINAL consolidation (supersedes next-action sequencing above)
Owner approved blueprint V3-001, authorized V3-002 isolated executable prototype and provisionally accepted corrected visual direction. Owner then authorized consolidating V3-003/V3-004 documentation in one operation on ops/coordination. The deliverables are in [V3-FINAL review packet](V3_FINAL_REVIEW.md), [Design system v0.2](DESIGN_SYSTEM.md) and [V4 implementation readiness](V4_IMPLEMENTATION_PLAN.md). No external dispatch or product code/branch changes. **Current action after publication: consolidated analysis/review and owner closure decision.** Do not label V3 closed or V4 implemented merely because documents exist. Existing workflow, explicit implementation/merge approvals, protected refs and safety boundaries remain binding.
