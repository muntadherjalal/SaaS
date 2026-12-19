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