# V4-DESIGN-002 — Dawam Liquid Glass design-to-code

## Task registry and ownership

- **State:** Blocked for integration. Local implementation and evidence delivered for owner review.
- **Implementation owner:** Codex, after confirming scope and exclusive path claim. Handoff author: ChatGPT. Independent visual/functional reviewer: unassigned.
- **Authorized delivery:** Owner approved creation and push of `feat/v4-liquid-glass` only and this task handoff. No edits to other branches, merging, production deployment, or unrestricted remote pushes. Authenticate only with the owner's approved account and never expose credentials.
- **Baseline:** `1311ce3d31c696787a7e4b4af9ef63c59dabfb58` from V4-DESIGN-001. Verify ancestry and a clean dedicated worktree before starting. Preserve any unexpected local edits.
- **Writable claim:** This task record is the only handoff-author write. Codex may claim presentation-only files under `apps/web/src/ui/`, existing presentation components in `apps/web/src/hr/` and other existing web presentation paths, tightly scoped UI tests, and this task/evidence record after confirming exact paths. Do not edit API/auth/session/offline business logic, database/schema, or unrelated paths. Do not alter package dependencies without approval.
- **Dependencies:** Existing V4 web source, approved Stitch reference project, existing test scripts and synthetic preview. Read `AGENTS.md`, `PROJECT_MEMORY.md`, and `integration/V4_DESIGN_REFRESH.md` first.

### Exclusive path claim

Codex claimed `apps/web/src/ui/theme.css`, `apps/web/src/ui/Shell.tsx`, `apps/web/src/styles.css`, `apps/web/src/components/LoginForm.tsx` and this record for presentation work in `codex/v4-design-002`. The clean checkout at `59d283e` contains the required V4-DESIGN-001 baseline. The first checkout was attached on C:. The branch was checked out on E: after C: ran out of space and Git could not move a worktree across volumes.

Stitch CLI reported no authenticated account or design credentials. Implementation uses the written B3 specification. The artboard comparison is pending an authorized export or sign-in.

## Approved visual references — Google Stitch

Project: Dawam HR Management SaaS
Project URL: https://stitch.google.com/projects/11461580824535113972
Project ID: `11461580824535113972`

Stitch's Export → Agent panel supplied the command/reference below. Retrieve the selected screens using the official `npx @google/stitch` CLI if supported on the owner-approved development machine. Follow the official documentation at https://stitch.google.com/docs/cli/overview/ for installation/sign-in; if authentication/installation is blocked, report the blocker or use the owner's authorized ZIP export. Do not send repository source, secrets or real company data to Stitch. Retrieved prototypes are design references only; do not execute their embedded mock app logic or import their mock authentication or data.

| Screen | Stitch node ID | Export path |
| --- | --- | --- |
| B3 Liquid Glass Light | node_1036848173765360262 | screens/variant-b3-liquid-glass-light/LiquidGlassLight.html |
| B3 Liquid Glass Dark | node_13203993612095286091 | screens/variant-b3-liquid-glass-dark/LiquidGlassDark.html |
| Login | node_5091966088923925166 | screens/b3-01-login/Login.html |
| Employee Directory | node_9060871914541737769 | screens/b3-02-employee-directory/EmployeeDirectory.html |
| Employee Profile | node_8311317216099586259 | screens/b3-03-employee-profile/EmployeeProfile.html |
| Branches & Departments | node_16447388326819104552 | screens/b3-04-branches-departments/BranchesDepartments.html |
| Attendance & Payroll Preview | node_7539781300224671121 | screens/b3-05-attendance-payroll/AttendancePayroll.html |
| Company Settings | node_14226729385542470719 | screens/b3-06-company-settings/CompanySettings.html |
| Employee Mobile | node_6733077443181822916 | screens/b3-07-employee-mobile/EmployeeMobile.html |
| Attendance Kiosk | node_17294457367662346681 | screens/b3-08-attendance-kiosk/AttendanceKiosk.html |

The B3 Design System is separately editable in the same project, along with preserved earlier design variants. Obtain it if supported. Its observed anchors: ink navy #102E43, teal #087368, mint #83EFD2, off-white #F3F6F8, dark #0B1620; IBM Plex Sans Arabic typography and IBM Plex Mono for numerals. Use semantic tokens, not copied proprietary interface assets.

## Scope and implementation approach

1. Inspect current React/TypeScript/Vite/PWA UI and state contracts. Confirm current local ref, exact claimed paths, existing behavior and dependency availability. Do not replace the application with an exported HTML prototype.
2. Implement reusable semantic tokens, floating navigation and utility bar, selective translucent glass, luminous subtle layered backdrop, tactile active control and accessible near-solid data tables/forms. Use original Dawam brand. Treat B3 desktop compositions as references, improve excess empty space and visual hierarchy rather than copying pixel-for-pixel. Keep app copy purposeful and avoid decorative labels.
3. Apply to existing supported login, overview, directory/profile, organization, attendance/payroll, settings and any existing employee/kiosk surfaces. If an artboard represents a not-yet-supported flow, explicitly defer it instead of adding fake functionality. Keep both languages, RTL/LTR logical properties, all existing accent presets, light/dark/system theme, responsive behavior, loading/error/empty/locked states. Use purposeful 120–240 ms motion and reduced-motion/reduced-transparency/unsupported-blur solid fallbacks. Do not add a network dependency for fonts or analytics without approval.
4. Preserve event handlers, data bindings, roles/authorization, session verification, CSRF/logout, offline locks/masking, sync queue and payroll calculation rules. Payroll remains synthetic IQD preview, never payable or exposed to unauthorized roles. No SSO, biometrics, geolocation, leave, schedules, invented metrics or backend changes.
5. Keep references outside production bundles. Use only synthetic fixtures for testing. Do not commit downloaded mock prototypes, real data, credentials, or sensitive traces.

