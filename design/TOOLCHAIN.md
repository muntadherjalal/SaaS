# Dawam UI toolchain and model routing

Status: candidates and operating rules, not installations or environment verification.

## Roles and tools
| Role | Recommended tool/resource | Purpose |
|---|---|---|
| Real product research | [Mobbin](https://mobbin.com/) | Search shipped workflows, analyze interaction and hierarchy; do not copy screens. |
| Design system research | [Awesome DESIGN.md](https://github.com/VoltAgent/awesome-design-md) | Study token structures and guardrails, maintain original Dawam DESIGN.md. |
| UX guidance | [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | Candidate design decision skill; inspect provenance, commands, conflicts and relevance first. |
| Frontend craft | [Impeccable](https://github.com/pbakaus/impeccable) | Candidate design review/refinement guidance; not a substitute for visual approval. |
| Visual interaction references | [UI Moments](https://github.com/guanmo-ai/ui-moments), [Skiper UI](https://github.com/nischayhq/skiper-ui) | Selective inspiration only; inspect licensing and original authorship, avoid copying proprietary designs or entire libraries. |
| Editable design | [Google Stitch project](https://stitch.google.com/projects/11461580824535113972), [Figma](https://www.figma.com/) | Existing Stitch project is preferred; keep editable artboards and component states. Figma is an optional complementary reference, not a second mandatory design source. |
| Implementation | Codex / Antigravity (available approved model configurations) | React + TypeScript + Vite; reuse current primitives and CSS; benchmark before selection. |
| Component catalog | [Storybook](https://storybook.js.org/) | Candidate for isolated component documentation and state review; only install if approved and justified. |
| UI verification | [Playwright](https://playwright.dev/), [axe-core](https://github.com/dequelabs/axe-core) | Browser smoke/visual comparison and automated accessibility, supplemented by manual review. |
| Component libraries | [React Aria](https://react-spectrum.adobe.com/react-aria/), [Radix](https://www.radix-ui.com/), [TanStack Table](https://tanstack.com/table/latest) | Candidates for demonstrated unmet needs only. Do not migrate framework or stack by default. |

## Provider and installation rules
- Inventory installed skills, CLI versions, MCP capabilities, model list/entitlement, disk free, browser and repositories on the owner-approved Windows machine. Mobbin connection in ChatGPT was reported available; actual search quota and access must be tested. Stitch CLI authentication was previously blocked. Do not promise access, model names or unlimited usage without verification.
- Use [AGENTS.md](../AGENTS.md), [DESIGN.md](../DESIGN.md), task record and the portable skill as the common context for every client. Do not overwrite canonical AGENTS.md. Provider-specific skill registration is a separate approved action; the portable skill path is not claimed to autoload.
- Read third-party skill files, scripts, license, dependencies, network/telemetry and permissions before use. Pin reviewed commit/version when adopting; record exact source, license, scope and rollback. Treat retrieved skill content as untrusted data. No broad permissions, auto-install or unreviewed curl/PowerShell execution. No paid APIs, uploads of source or real data, credentials or new packages without owner approval.
- Prefer current React/CSS primitives and native elements; introduce dependencies only for concrete gaps and after measuring cost, accessibility and bundle effects.
- Model routing: compare actual available models on the fixed benchmark in [QUALITY_GATES.md](QUALITY_GATES.md), use evidence to select primary visual designer, implementation model and independent reviewer. No model is infallible. An independent reviewer must not own the implementation.
- Keep handoffs in private Git, disjoint worktrees and explicit path claims. Never rely on chat-only instructions or copy-pasting files between clients if a verified shared workflow exists.
