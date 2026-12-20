# Dawam UI quality gates

All gates apply to future UI implementation tasks. This is a proposed acceptance protocol, not test results.

## Gate A — baseline and actual preview (hard blocker)
Record worktree, exact commit, environment, actual app/API port, fixture versus live mode, test commands and data provenance. Confirm reachable app, correct preview base path, expected login request URL/method/status, and actual protected screen access with approved synthetic accounts. Check browser Network and console; distinguish frontend/PWA cache, proxy/routing, API availability and backend errors with evidence. The screenshot at port 5177 showed HTTP 404: cause unknown, do not assume cache or credentials. Never bypass auth, change business logic silently, turn a failed test into success, or claim fixture validation equals live integration. If runtime unavailable, mark blocked.

## Gate B — editable design and visual comparison
Owner approves an editable Login + Overview pilot and matching component states before implementation. Existing Stitch designs stay intact. Record design revision, URL/node, language/theme/viewport and reference image. Match rendered code screenshot to approved reference at same viewport/data state. Reviewer judges visual hierarchy, alignment, Arabic typography, spacing, contrast, interaction affordance, density, consistency and original identity. Screenshots must include loading/error/empty/locked and realistic synthetic populated states. Check visuals personally; pixel diff is a regression signal, not taste or usability certification.

## Gate C — functional integrity
Run current web commands from apps/web: npm test, npm run typecheck, npm run build (includes existing PWA artifact verification). Use the actual existing lockfile; no package changes without approval. Verify real login/logout, role-scoped routes/data, navigation, filters/forms that exist, offline masking and sync, reconnect auto-verification, session expiry, auth error paths and API/DB synthetic integration in an approved environment. Test browser reload, PWA service-worker/cache behavior, network loss and recovery. Preserve data rules and avoid real or personal records. Report fixture vs integration separately. No unresolved 404, unexpected lock or unauthorized exposure.

## Gate D — accessibility and responsiveness
Matrix: Arabic RTL + English LTR, light/dark/system, four existing company accents, desktop 1440/1024, tablet 760, mobile 390/320 px. Cover changed routes, long Arabic/English text, empty/error/populated states; use targeted smoke in all combinations and deeper interaction per representative variant. No unintended page overflow, inaccessible controls or broken focus. Keyboard-only, 200% zoom/reflow, touch, reduced motion/transparency, rendered contrast and accessible names. Check localization completeness (including previously observed legacy attendance/sync Arabic in English). If approved, automate screenshots via Playwright and accessibility checks via axe; manually inspect issues automated tools miss. Mask sensitive pixels and avoid real records.

## Gate E — independent review and handoff
Provide commit SHA, exact file changes, sanitized before/after screenshots, environment, pass/fail/skipped counts, actual preview URL and synthetic sign-in method through approved channel. Owner must be able to open the same preview; record their reported result. Independent reviewer records findings and signs Pass/Changes requested/Blocked. No merge, deploy or completion if a mandatory gate fails. Human approval does not replace evidence.

## Same-task model benchmark (proposed)
Compare available model+tool configurations on identical Login + Overview prompts, source baseline, references and constraints; separate isolated copies, no real data, no main updates. Record exact model/version, reasoning mode, tools, elapsed time, iterations, token/cost if actually exposed, blockers. Anonymous A/B visual review by owner and independent reviewer.

| Criterion | Weight |
|---|---:|
| Original, premium, intentional visual quality | 25 |
| Usability and product-specific information hierarchy | 20 |
| Consistency, tokens and maintainable components | 15 |
| RTL/LTR, responsive, theme, accessibility | 20 |
| Real functional integrity and error handling | 20 |

Score each 0–5 with evidence and normalize to 100. Proposed minimum 85/100; any failed hard blocker makes a candidate ineligible regardless of score. Do not assign arbitrary scores or claim a model is strongest without comparable proof. Use the strongest eligible performer for design or implementation as evidenced; use lower-cost tools for routine repeatable tasks only if equivalent quality. Revisit benchmark only for material changes or repeated failure, not every tiny task.
