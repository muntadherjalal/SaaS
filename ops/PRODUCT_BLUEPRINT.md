# Dawam — product blueprint (V3-001)
Status: **Draft for owner design review**, not an implementation specification. Owner authorized publishing this draft and updating TASKS.md on ops/coordination only. Baseline: integration/v2-auth @ f10100db2147843d7d5c9f1a5936267292056860. Working brand name is provisional. See [Vision](PRODUCT_VISION.md), [Architecture](PRODUCT_ARCHITECTURE.md), [Design system](DESIGN_SYSTEM.md), [Roadmap](PRODUCT_ROADMAP.md) and [V3 plan](V3_PLAN.md). All examples are synthetic.

## 1. Product boundaries and information architecture
One multi-tenant HR platform, supporting finance, three specialized experiences. All eleven owner-selected capabilities are essential to the destination product. The initial design prototype is a representative slice, not all screens nor a production implementation. Adaptive Glass is the selected design direction; exact tokens, logo and final name remain proposed. Arabic/English RTL/LTR, Light/Dark/System, company branding and Basic/Advanced are requirements. Other languages are not selected. The future visual builder remains core to the eventual product.

### Workspace (desktop-first, responsive)
Proposed primary navigation groups shown only when entitled and authorized:
- Overview: dashboard, actionable reminders, scoped global search.
- People: directory, profiles, organization, lifecycle.
- Workforce: attendance, schedules, leave and requests.
- Payroll & Finance: payroll, supporting finance (separately permissioned).
- Talent: recruitment, performance, training.
- Reports: authorized saved reports, exports.
- Settings: company profile, modules, roles, policies, kiosk devices, automation, audit.
Use a collapsible sidebar with recognizable labels, breadcrumbs in detail views, and company/branch context where authorized. Alerts and actions should link directly to the relevant record. Search must respect the same scopes as page access. Basic mode prioritizes essential pages; advanced mode exposes more configuration without changing access. Suggested local labels may be revised after Arabic usability review.

### Employee (mobile-first, responsive)
Primary navigation: Home, Attendance, Requests, Profile; a Salary entry is available if authorized (e.g. in Home or a fifth navigation item). Schedule, leave balance, pay history and documents are accessible from their contextual sections. Never expose other staff's sensitive records. One clear contextual check-in/out action, no guesswork about server status.

### Kiosk (shared screen)
Single-purpose device experience: idle clock/connection, allowed verification, explicit check-in/out confirmation, clear result, automatic return to idle after a configurable safe interval. No salary, HR directory, free navigation, persistent personal data display or admin session reuse. Authorized setup/recovery is separate from employee use. Exact timeout, verification assurance and device provisioning need later approval.

## 2. Screen inventory
P = representative V3-002 visual prototype screen group (variants included). M = mapped for later design; essential in the eventual product, not currently implemented. IDs are stable design references, not API routes. All entries are conceptual unless explicitly stated in section 7.

