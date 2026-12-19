# Dawam — proposed dependency roadmap
All eleven functional areas are core to the long-term product; sequencing is not deprioritization. The owner approved the product direction, not the numbered future releases or their implementation.

| Stage | Scope | State |
| --- | --- | --- |
| V1 | Synthetic foundation, attendance and payroll preview | Accepted |
| V2 | Authentication, tenant/session boundaries and integration | Accepted |
| V3 | Product specification, original identity, UX and validated design prototypes | Current, design only |
| V4 | Company setup, Core HR, extensible authorization and settings | Proposed |
| V5 | Scheduling, attendance and leave/request flows, policy primitives and verification feasibility | Proposed |
| V6 | Versioned policy evaluation, payroll and supporting finance | Proposed |
| V7 | Visual rule builder and controlled workflow automation | Proposed |
| V8 | Recruitment, performance and training | Proposed |
| V9 | Cross-module completeness, scaling and release readiness | Proposed |

Dependencies: company/people structure before broad HR flows; scheduling and policy primitives before advanced attendance and payroll; auditable data before financial approval and automation. Reports, localization, audit, security, accessibility and verification develop continuously, not only in V9. Production readiness, privacy obligations, jurisdiction-specific payroll requirements, operational resilience and deployment require separate gates. Early pilot releases may deliver a smaller approved vertical slice. No dates/costs/production promises.

Baseline: V1 and V2 accepted; V2-003 completed at f10100db2147843d7d5c9f1a5936267292056860, 54 automated tests and 19 runtime checks recorded. Preserve all existing evidence and branch heads. See [TASKS.md](TASKS.md).