## Verification and acceptance

- Run `npm test`, `npm run typecheck`, `npm run build` from `apps/web`; verify the existing PWA dist check. Record commands, counts, failures and skipped checks. Do not claim tests not executed.
- Compare before/after in Chromium: RTL/LTR, light/dark/system, all existing accents, widths 1440, 1024, 760, 390, 320 px, relevant login/overview/people/organization/attendance/company screens. No unintended horizontal overflow, clipping, inaccessible text, or misleading UI.
- Verify existing login/logout, navigation, authorization and offline masking, automatic reconnect/session re-verification, pending sync and errors. Do not weaken or bypass authentication to make preview work. Use isolated synthetic fixture preview, not real data; separate approved API/DB integration check where available.
- Capture sanitized screenshots and review against B3. Start a localhost-only preview on port 5177 if free, otherwise report actual port and safe synthetic login method. Verify actual preview URL with the user.
- Review exact Git diff, confirm only claimed presentation and test paths changed. Independent review of security-sensitive behavior required before integration; report unavailability. Record remaining gaps (e.g. untranslated legacy panels, live backend integration, responsive visual exceptions).
- No merge or deployment. Do not push implementation unless the owner expressly authorizes that subsequent push.

## Current handoff evidence

Stitch visibly reported 8 new screens plus a design system created, in addition to the two approved B3 dashboard variants. The preceding visual inspection identified excessive empty space on several screens; this is a refinement target. Export → Agent listed the ten screen IDs and paths above. No implementation or runtime verification for this task has occurred yet. The handoff starts from the verified V4-DESIGN-001 commit; no previous branch or production changes are intended.

Next action: Codex on the owner's Windows machine fetches this branch, creates a fresh dedicated worktree, reads this task and confirms exact file ownership, then retrieves the B3 design references and performs the bounded implementation and verification. Stop for any blocked authorization or material scope conflict. Return the implementation commit, preview, test evidence, visual evidence and residual gaps for owner review.

## Local implementation and verification

The Liquid Glass styling applies to the existing login, workspace overview, directory, profiles, organization, attendance, payroll preview, company settings, employee and kiosk surfaces. It adds a layered canvas, translucent navigation and utility controls, visible active states, responsive metrics and contained table scrolling. Dense forms and tables use solid surfaces. Plex fonts are used when installed locally, with existing system fallbacks. Unsupported prototype-only flows are deferred. Legacy attendance, payroll and outbox panels still contain Arabic copy in English mode.

- Verified `npm test` from `apps/web` using the lockfile. Final run passed 70 tests across five files. One earlier run under concurrent Chromium load timed out in the existing offline punch replay test during employee sign-out. The serial rerun passed.
- Verified `npm run typecheck` and `npm run build`. The build also verified five PWA artifacts in `dist/`.
- Chromium checked 844 viewport and surface combinations per version at 1440, 1024, 760, 390 and 320 px, in Arabic RTL and English LTR, with all four accent presets and light, dark, and system resolving to each. It reported zero page errors or page-level overflow and no inspected controls outside the viewport. Dense tables scroll within their wrappers. Reduced-transparency emulation on load confirmed an opaque surface without blur, and reduced-motion emulation shortened control transitions. The test covers the supported Chromium environment. Unsupported-blur fallback uses the default solid style.
- Chromium exercised invalid and successful login, logout, workspace navigation, directory and profile access, the accountant's read-only company settings, employee profile and kiosk scope, and protected HR masking on disconnect. The baseline and updated fixture previews both retained the HR lock after a browser online event. This leaves automatic HR reconnect unverified in Chromium. Existing automated tests cover guarded re-verification, pending queue replay and error handling. An independent review and an approved synthetic API/DB integration run remain outstanding.
- Local synthetic comparison screenshots and the fixture harness live under the checkout's ignored `.cache/preview-evidence/` directory. Representative comparisons cover desktop overview, mobile login and directory, workspace and role-specific views. Stitch auth was unavailable, so B3 comparison is still pending. The running local fixture preview is intended for `http://127.0.0.1:5177/`. Sign in with the synthetic account `admin` and the preview-only password `preview-only`.
- Reviewed the diff against `59d283e` and scoped the local commit to the four claimed presentation files and this record. The preview harness uses the existing injected fixture API outside tracked files. It does not enter the production build. No remote push, merge or deployment occurred.

Codex releases the write claim at handoff. The owner retains the branch and integration decision. The next authorized action is owner review of the local implementation and assignment of independent review. Integration remains blocked pending the Stitch comparison, reconnect verification and required review.