| ID | Experience | Screen / purpose | Coverage |
|---|---|---|---|
| C01 | Shared | Sign-in, session state and language/theme | P |
| C02 | Shared | Authorized company/branch context selection | M |
| W01 | Workspace | Overview and action/alert summary | P |
| W02 | Workspace | Company onboarding wizard: review suggested template | P |
| W03 | Workspace | People directory with search/filter and allowed bulk actions | P |
| W04 | Workspace | Employee profile: personal/work/attendance/pay/documents tabs, scoped independently | P |
| W05 | Workspace | Add/edit employee and employment status | M |
| W06 | Workspace | Branches, departments, teams, positions and assignment history | M |
| W07 | Workspace | Employee documents, contract metadata and custom fields | M |
| W08 | Workspace | Attendance overview and review queue | P |
| W09 | Workspace | Attendance record detail: raw events, review reasons, correction request and audit | P |
| W10 | Workspace | Schedule calendar and shift assignment | M |
| W11 | Workspace | Workweeks, holidays, schedule templates and exceptions | M |
| W12 | Workspace | Leave requests, balance and approval inbox | P |
| W13 | Workspace | Leave types, accrual and approvals configuration | M |
| W14 | Workspace | Payroll run preview, period and employee breakdown | P |
| W15 | Workspace | Payroll adjustment, review, approval and payment status | M |
| W16 | Workspace | Employee salary policy and history, pay statements | M |
| W17 | Workspace | Supporting finance register: cash in/out, filters and balances | M |
| W18 | Workspace | Advances, custody, expenses and employee settlement detail | M |
| W19 | Workspace | Finance reporting/reconciliation and links to payroll | M |
| W20 | Workspace | Recruitment: jobs, candidates and pipeline | M |
| W21 | Workspace | Onboarding/offboarding checklists and approvals | M |
| W22 | Workspace | Performance cycles, goals and evaluations | M |
| W23 | Workspace | Training catalog, assignments and completion | M |
| W24 | Workspace | Reports hub with permissions, previews and exports | M |
| W25 | Workspace | Report configuration, filters and saved views | M |
| W26 | Workspace | Settings hub, company branding, locale, Basic/Advanced and modules | P |
| W27 | Workspace | Roles, permissions, scope inspector and preview | M |
| W28 | Workspace | Policy templates, effective dates, overrides and conflict preview | M |
| W29 | Workspace | Kiosk device configuration and health | M |
| W30 | Workspace | Workflow library, rule builder, test and activation review | M |
| W31 | Workspace | Audit/event history and authorized export | M |
| E01 | Employee | Home / current work state and clock action | P |
| E02 | Employee | Verification and confirmation/result (conceptual QR) | P |
| E03 | Employee | Own attendance, sync and record details | P |
| E04 | Employee | Own schedule and calendar | M |
| E05 | Employee | Requests: list, submit and status | P |
| E06 | Employee | Salary preview/history with authorized breakdown | P |
| E07 | Employee | Own profile, documents, settings | M |
| E08 | Employee | Assigned onboarding/training/performance tasks | M |
| K01 | Kiosk | Idle clock, device and connection state | P |
| K02 | Kiosk | PIN/QR conceptual verification and IN/OUT choice | P |
| K03 | Kiosk | Result: accepted, pending, review, rejected, safe reset | P |
| K04 | Kiosk | Restricted authorized setup/recovery | M |

Total: 45 screen groups, 18 P groups, 27 mapped groups. A group may have multiple states; count is not a file count or engineering estimate.

## 3. Capability traceability
| Owner-approved capability | Screen groups | Dependencies / design concerns |
|---|---|---|
| Employee management | W03–W07, E07, W21 | Tenant structure, identity, scoped data fields, lifecycle and audit |
| Advanced attendance | W08–W09, E01–E03, K01–K04 | Device/actor scope, time policy, idempotency, review/corrections |
| Payroll | W14–W16, E06 | Approved time data, effective-dated compensation and adjustments, privacy |
| Companies/branches/departments | W02, W06, W26, C02 | Tenant isolation, memberships and hierarchy |
| Permissions/settings | C01–C02, W26–W29, W31 | Deny by default, role/action/resource scope, audit |
| Scheduling/shifts | W10–W11, E04 | Organization, locale/timezone, schedule exceptions |
| Leave/requests | W12–W13, E05 | Employee status, policy, approval routing |
| Supporting finance | W17–W19, W14–W16 | Scoped cash/expense records, audit and settlement; not full ERP |
| Advanced reports | W24–W25, W01 | Authoritative module records, permissions and time periods |
| Visual rule builder | W28, W30–W31 | Versioned policies, allowlisted actions, validation and activation |
| Recruitment/performance/training | W20–W23, E08 | Lifecycle, access separation, reviews and personal data |

