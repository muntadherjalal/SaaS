# Dawam — product architecture (conceptual)
Approved direction: one Smart Adaptive Platform, three experiences, modular tenant settings. The following information architecture is proposed for design review, not an approved technical specification.

## Experiences and key journeys
| Experience | Users | Proposed journeys |
| --- | --- | --- |
| Workspace | Owners, managers, HR, accountants and delegated roles | Company setup; overview; employee lifecycle; attendance review; shift planning; leave approval; payroll review; supporting financial records; reporting; configurable administration |
| Employee | Employees with authorized personal access | Home/status; own attendance and schedule; own salary and documents where enabled; requests and approvals status; settings/profile |
| Kiosk | Shared device, limited branch scope | Identify/verify, check in/out, explicit result and sync status; return to safe idle. No payroll or employee directory leakage. |

## Eventual core capabilities: all eleven owner-approved
1. Employee management (people profiles, employment records, documents).
2. Advanced attendance (capture, review exceptions, correction trail).
3. Payroll (policies, previews, adjustments, approval, payment records).
4. Companies, branches, departments (tenant structure and assignments).
5. Permissions and settings (scoped roles, delegated permissions, configuration).
6. Scheduling and shifts (calendars, work schedules, exceptions).
7. Leave and requests (balances, submissions, approval routes).
8. Supporting finance (advances, custody, expenses/income, cash register and employee financial records; boundaries versus accounting to be specified).
9. Advanced reports (filtering, export, scoped analytics).
10. Visual rule builder (triggers, conditions, approvals and allowlisted actions).
11. Recruitment, performance and training (employee lifecycle, including onboarding/offboarding as proposed journeys).

## Cross-cutting core
Identity, tenant isolation, scoped authorization, effective-dated policies, audit, localization, theme tokens and sync. Separate tenant entitlements/module visibility, user permissions and individual preferences; hiding a screen does not authorize an API. A disabled module must preserve historical data. Configuration presets are advisory, never a bypass for validation. Define policy precedence explicitly and preview changes; retain policy versions used by past calculations.

## Adaptive experience
Onboarding proposes settings based on company profile, then lets the authorized person review and confirm. Basic defaults for everyday tasks; Advanced exposes relevant exceptions and rule settings progressively. No arbitrary code execution in the future visual rule builder. Future automation must support preview, validation, audit, permission checks and controlled activation; detailed security and compliance design is deferred.

## Key states the designs must address
Loading, empty, error, forbidden, expired session, offline, pending sync, server accepted, review/rejected; never present pending or synthetic verification as verified presence. Kiosk is device-scoped. Current V2 offline restrictions remain; no claim of cold-start offline authentication. Employee data and financial records require least privilege. Locale includes text direction, time zone, currency and calendar conventions; no assumptions about payroll regulations.

## Technical boundary
Reuse approved V2 baseline integration/v2-auth at f10100db2147843d7d5c9f1a5936267292056860. Current React/TypeScript/Vite PWA, Fastify/Node, PostgreSQL and IndexedDB outbox are verified for synthetic scope. This conceptual design does not change the API, stack, data model, security contract, or runtime behavior. PIN/QR are currently simulated. Production and other verification methods remain future design decisions.

See [V3 plan](V3_PLAN.md) for design scope and acceptance.