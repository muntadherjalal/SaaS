# UI-FOUNDATION-001 — Dawam design engineering foundation

## Registry
- State: In review — documentation only. Runtime validation, model benchmark, Stitch sync, and independent review are not complete.
- Owner/writer: ChatGPT for these five new documentation paths only; release claim after verified delivery. Future implementation owner and independent reviewer must be assigned separately.
- Owner approval (2026-12-21): create and publish only `ops/ui-foundation` from `feat/v4-liquid-glass`; documentation only. No merge, main changes, dependency installation, deployment, or paid resources.
- Remote baseline: `59d283e1520702171b5d0908a0f380d72b7c6389` (V4 Liquid Glass handoff). The owner's reported local commit `c4960ed` was not verified in the remote branch and is not included; preserve it. Do not reset or replace that worktree.
- Claim: this record, `DESIGN.md`, `design/QUALITY_GATES.md`, `design/TOOLCHAIN.md`, `design/skills/dawam-ui/SKILL.md`; no other paths.
- Read first: [AGENTS](../AGENTS.md), [Project memory](../PROJECT_MEMORY.md), [V4 refresh](V4_DESIGN_REFRESH.md), [Liquid Glass handoff](V4_DESIGN_LIQUID_GLASS.md).

## Owner decision — Apple-inspired visual direction
The owner selected Apple-inspired Liquid Glass as the primary direction and authorized this documentation refinement in the same isolated branch. Claim for this refinement: ChatGPT, this record and DESIGN.md only. This approves the aesthetic direction, not the final artboards or a code change. Preserve original Dawam branding and all functional constraints. Independent review, Stitch reference refinement and browser verification remain pending.

## Deliverables and acceptance
1. Original, bilingual-ready visual direction and semantic token agreement in [DESIGN](../DESIGN.md). Existing tokens are not changed. Final identity and token mapping require visual approval.
2. Portable [design skill](../design/skills/dawam-ui/SKILL.md) and [toolchain plan](../design/TOOLCHAIN.md); no third-party skill executed or installed.
3. [Quality gates](../design/QUALITY_GATES.md) define independent visual and functional checks, including the login HTTP 404 and reconnect lock. Test scripts and evidence are not fabricated.
4. Verify all new files on the isolated branch and verify baseline refs unchanged. No application code changes. Independent review of shared governance is required before adoption/merge.

## Next tasks (proposed; each needs ownership and scope confirmation)
- UI-ENV-001: Codex inventory local tools, actual worktree and commit, free disk, package locks, running ports, existing browser/MCP capabilities. Diagnose login 404 and fixture/live proxy differences; produce sanitized reproducible smoke evidence. Do not bypass auth.
- UI-BENCH-001: Antigravity and Codex, or other available approved models, each render the same Login + Overview brief in disjoint isolated worktrees or duplicate editable Stitch artboards, using same baseline, references, data, time/cost limits. Blind review against the rubric. No app integration yet.
- UI-DESIGN-001: owner accepts visual direction, semantic tokens and responsive component states in editable existing Stitch project (or approved alternative). Keep older screens and iterations. Never overwrite them unilaterally.
- UI-IMPLEMENT-001: implement approved login and app shell in React with existing state and roles, then expand approved components page by page. Preserve all functionality and existing code history; use separate branch from verified local implementation baseline.
- UI-QA-001: independent reviewer, runtime matrix and live synthetic API/DB checks; owner acceptance before merge. Block if any mandatory gate fails.

No additional provider subscription, external sharing of private source, or automated deployment is authorized by this task.