## 4. Role and scope model (proposal, not a new auth contract)
| Role template | People | Attendance | Payroll/finance | Requests/people lifecycle | Settings |
|---|---|---|---|---|---|
| Owner / tenant administrator | Tenant-scoped admin as granted | Manage as granted | Separately permissioned | Manage as granted | Tenant configuration and delegated access |
| HR | HR fields, assigned scope | Review/correction as granted | No financial access by default | HR workflows within assigned scope | Relevant HR policies if delegated |
| Manager | Team-limited necessary fields | Team review | No financial access by default | Team approvals only when assigned | Personal preferences; delegated scope only |
| Accountant | Minimum needed identity | Approved time inputs, read scope | Authorized prepare/review; approval separate | Finance-related requests if assigned | Finance policies only if delegated |
| Employee | Own permitted profile | Own capture/read | Own permitted pay records | Own requests/tasks | Personal settings |
| Kiosk device | Minimum branch-bound verification data | Capture only as authorized | None | None | No general access; restricted setup |

Roles are configurable templates, not fixed guarantees or a permission grant. Enforce server-side role + action + resource scope. Module visibility, entitlement, and permission are distinct. No tenant administrator access outside their tenant; cross-tenant switching requires validated memberships and clear context; default deny. Financial approvals, salary viewing, salary edits and payout authorization are separate actions. The rule engine cannot elevate permissions. Actual V2 roles are admin, accountant, employee and kiosk only; future additions require separate auth design and approval.

## 5. Primary journeys (future experience)
- J01 Setup: authorized company creation (future) → language/timezone/currency → company size/activity/branches → recommended modules and policy presets → editable review → confirm → Workspace. Mandatory identity/security settings cannot be disabled. No automatic policy activation without review. Test a six-person single-branch company and a synthetic 150-person multi-branch company; both can customize. Save/resume is a future proposal.
- J02 People: directory → add/select person → profile → employment, schedule and role assignments → audit. Limit sensitive tabs by permission; validation and explicit errors. Employee self-service edits are scoped or submitted for approval, not automatically applied to protected fields.
- J03 Employee attendance: Home → verify permitted method → choose or confirm IN/OUT → submit → show server outcome or local pending queue → own history. Pending is not accepted; REVIEW is not verified presence. Never silently retry with a different event ID or another identity.
- J04 Kiosk: idle → identify/verify → explicit IN/OUT confirmation → result → safe reset. Failure must not leak identities or offer privileged access. On device network/session failure show availability clearly, no bypass of V2 restrictions; offline support only when explicitly approved for a future device policy.
- J05 Attendance review: overview → exception detail (raw event retained) → proposed correction/reason → authorization/approval → traceable revised view. No silent mutation or deletion of original records. Actual correction support is not implemented.
- J06 Leave: employee submits → reviewer sees allowed requests → approve/reject with reason → update status and balance after authorized validation. Display conflict with schedule/insufficient balance; no assumed labor law.
- J07 Payroll: select period and population → preview inputs and versioned rules → warnings/unpaired records → authorized review/adjustment → approve separately → record payment/statement. Preview is not payment or legal payroll assurance. Show currency, period/timezone, computed breakdown and source records; no automatic financial action.
- J08 Finance: authorized user creates supporting record → review category, amount, currency, evidence and employee linkage → approval when configured → append traceable entry/reversal → report and reconcile. No full accounting, tax or banking integration promise. Avoid double counting advances linked to payroll.
- J09 Talent: job/candidate → hire and onboarding → employment profile → performance/training tasks → offboarding and review of obligations. Keep candidate, evaluation and sensitive data scoped; lifecycle cannot silently grant access.
- J10 Automation: select trigger → conditions → scope → allowed actions/approval → validate and preview synthetic impact → explicit activation by authorized role → audit results. No arbitrary code or uncontrolled external effects. Detailed implementation is future.
- J11 Reporting: choose data and scope → date/locale filters → preview → export when authorized. No unauthorized rows/fields in summaries or exports; distinguish totals, currency and reporting period.

