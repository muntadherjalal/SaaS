# Dawam — Apple-inspired Adaptive Liquid Glass

Status: **FROZEN for MVP — owner approved 2026-12-21.** Silver/Graphite C1/C2 are the only final visual references. Runtime integration and end-to-end acceptance are pending. Follow [AGENTS.md](AGENTS.md) and [quality gates](design/QUALITY_GATES.md).

## Product and atmosphere
Dawam is a daily-use HR workspace for managers/accountants, employee self-service and attendance kiosks. Arabic first, equally good English, enterprise-grade clarity, premium restraint. The identity is original Dawam: neutral silver, graphite, calm surfaces and quiet depth. Take inspiration from premium operating-system material principles, precise productivity interfaces and trustworthy financial tools; never reproduce a proprietary interface, logo or assets. Avoid generic AI dashboard styling, decorative bento grids, gratuitous gradients, random icons, oversized headings and unnecessary explanatory copy.

## Primary visual direction — owner-approved
Apple-inspired Liquid Glass is the primary visual reference for Dawam, not merely one candidate or a blur overlay. All new artboards and visual changes must use it as their starting direction, while developing an original web-native HR product. Apple’s guidance is useful for hierarchy, material behavior, legibility and adaptive controls; other products are secondary workflow references, not competing aesthetics.

- Distinct functional layer: restrained translucent floating navigation and contextual controls over a calm, mostly solid content layer. Never glass every card, table, metric or form.
- Material behavior: adaptive tint, subtle edge highlights, depth and contrast appropriate to the background; use an opaque alternative when transparency cannot maintain legibility. Avoid indiscriminate blur, excessive glow, decorative refraction and expensive effects.
- Precision: cohesive control shapes, careful spacing and typography, predictable states, minimal chrome and purposeful motion. UI should feel refined at desktop and mobile, not imitate a specific Apple screen.
- Native-inspired interaction on the web: keyboard, pointer, touch, accessible focus, consistent state feedback and reduced-motion/transparency alternatives. Do not claim native SwiftUI/UIKit/AppKit materials; implement original web equivalents and verify performance.
- Visual review: the editable Login + Overview pair in light/dark is owner-approved and frozen; verify both RTL/LTR in actual app renders before expanding the same components. No proprietary Apple logos, copied UI, typeface assets or identical compositions.

