---
name: dawam-ui
description: Portable Dawam UI research, design, implementation and evidence protocol for approved visual tasks. Read manually until a provider-specific registration is reviewed.
---

# Dawam UI skill

Use when designing or changing Dawam application interfaces. Repository AGENTS.md and explicit task authorization govern all actions.

1. Read the canonical AGENTS.md, active task, DESIGN.md, design/QUALITY_GATES.md and relevant design/TOOLCHAIN.md. Confirm exact verified baseline, writable paths, scope, owner and approval boundaries. Preserve existing branches and worktrees.
2. Inspect actual screens, data contracts, existing primitives, tokens and failure states before designing. Separate product bugs from visual polish. If a login or session flow fails, record evidence and block functional sign-off; do not conceal the failure.
3. Research a small number of relevant shipped workflows with approved tools. Summarize useful principles and tradeoffs; do not copy proprietary UI, logos, artwork or private assets. Obtain owner approval for original visual direction and editable reference before code changes.
4. Design one coherent component system: semantic tokens, bilingual typography, spacing, responsive layout, state variants, accessible semantics. No generic dashboards, status duplication, fake data/actions or gratuitous effects. Preserve existing feature scope.
5. Implement smallest approved presentation diff, using existing React/TypeScript/CSS. Keep auth, role boundaries, session, CSRF, server data, persistence, offline masking and sync semantics intact. Never import mock prototype logic or add dependencies without scope approval.
6. Run actual preview and quality gates, inspect matching screenshots, fix unintended visual and functional failures. Save sanitized evidence, commands, versions, skipped checks and blockers. Ask for independent review. No unsupported claim of completion, merge or deployment.

## Handoff format
Task ID; verified baseline; exact writable paths; sources and design revision; approved changes; current commit; visual/functional evidence; failures and residual risks; independent review status; next owner/action.
