# Dawam — Apple-inspired Adaptive Liquid Glass

Status: owner-selected Apple-inspired visual direction; foundation draft for review, not a replacement for existing CSS or a claim of final visual sign-off. Follow [AGENTS.md](AGENTS.md) and [quality gates](design/QUALITY_GATES.md).

## Product and atmosphere
Dawam is a daily-use HR workspace for managers/accountants, employee self-service and attendance kiosks. Arabic first, equally good English, enterprise-grade clarity, premium restraint. The identity is original Dawam: ink navy, teal, fresh mint, daylight surfaces and quiet depth. Take inspiration from premium operating-system material principles, precise productivity interfaces and trustworthy financial tools; never reproduce a proprietary interface, logo or assets. Avoid generic AI dashboard styling, decorative bento grids, gratuitous gradients, random icons, oversized headings and unnecessary explanatory copy.

## Primary visual direction — owner-approved
Apple-inspired Liquid Glass is the primary visual reference for Dawam, not merely one candidate or a blur overlay. All new artboards and visual changes must use it as their starting direction, while developing an original web-native HR product. Apple’s guidance is useful for hierarchy, material behavior, legibility and adaptive controls; other products are secondary workflow references, not competing aesthetics.

- Distinct functional layer: restrained translucent floating navigation and contextual controls over a calm, mostly solid content layer. Never glass every card, table, metric or form.
- Material behavior: adaptive tint, subtle edge highlights, depth and contrast appropriate to the background; use an opaque alternative when transparency cannot maintain legibility. Avoid indiscriminate blur, excessive glow, decorative refraction and expensive effects.
- Precision: cohesive control shapes, careful spacing and typography, predictable states, minimal chrome and purposeful motion. UI should feel refined at desktop and mobile, not imitate a specific Apple screen.
- Native-inspired interaction on the web: keyboard, pointer, touch, accessible focus, consistent state feedback and reduced-motion/transparency alternatives. Do not claim native SwiftUI/UIKit/AppKit materials; implement original web equivalents and verify performance.
- Visual review: approve an editable Login + Overview pair in light/dark and RTL/LTR before expanding the system; review against actual app render and existing data contracts. No proprietary Apple logos, copied UI, typeface assets or identical compositions.

Primary sources: [Apple HIG — Materials](https://developer.apple.com/design/human-interface-guidelines/materials), [Apple Liquid Glass overview](https://developer.apple.com/documentation/TechnologyOverviews/liquid-glass), [Apple Design Resources](https://developer.apple.com/design/resources/). Community reference: [Apple DESIGN.md](https://getdesign.md/apple/design-md). Use as research, not as a copy or asset license.

## Color and tokens
B3 reference anchors from the approved handoff (not yet a new runtime theme):
| Role | Reference |
|---|---|
| Brand ink / depth | #102E43 |
| Brand teal | #087368 |
| Brand mint highlight | #83EFD2 |
| Light canvas | #F3F6F8 |
| Dark canvas | #0B1620 |

The current runtime semantic tokens live in `apps/web/src/ui/theme.css`: canvas, surface, surface-alt, panel, glass, glass-border, text, muted, divider, accent, accent-hover, on-accent, accent-soft, success/warning/error and their backgrounds/borders; preserve all existing accent presets (blue, teal, purple, amber), light/dark/system and aliases. Do not treat the reference colors as permission to replace default company accent or CSS globally. Map proposed token changes in a reviewable table with actual rendered contrast. Status colors remain independent of accent. Use color plus text/icon to communicate status.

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
Existing project: [Dawam HR Management SaaS](https://stitch.google.com/projects/11461580824535113972). Keep versions and design-system artboards editable; label revisions, language, theme, viewport, status and component dependencies. Export selected reference only; do not import mock logic. Actual React components and semantic CSS are the product implementation. Review a matching screenshot at the same viewport/state before accepting. Do not assert Stitch compatibility or sync until tested.