Primary sources: [Apple HIG — Materials](https://developer.apple.com/design/human-interface-guidelines/materials), [Apple Liquid Glass overview](https://developer.apple.com/documentation/TechnologyOverviews/liquid-glass), [Apple Design Resources](https://developer.apple.com/design/resources/). Community reference: [Apple DESIGN.md](https://getdesign.md/apple/design-md). Use as research, not as a copy or asset license.

## Color and tokens
Frozen C1/C2 semantic anchors (replace the legacy B3 brand palette for the default appearance):
| Role | Silver (Light) | Graphite (Dark) |
|---|---|---|
| Canvas | #F2F3F5 | #121316 |
| Solid surface | #FFFFFF | #1C1E22 |
| Alternate surface | #F7F8F9 | #26292E |
| Primary text | #25282D | #EDEEF0 |
| Primary action | #41454B | #D8DBDF |
| On primary action | #FFFFFF | #121316 |
| Input background | #FFFFFF | #26292E |
| Input text | #25282D | #EDEEF0 |
| Input placeholder | #60666F | #A8ADB4 |

Dark input border #6B7078; visible neutral focus ring in both themes. Ensure readable autofill, disabled, error, password-reveal and theme selector controls. Decorative green, mint, teal or navy washes are excluded from the default identity. Green only for genuine success/connected status, amber warning and red error. Maintain existing custom accent presets (blue, teal, purple, amber) as optional user/company choices and respect explicitly saved choices; neutral is the new default. Use the existing semantic CSS tokens in `apps/web/src/ui/theme.css` (verify the actual local paths); do not duplicate the theme system. Status colors remain independent of accent. Use color plus text/icon to communicate status.

## Typography
B3 reference: IBM Plex Sans Arabic and IBM Plex Mono; use available local/system fonts until font files and license are approved. Arabic and English use consistent hierarchy, not identical line height by force. Suggested scale: metadata 12–13 px, body 14–16 px, section titles 18–20 px, page title 24–28 px; larger numeric values only when decision-relevant. Prefer tabular numerals for time, money, counts; format IQD, dates and time using approved locale and backend contracts. No clipped Arabic diacritics, artificial letter spacing in Arabic, or mixed-direction identifiers without isolation.

## Layout, depth, navigation
Use existing 4 px spacing rhythm (4, 8, 12, 16, 20, 24, 32, 48, 64). Default controls 40–44 px high; comfortable touch targets on mobile/kiosk. Propose radii based on current 8/11/18/24 px tokens; use modest radius on dense data and stronger rounding on shell. Glass only where it creates spatial hierarchy: shell navigation, limited toolbars, dialogs where appropriate. Main forms, tables, warnings, and data remain solid and high contrast. Respect reduced transparency and unsupported blur; design a solid fallback. Use restrained shadows; never place multiple competing translucent layers behind text. Motion 120–240 ms where it aids comprehension; reduced-motion alternative; no decorative entrance choreography for routine tasks.
Desktop: logical inline-start navigation (right in Arabic, left in English), clear page title, contextual actions and content grid. Tablet: collapse navigation intentionally. Mobile: single-column priority content, accessible navigation with visible labels, purposeful table scroll or alternative rows, no page overflow at 320 px. Kiosk: large high-contrast actions and visible confirmation, no unnecessary administrative navigation.

## Screen patterns
- Login: focused brand + form composition, clear labels and keyboard path, accessible password reveal only if implemented, useful localized pending/error states, no duplicate status ribbons, no fictional SSO, no fake success.
- Overview: one visual hierarchy, actionable data and actual company context based on existing source. No invented metrics, fake charts, meaningless badges or empty decorative cells.
- People: search/filter only on supported contracts; clear data density, selection/action semantics, empty/loading/error states, consistent profile details and responsive long names.
- Attendance & payroll: trustworthy aligned numbers, time and status, clear synthetic preview labeling, role boundaries; no invented payment actions. Preserve sync states.
- Settings and organization: grouped sections, clearly labeled values and intentional actions, unsaved/pending/error state when supported.
- Employee and kiosk: only implement flows that actually exist, otherwise maintain editable reference artboards as future concepts.

## Component contract
Button, input/select, search, status, banner, navigation item, metric, data row/table, dialog, empty/loading/error and locked states: each has variants, responsive behavior, focus/hover/pressed/disabled states as applicable, accessible name, token roles, visual example and explicit data/action binding. Native semantics first. No added functionality by visual mock alone.

## Localisation, accessibility and safety
RTL + LTR must be deliberate. Use logical CSS properties; mirror directional icons only when semantically appropriate, not date/time, logos or universal symbols. Localize all visible copy and statuses. Color contrast: WCAG 2.2 AA target (4.5:1 normal, 3:1 large text and relevant non-text UI). Test keyboard, focus visibility, zoom, reduced motion, reduced transparency and touch. All test content synthetic. Loading, disconnected, session locked, reconnect and denied views must never leak protected data. Keep approved auth/session/CSRF/offline logic intact.

## Editable reference and implementation
Existing project: [Dawam HR Management SaaS](https://stitch.google.com/projects/11461580824535113972). Keep versions and design-system artboards editable; label revisions, language, theme, viewport, status and component dependencies. Export selected references only; do not import mock logic. Actual React components and semantic CSS are the product implementation. Review a matching screenshot at the same viewport/state before accepting. Do not assert Stitch compatibility or sync until tested.

### Frozen Stitch export selection (2026-12-21)
Project ID: `11461580824535113972`. The actual Stitch Agent export displayed these durable screen IDs and file names:

| Approved reference | Screen ID | Export file |
|---|---|---|
| C1 Silver — Light | node_728769505602207582 | screens/c1-silver-light/SilverLoginLight.html |
| C1 Graphite — Dark | node_8438457857204847825 | screens/c1-graphite-dark/GraphiteLoginDark.html |
| C2 Silver — Light | node_10503242617286702315 | screens/c2-silver-light/SilverWorkspaceLight.html |
| C2 Graphite — Dark | node_894803790848344696 | screens/c2-graphite-dark/GraphiteWorkspaceDark.html |

C1 screens include the in-place accessibility correction. Four editable screens remain in the same Stitch project. The ZIP download was attempted, but no completed download was observed; clipboard export did not return HTML. Use the selected screen IDs in the existing authorized Stitch client (`npx @google/stitch`, [CLI guide](https://stitch.google.com/docs/cli/overview/)) or obtain a verified ZIP from the project. Do not block real app integration on another round of design generation. Other artboards are historical or supplemental layout references only, not competing directions.