## 6. Cross-cutting states, localization and settings
| State | User-visible behavior to design |
|---|---|
| Loading | Stable context; no stale content from another actor |
| Empty | Explain absence and permitted next action |
| Invalid input | Identify field and reason; preserve safe entered values |
| Forbidden | Explain access boundary without exposing restricted data |
| Expired/unknown session | Lock protected UI; require current authorization |
| Offline cold start | Fail closed for protected content under current V2 |
| Offline during verified session | Indicate connection loss; only authorized immutable queue operations; no claim of fresh server verification |
| Pending sync | Distinguish a local event from accepted server receipt, show retry/status without duplicating |
| Accepted / REVIEW / rejected / conflict | Distinct label and icon; preserve original and provide scoped explanation |
| Offline logout | Lock UI; server revocation unconfirmed until completion online |
| Disabled module | Hide inappropriate navigation; retain historical records and define authorized access separately |
| Confirmation | Clear before/after impact and scoped authorization for sensitive changes |

Use stable language keys and logical layout direction; avoid truncating Arabic or mirrored numerals incorrectly. Validate long translations, mixed-direction IDs/amounts and explicit currency/time-zone display. One locale setting for each user with tenant defaults; no conflation with jurisdiction-specific rules. Light/Dark/System; company accent is validated against contrast and never replaces semantic states. Keyboard, visible focus, meaningful labels, reduced motion, glass fallback, touch targets on kiosk, responsive tables and no color-only statuses are design requirements to test.

Basic settings: company profile/locale, optional modules, workweek, default schedules and allowed methods, straightforward role presets. Advanced: scoped policies, custom fields, schedule and approval exceptions, role/resource permissions, report configuration and rule library. Proposed future precedence: employee-specific approved exception over scoped policy over tenant default, with explicit resolution when branch/department overlap; no hard-coded order for unresolved overlaps. Effective dates, preview, conflict detection, audit and history are mandatory design concerns; no policy is enabled silently. Future country-specific constraints cannot be overridden by company preference where applicable.

## 7. Current versus future
V2 evidence: authentication/session/CSRF, tenant/actor boundaries, synthetic IN/OUT and replay, constrained offline outbox and logout, synthetic payroll preview; 54 automated tests and 19 runtime checks at the exact baseline. PIN/QR simulate verification; current local HTTP prototype is not production-ready. V3 screen inventory and flows are proposed UX, not a feature audit or changed API. No claim of functioning company onboarding, employee CRUD, attendance editing, real PIN/QR, leave, payroll runs, finance, reporting or automation today. Preserve V1/V2 and their contracts.

## 8. Design prototype plan and acceptance
V3-002 should use the 18 P groups, grouped into four review journeys instead of separately generating every screen: (A) sign-in/onboarding/settings; (B) Workspace overview/people/attendance/leave/pay; (C) employee home/verification/attendance/requests/pay; (D) kiosk idle/verification/result. Use consistent synthetic dataset and stable IDs. One visual direction and shared components, not multiple redundant implementations. Mock interactions only after explicit executable prototype permission. A representative light/dark and Arabic/English comparison plus responsive desktop/mobile/kiosk is required, not a claim that every state has been rendered already.

Design walkthrough scenarios:
1. Six-person owner configures modules with explicit review and uses overview without enterprise clutter.
2. HR finds a person, identifies permitted versus hidden tabs and reviews an attendance exception.
3. Employee sees own attendance and request/pay only as permitted; pending, rejected and accepted are distinguishable.
4. Kiosk user completes simulated capture and sees safe reset; no sensitive data disclosure.
5. Reviewer spots a payroll preview warning and cannot mistake preview for payment.
6. Compare Arabic/English, light/dark/system and company accent; preserve terminology and layout readability.
7. Network loss, expired session and offline logout communicate correct existing boundaries.
8. All 11 scope areas remain traceable; mapped-only areas are not promised in prototype.

V3-001 acceptance: all 11 capabilities traced; three experiences, stable navigation/screen IDs, roles/scopes, onboarding, eleven journeys, module dependencies and exception states documented. Self-reviewed for consistency with approved direction; not independent security or UX verification. Open matters before implementation: final role grant matrix and policy conflict resolution; verification methods/device enrollment; finance/payroll approval model and country regulations; executable prototype authorization; brand name/logo and exact design tokens. These are deliberately deferred; no unresolved critical ambiguity for reviewing the conceptual prototype slice. Owner reviews blueprint and explicitly approves V3-002 fidelity and scope; do not start product code or external model assignments from this record.
