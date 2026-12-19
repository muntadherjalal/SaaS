# Dawam design system — v0.1 proposal
Adaptive Glass is owner-approved as initial visual direction, not a final identity. Working wordmark is Dawam; brand name and logo remain open. The following tokens and components are proposals pending design validation.

## Principles
Premium, minimal, professional; precise hierarchy and legibility. Selective glass on navigation, utility bars, overlays and transitions. Dense tables, forms and financial content use solid or nearly opaque surfaces. Avoid visual noise, unnecessary labels, decoration and excessive blur. Original visual language; do not copy a proprietary interface. Support company logo and validated accent while preserving semantic colors and platform identity.

## Candidate color tokens
| Token | Light | Dark |
| --- | --- | --- |
| Background | #F4F6FB | #141C2B |
| Surface | #FFFFFF | #1C2637 |
| Primary | #3159D9 | #83A5FF |
| Primary foreground | #FFFFFF | #101B32 |
| Text | #172033 | #F1F5FC |
| Secondary text | #536278 | #AAB8CC |
| Success fg/bg | #116443 / #E6F5ED | #8EE3B2 / #183B31 |
| Warning fg/bg | #854900 / #FFF3D9 | #FFD387 / #3A2D1B |
| Error fg/bg | #A52232 / #FDECEF | #FFADB8 / #452632 |

Light, Dark and System settings are approved. Calculated candidate text/background contrast: light primary 5.90:1, dark primary 7.18:1; twelve sampled pairs ranged 5.90–15.61:1. This is a color calculation, not a full accessibility audit. Recheck actual composited backgrounds, interaction states and company accents; target WCAG 2.2 AA (https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html). Don't rely on color alone for state.

## Candidate type and layout
Explore Inter (Latin) and IBM Plex Sans Arabic (Arabic), with tabular digits where suitable; validate licensing, metrics and actual rendering before selection. Spacing scale 4/8/12/16/24/32/48/64 px; responsive layouts, logical RTL/LTR properties, text expansion, visible keyboard focus. Establish readable typography and touch targets in the prototype; use comfortable kiosk controls. No hard-coded English labels or mirrored data semantics.

## Component families
Navigation, buttons/links, inputs/selects, date/time fields, menus, dialogs, tables, lists, filters, profile panels, status labels, notifications, charts, onboarding steps and keypad. Design default, hover, focus, disabled, loading, empty, invalid, error and success states as applicable. Use status text/icons as well as color. Primary actions are clearly distinguished; destructive actions require safeguards.

## Glass and motion
Candidate effect levels Minimal, Balanced and Immersive are optional proposals, not approved functionality. Start with restrained Balanced treatment and solid fallback for reduced transparency, weak devices or unsupported environments. Respect reduced-motion preferences; no animation is necessary to understand status. Validate performance and contrast with real browser/device tests before implementation acceptance.

## Prototype scope
Use representative Workspace data-heavy pages, Employee mobile flow, Kiosk capture/result, company onboarding, Light/Dark, Arabic/English, and edge states. All examples synthetic; design references are illustrative, not runtime proof. Final logo, palette, typography, complete component catalog and production performance/accessibility require separate acceptance.

## v0.2 — V3-FINAL reference specification (owner accepted direction provisionally)
The accepted visual reference is the corrected standalone Dawam_V3_Prototype.html, revision 1, SHA-256 70601996b14b78274d1dd8d189f0b00da5689948650bf7a0d866f32d13cd08cf (54 KB, private Library/SaaS). The owner opened the corrected demo and elected to proceed with its current style for now. This is a reversible baseline, not final brand, accessibility or performance approval. Product code must use reusable components, not transplant the monolithic mock.

### Concrete token baseline for engineering review
Use semantic CSS custom properties, not literal palette colors in individual components. The prototype actually uses the following light/dark tokens; these supersede the earlier candidate background for the reference, not a final design commitment.
| Token | Light | Dark |
|---|---|---|
| canvas | #EDF1F8 | #141C2B |
| surface | #FFFFFF | #1C2637 |
| panel | rgba(255,255,255,.88) | #1C2637EF |
| glass | rgba(248,250,255,.68) | #202B40B8 |
| text | #172033 | #F1F5FC |
| muted | #536278 | #AAB8CC |
| divider | #DCE4F1 | #344158 |
| accent / on-accent | #3159D9 / #FFFFFF | #83A5FF / #101B32 |
| accent-soft | #E8EDFF | #2C3D67 |
| success / background | #116443 / #E6F5ED | #8EE3B2 / #183B31 |
| warning / background | #854900 / #FFF3D9 | #FFD387 / #3A2D1B |
| error / background | #A52232 / #FDECEF | #FFADB8 / #452632 |

