# UI-FOUNDATION-001 — Dawam design engineering foundation

## Registry
- State: Visual direction frozen by owner; runtime integration blocked on access to the latest local implementation. Documentation-only branch.
- Owner/writer: ChatGPT for these five new documentation paths only; release claim after verified delivery. Future implementation owner and independent reviewer must be assigned separately.
- Owner approval (2026-12-21): create and publish only `ops/ui-foundation` from `feat/v4-liquid-glass`; documentation only. No merge, main changes, dependency installation, deployment, or paid resources.
- Remote baseline: `59d283e1520702171b5d0908a0f380d72b7c6389` (V4 Liquid Glass handoff). The owner's reported local commit `c4960ed` was not verified in the remote branch and is not included; preserve it. Do not reset or replace that worktree.
- Claim: this record, `DESIGN.md`, `design/QUALITY_GATES.md`, `design/TOOLCHAIN.md`, `design/skills/dawam-ui/SKILL.md`; no other paths.
- Read first: [AGENTS](../AGENTS.md), [Project memory](../PROJECT_MEMORY.md), [V4 refresh](V4_DESIGN_REFRESH.md), [Liquid Glass handoff](V4_DESIGN_LIQUID_GLASS.md).

## Owner decision — MVP design freeze (2026-12-21)
Owner explicitly requested to freeze the latest design and integrate immediately. Final direction: C1 Silver/Graphite login and C2 Silver/Graphite workspace, with neutral default accents, both light and dark. Exact editable Stitch references, screen IDs and semantic tokens are in [DESIGN.md](../DESIGN.md). Stop design exploration and tool/model benchmarking for MVP. Preserve existing implementation and functional constraints. This supersedes the earlier draft aesthetic approval; no new approval needed for the frozen appearance.

## Deliverables and acceptance
1. Original, bilingual-ready visual direction and semantic token agreement in [DESIGN](../DESIGN.md). The approved reference tokens are frozen; runtime token mapping remains to be implemented and tested.
2. Portable [design skill](../design/skills/dawam-ui/SKILL.md) and [toolchain plan](../design/TOOLCHAIN.md); no third-party skill executed or installed.
3. [Quality gates](../design/QUALITY_GATES.md) define independent visual and functional checks, including the login HTTP 404 and reconnect lock. Test scripts and evidence are not fabricated.
4. Verify all new files on the isolated branch and verify baseline refs unchanged. No application code changes. Independent review of shared governance is required before adoption/merge.

## MVP integration — UI-IMPLEMENT-001 (owner requested immediate execution)
- Owner: local Codex execution in the verified existing V4 design worktree; independent reviewer read-only if available. State: Blocked from this cloud session because the required local commit is absent from GitHub. The latest reported implementation is `E:\SaaS-v4-design-002`, branch `codex/v4-design-002`, commit `c4960ed`. Inspect state and preserve all local work; do not reset, overwrite, or start from the older remote baseline. If baseline differs, verify history before proceeding.
- Writable scope: relevant existing web UI components/styles/localization, their targeted tests; necessary preview configuration/startup and smoke tests for observed login failure, only after diagnosis. No unrelated changes to business logic, authentication/security contracts, DB schema, dependencies, or main. Do not introduce mock authentication or copy generated HTML as application logic.
- Read this record and [DESIGN.md](../DESIGN.md) from `ops/ui-foundation`. Use the four approved Stitch screen IDs. Reference layouts: C1 focused login and C2 floating navigation/utility over solid data surfaces; extend shared tokens and components to existing supported views. No new design variants. If Stitch CLI authentication remains unavailable, use the approved references and tokens, explicitly report any unverified visual differences.
- Preserve Arabic RTL, English LTR, Light/Dark/System, custom accents, responsive behavior and existing data/action bindings. Default Silver/Graphite neutral styling; green only semantic. Correct the previous HTTP 404 by checking actual API routes, preview proxy and running services, not bypassing auth. Confirm real synthetic login, sign-out, session re-verification on reconnect, and no protected data in locked state. Keep fixture mode clearly distinct from live synthetic API/DB mode.
- Acceptance: existing tests/typecheck/build and targeted browser smoke for login and overview in both modes and RTL/LTR at desktop/mobile; verify navigation, form legibility, no overflow, existing roles, attendance and payroll functionality, and no console errors. A real synthetic API/PostgreSQL run is required before claiming MVP ready. Do not rerun broad design explorations or massive screenshot matrices solely for cosmetic variations.
- Deliver a local scoped commit, single working local preview URL with synthetic login, brief evidence and unresolved blockers. No force push, main merge, external sharing or deployment. Do not claim the integration completed before observed runtime evidence. Once integrated, proceed directly to MVP feature closure.
