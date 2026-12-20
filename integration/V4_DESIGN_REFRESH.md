# V4-DESIGN-001 — Original Dawam visual refresh

State: Active. Owner and writer: ChatGPT, isolated branch `feat/v4-design-refresh`. Human owner authorized the isolated branch and GitHub delivery in this conversation (2026-12-20); no merge or deployment authorized.

Baseline: `c4005735a8c677e673de97f9fa79353c9ba130aa` (`feat/v4-core-hr-web`). Dependency: existing V4 web frontend; live integrated API validation remains a separate gate.

Claimed paths: `apps/web/src/ui/theme.css`, `apps/web/src/hr/Workspace.tsx`, and this task record only. No other writers or shared coordination branch modifications. The original HTML is a private design reference only (no demo localStorage logic imported).

Scope: preserve existing controls, labels, translations, role boundaries, connectivity locks, data values and event handlers; restore navy/teal visual identity in overview hero; improve workspace layout and responsive spacing; preserve company accent presets and light/dark/system behavior. No API, auth, persistence, dependency or schema changes.

Acceptance: review exact diff; ensure only presentation changes; inspect rendered representative markup in Chromium at desktop and mobile widths in RTL and LTR, light and dark; verify contrast and absence of horizontal overflow; execute existing web tests/typecheck/build if dependencies are available; before integration, run full existing suite and V4 browser smoke against approved synthetic API. No merge until owner approves.

Next: implement and verify on isolated branch.