Company accent presets (light/dark pairing): blue #3159D9/#83A5FF, teal #087D69/#72D3BD, purple #7045B7/#D9B6FF, amber #B45309/#FFC181. Calculation on solid colors: light accent on white foreground 5.90/5.06/6.51/5.02; dark accent on #101B32 foreground 7.18/9.61/9.87/10.77; base text on light/dark canvas 14.36/15.61. These ten pairs pass a 4.5:1 numerical target. This does not test colored text on all surfaces, transparency, focus, charts, disabled state or accessibility overall. Validate every relevant rendered pairing when implementing and disallow unsafe custom accents. Keep semantic status colors separate. Candidate logo is plain working wordmark, not final.

### Layout and type
- Reference spacing scale: 4/8/12/16/24/32/48/64 px; align component padding and gaps to tokens. Reference shells use 20 px outer margin/gap, 242 px sidebar at wide viewport, 200 px at <=1100 px; <=760 px compact navigation. Use breakpoint behavior as candidate, not a guarantee; no horizontal page overflow, tables may scroll within their container.
- Candidate radii: small 8, control 10–12, panel 18, shell 24 px; focus ring 3 px; representative keypad 58–64 px minimum height; target at least 44 px major touch actions (validate relevant WCAG criteria and context). Desktop body 15–16 px baseline, secondary labels 13–14 px, page heading 24–33 px, clock 54–84 px; responsive and scalable. Prefer logical CSS properties and rem for text scaling. Use tabular numbers for amounts/times and preserve appropriate bidirectional semantics.
- Prototype falls back to local Segoe UI/Tahoma/Arial; Inter was declared but not bundled. Latin Inter and IBM Plex Sans Arabic are exploration choices, not verified assets. Select fonts after licensing, language coverage, size and rendering checks; keep readable system fallbacks; no paid font or external CDN assumed.
- Material: default restrained glass for shell/navigation, opaque/near-opaque record panels. Prototype uses 22 px backdrop blur with solid fallback; actual performance untested. Proposed implementation default blur cap 16–22 px, disable or reduce if unsupported/low-power preference; no artificial animation needed to understand status. Respect prefers-reduced-motion. Reduced-transparency preference and optional effects levels require separate validation; not available in mock.

### Component contract — proposed reusable primitives
| Family | Core variants/states | Usage/constraints |
|---|---|---|
| AppShell / Navigation | workspace sidebar, employee bottom nav, kiosk shell; selected, collapsed, focus | Role/entitlement-aware navigation, responsive, labels remain understandable; no security via hiding routes |
| Button / IconButton | primary, secondary, quiet, destructive, disabled, busy | One primary action per context; accessible label for icon-only button, keyboard focus and safe confirmation |
| Field / Select / TextArea | default, focus, invalid, disabled, loading | Persistent label, local error/reason, no secret echo; preserve safe inputs |
| Card / Panel / GlassSurface | solid, restrained glass, fallback | Stable hierarchy; data rows readable without glass |
| Status / Alert / Toast | accepted, review, pending, rejected, warning, error, offline | Text/icon plus color, accurate server/local distinction; accessible announcement |
| DataTable / FilterBar / EmptyState | loading, empty, results, sort/filter, failure | Scope enforced server-side, explicit empty/error, headers, responsive container |
| Profile / RecordDetail | identity summary, scoped tabs, audit timeline | Independently check field/tab permissions; raw events immutable |
| Modal / Confirmation | open, cancel, invalid, busy, close | Focus management, escape, no accidental financial actions, announce decisions |
| Theme / Locale / CompanyBrand | Light/Dark/System, Arabic/English, allowed accent | validated preferences, no security/semantic policy overwrite |
| SetupWizard | steps, edit/back, review, confirm | presets advisory; authorized apply, draft vs actual state |
| KioskKeypad / VerificationResult | ready, masked PIN, simulated QR, accepted/pending/rejected | no personal leakage; distinct status, reset and restricted admin setup |

### Implementation checks (not completed by the mock)
Actual browser matrix: Chromium/Edge at representative desktop 1440x900, tablet 1024x768, phone 390x844 plus narrow 320 px and enlarged text. Check Arabic/English, both themes, System behavior, long labels, keyboard-only navigation, focus restoration/traps, reduced motion, unsupported blur and accessible contrast. Use genuine UI screenshots for comparison, not generated design art. Test action states and error outcomes against actual approved API when available. No automatic claim of WCAG conformity. A product-facing visual gate needs real rendered tests and owner review. The prototype's 12 checks used a Node VM DOM stub; they do not demonstrate layout, accessibility or browser end-to-end correctness.
