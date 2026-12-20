# V4-DESIGN-001 — Original Dawam visual refresh

State: In review (runtime and visual verification blocked in this environment). Owner and writer: ChatGPT, isolated branch `feat/v4-design-refresh`. Human owner authorized the isolated branch and GitHub delivery in this conversation (2026-12-20); no merge or deployment authorized.

Baseline: `c4005735a8c677e673de97f9fa79353c9ba130aa` (`feat/v4-core-hr-web`). Dependency: existing V4 web frontend; live integrated API validation remains a separate gate.

Claimed paths: `apps/web/src/ui/theme.css`, `apps/web/src/hr/Workspace.tsx`, and this task record only. No other writers or shared coordination branch modifications. The original HTML is a private design reference only (no demo localStorage logic imported).

Scope: preserve existing controls, labels, translations, role boundaries, connectivity locks, data values and event handlers; restore navy/teal visual identity in overview hero; improve workspace layout and responsive spacing; preserve company accent presets and light/dark/system behavior. No API, auth, persistence, dependency or schema changes.

Acceptance: review exact diff; ensure only presentation changes; inspect rendered representative markup in Chromium at desktop and mobile widths in RTL and LTR, light and dark; verify contrast and absence of horizontal overflow; execute existing web tests/typecheck/build if dependencies are available; before integration, run full existing suite and V4 browser smoke against approved synthetic API. No merge until owner approves.

## Implementation and current evidence

- Added one scoped overview wrapper; whitespace-normalized comparison after removing that wrapper matched baseline JSX exactly. No event handlers, bindings, conditions or labels changed.
- Appended original-inspired visual CSS; verified the existing theme CSS remains a byte-prefix (excluding trailing newlines). CSS braces/parentheses balanced; this is not full CSS validation.
- Calculated representative foreground/background contrast: white on teal 6.75:1; muted light on teal 5.25:1; muted light on metric tile 4.72:1; large mint metric on tile 4.40:1; white on tile 6.06:1; white on hover surface 5.03:1; dark on mint 10.20:1. These are sampled colors, not a rendered accessibility audit.
- Browser layout test was attempted using Playwright and representative markup, but Chromium launcher failed because its executable was missing. No viewport, visual, or browser interaction results are claimed.
- The cloud workspace lacks the installed project dependencies and permitted package registry access. Full existing test/typecheck/build suite was not run. No API or auth code was changed. No external design service used.
- Independent review is outstanding. The work is isolated and reversible; no main or V4 baseline changes or production deployment.

Next action: on the owner-approved Windows development environment, fetch this branch into a separate worktree; install from the lockfile if needed and run `npm test`, `npm run typecheck`, `npm run build` in `apps/web`. Run actual fixture and approved synthetic V4 API browser smoke at 1440/1024/760/390/320 px, both directions, light/dark and all accents, and compare with baseline. Confirm navigation, protected data masking offline, existing authentication and synchronization behavior, and screenshot review. No merge until verification and human approval. Writer claim released upon delivery for review; do not edit the baseline branches.

