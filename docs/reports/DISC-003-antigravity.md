# DISC-003 — Independent architecture analysis (Antigravity)

| Field | Value |
| --- | --- |
| Task ID | DISC-003 |
| Role | Principal Architecture Agent (Google Antigravity), read-only analysis |
| Repository | `muntadherjalal/SaaS` |
| Baseline SHA | `d67622b60f81ddd1981ed261c7bcfd2a396885f1` (`main` and `origin/main`, "Initial project foundation") |
| Analysis date | 2026-12-18 |
| Publication | Report-only, approved by the project owner. Published on branch `reports/disc-003-antigravity`. |
| Review status | Not independently reviewed. This report is input for owner decisions, not an approved decision. |

Labels follow [AGENTS.md](../../AGENTS.md): **[Fact]** observed evidence, **[Assumption]** unconfirmed hypothesis, **[Proposal]** recommendation awaiting approval, **[Unknown]** not yet determinable.

## 1. Scope and method

- Read the approved records: [AGENTS.md](../../AGENTS.md), [PROJECT_MEMORY.md](../../PROJECT_MEMORY.md), [AI_CAPABILITY_MATRIX.md](../../AI_CAPABILITY_MATRIX.md), [INTEGRATION_ARCHITECTURE.md](../../INTEGRATION_ARCHITECTURE.md) and [AGENT_COLLABORATION_PROTOCOL.md](../../AGENT_COLLABORATION_PROTOCOL.md). Also read the other tracked baseline files for context.
- Did not open the git-ignored local-only reports (`ENVIRONMENT_AUDIT_REPORT.md`, `FOUNDATION_REPORT.md`, `CAPABILITY_VERIFICATION.md`).
- No dependencies installed, no credentials extracted, and nothing changed on `main`. GitHub issue #4 was not read; the owner approved publishing without it.
- Evidence methods: `git rev-parse`, `git status`, `git log`, `git ls-files`, `git ls-remote`, plus an unauthenticated public GitHub API request for repository metadata.

## 2. Baseline evidence

| Check | Observation |
| --- | --- |
| Revision | **[Fact]** Local `HEAD`, `origin/main` and remote `HEAD` all point to `d67622b`. One commit. Clean working tree when analyzed. |
| Tracked tree | **[Fact]** The 15 tracked files exactly match the SAFE_TO_UPLOAD allowlist in the [integration report](../../PHASE_00_04_INTEGRATION_REPORT.md). The local-only files are ignored and not committed. |
| Visibility | **[Fact]** The unauthenticated public API returns HTTP 404, while authenticated `git ls-remote` succeeds. So the repository is not publicly visible. |
| Repository name | **[Fact]** The remote is `muntadherjalal/SaaS`. Decision D-006 authorized a repository named `saas-platform`. The deviation isn't recorded. |
| Commit identity | **[Fact]** The baseline commit's author name field holds an email address. The integration report asked for the commit identity to be reviewed before committing. |
| Instruction loading | **[Fact]** An Antigravity session loaded `AGENTS.md` through `GEMINI.md` (`@./AGENTS.md`). [AI_CAPABILITY_MATRIX.md](../../AI_CAPABILITY_MATRIX.md) still lists Antigravity discovery as untested. |
| Remote branches at publication | **[Fact]** `reports/disc-003-antigravity` and `reports/disc-004-codex` existed at `d67622b`. |

## 3. Governance findings

| ID | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| G-1 | High | DISC-003 isn't in the task registry. DISC-001 (authorize discovery) is Planned and awaiting human direction; DISC-002 doesn't exist. This task has no registered owner, scope, path claim or acceptance criteria in the repository. | [PROJECT_MEMORY.md task registry](../../PROJECT_MEMORY.md#task-registry) |
| G-2 | High | The durable records contradict the observed state. They say live integration is blocked by Git ownership (R-01), INT-004 is Blocked, and no remote or commit exists. The commit exists, was pushed, and Git works. A contributor resuming from the repository alone would be misled. | PROJECT_MEMORY current state, roadmap, R-01, INT-004; integration report status |
| G-3 | High | The product name "Dawam" and the offline-first requirement appear in no approved record. H-02 lists product name, users, problem and constraints as TBD. | [HUMAN_DECISIONS_REQUIRED.md](../../HUMAN_DECISIONS_REQUIRED.md) |
| G-4 | Medium | H-01 (decision owner) and H-03 (which data classes may go to which AI services) remain TBD. If the product handles employee data, H-03 blocks discovery: employee data is currently out of scope. | Integration report, OWNER_APPROVAL_REQUIRED row |
| G-5 | Medium | The repository name doesn't match D-006, and branch protection or merge controls aren't recorded. Whether protected `main` is available on this plan is still unknown. | D-006; [INTEGRATION_ARCHITECTURE.md Level 1](../../INTEGRATION_ARCHITECTURE.md#level-1--shared-repository) |
| G-6 | Low | The ChatGPT access test and the drafted baseline review Issue still show the base SHA as pending. | Integration report |
| G-7 | Medium | The project has about 15 governance documents and no validated product facts. The main risk is now process overhead and stale records, not missing controls. | Repository inventory |

**[Proposal]** Before any implementation task, reconcile the records:

- close or re-state INT-004 and R-01
- record the actual repository name, or rename it
- register DISC-003 (and any parallel discovery tasks) in the registry
- record "Dawam" and the offline-first requirement as owner decisions or as explicit hypotheses
- freeze further governance changes until discovery produces its first artifact.

## 4. Product hypothesis

- **[Assumption]** "Dawam" (دوام) usually means working hours, attendance or shift presence in Arabic. The product is likely workforce attendance, time and shift management, possibly with leave and payroll inputs.
- **[Assumption]** The first market may be Iraq or the wider Middle East, where unreliable connectivity and power would explain an offline-first requirement.
- **[Unknown]** The users (field workers, factory, retail branches, offices) and their devices. These drive the client platform, the verification method and how long devices stay offline.

Every recommendation below that depends on this hypothesis needs to be revisited once the owner confirms the domain.

## 5. Challenging the offline-first assumption

Offline-first is the most expensive constraint to adopt early. It affects data modeling, identity, security, testing and support. Typical cost drivers:

- a sync engine
- conflict policy for every entity type
- local encryption
- clock trust
- schema migrations on devices
- support for devices that stay offline for long periods.

Questions to answer in discovery:

1. Which operations must work offline? Recording attendance and viewing your own schedule is very different from approving leave, editing rosters or reporting.
2. How long are outages, measured rather than guessed? Minutes call for a resilient online app with a retry queue. Days call for true local-first.
3. Which devices: personal phones, shared kiosks or tablets, or fixed biometric terminals (which often have their own offline store)?
4. What does a wrong offline record cost? For attendance it affects payroll, so offline records must be tamper-evident, not just eventually consistent.

**[Proposal]** Tiered offline scope, to confirm with the owner:

| Tier | Example operations | Behavior |
| --- | --- | --- |
| T0 Offline-required | Clock in/out, breaks, cached own schedule, cached identity | Append-only local log, sync later |
| T1 Offline-tolerant | Leave request drafts, notes | Queued intents, server validates on sync |
| T2 Online-only | Administration, roster publishing, approvals, payroll export, reports, user management | Blocked offline with a clear message |

## 6. Architecture alternatives

[AGENTS.md](../../AGENTS.md) requires explicit approval for stack selection. This section compares architectural shapes, not specific products.

### 6.1 Client and offline approaches

| Option | Strengths | Weaknesses | Fit |
| --- | --- | --- | --- |
| A. Progressive web app with IndexedDB and a custom outbox sync | One codebase, no app store, cheap to distribute | Mobile browser storage eviction and background-sync limits, weak device attestation, GPS and biometric limits | Good for T1 and admin; weak for trusted T0 attendance |
| B. Native or cross-platform mobile app with SQLite and a sync layer | Durable storage, OS integrity attestation, background sync, reliable GPS and camera | App-store overhead, two build pipelines | Strong for T0 on employee devices |
| C. Managed relational-to-SQLite sync service | Proven sync and partial replication | Vendor and cost dependency, tenancy-rule complexity | Worth a spike, with a lock-in review |
| D. CRDT document sync | Strong for collaborative editing | Overkill: attendance events are append-only facts, not co-edited documents | Not recommended for the core |
| E. Vendor document database with built-in offline persistence | Fast to start | Hard to enforce tenant isolation and complex rules, heavy lock-in, data residency limits | Not recommended for global B2B SaaS |
| F. Kiosk or biometric-terminal integration | Matches a common workplace pattern | Device protocols vary by vendor | Likely needed regardless; treat as an integration boundary |

**[Proposal]** Target shape:

- a modular monolith backend with a relational database as the system of record
- a mobile client (B) for offline attendance capture
- an online-only web administration console
- a device integration adapter (F) behind a stable ingestion API.

Microservices would add operational cost now with no matching benefit.

### 6.2 Sync model

- **[Proposal]** Model attendance as immutable, append-only events (punch, correction request, approval) rather than mutable rows. Corrections become new events with an audit trail.
- Generate time-ordered unique IDs on the client and attach an idempotency key to every operation, so replay after reconnection is safe.
- The server is authoritative for derived values: worked hours, overtime, lateness and payroll exports are recalculated on the server and never trusted from the client.
- Set a conflict policy per entity, recorded in an ADR:
  - events: append and deduplicate
  - reference data (schedules, policies): server wins, pushed down to devices
  - drafts: last writer wins, with user review.
- Version the sync protocol explicitly and support at least one previous client version. Devices offline for weeks will return running old app versions.

### 6.3 Multi-tenancy

- **[Proposal]** Start with a shared database, a tenant identifier on every row, and database-enforced row-level isolation. Keep a documented path to a dedicated database per tenant for enterprise or data-residency customers.
- Add automated tests that prove cross-tenant isolation from the first implementation task.
- **[Unknown]** The tenant hierarchy (company, branch, department, team), and whether one person can belong to several tenants, for example contractors.

## 7. Technical requirement candidates

| Area | Candidates | Rationale |
| --- | --- | --- |
| Time and calendars | Per-site time zones, shifts that cross midnight, Friday/Saturday weekends, reduced Ramadan hours, regional public holidays, optional Hijri display | **[Assumption]** Core for the likely first market, not edge cases |
| Localization | First-class Arabic right-to-left, English, possibly Kurdish; bidirectional text in reports and exports | Retrofitting right-to-left support is expensive |
| Attendance trust | Geofence, Wi-Fi or beacon, selfie, biometric terminal, supervisor attestation | Drives device, privacy and legal design |
| Trusted time offline | Record device wall clock, monotonic uptime and last server time offset; flag anomalies on sync | Device clocks are easy to change while offline |
| Payroll and HR integration | Export formats, target systems, cut-off timing | Defines how much correctness matters |
| Audit | Immutable who/what/when for every correction and approval | Labor disputes and compliance |
| Data residency and retention | Storage location, retention periods, legal hold, deletion | Required for global commercialization |
| Low-end devices | Inexpensive Android phones, poor networks, small storage | Affects bundle size and local data budget |
| Non-functional targets | Sync latency, maximum offline duration, maximum queued events per device, RPO/RTO, uptime | **[Unknown]** None are defined |

## 8. Scalability analysis

- Load is bursty. Shift starts create sharp clock-in peaks, and reconnection storms follow power or network restoration across a site or city. **[Proposal]** Use batched sync, jittered exponential backoff, rate limits per device and tenant, and queue-backed ingestion that acknowledges quickly and processes asynchronously.
- Keep a separate read model or analytics store for dashboards and reports so reporting can't hurt ingestion.
- Event volume is roughly employees × punches × days. Partition event storage by time and tenant early and define archival policy.
- Use partial replication: devices download only their own user, site and time window. This also limits what a lost device exposes.
- Set per-tenant quotas and fair scheduling for background jobs such as payroll calculation and exports.
- **[Assumption]** Early scale is modest (one initial company). Design for horizontal growth without building for it ahead of evidence.

## 9. Security analysis

### 9.1 Offline attendance threats

| Threat | Control proposals |
| --- | --- |
| Clock manipulation offline | Capture the monotonic clock and server offset, anomaly flags, server-side recalculation, supervisor review queue |
| Location spoofing | OS integrity attestation, mock-location detection, combined signals, risk scoring rather than hard blocking |
| Buddy punching | Device binding per user, optional selfie or biometric verification subject to privacy review |
| Replayed or forged sync payloads | Requests signed with device keys, idempotency keys, server-side sequence checks |
| Lost or stolen device | Encrypted local database, short-lived cached credentials with offline grace limits, remote revocation and wipe on next contact, minimal local data |
| Stale permissions offline | Cache permissions with an expiry, require connectivity for T2 actions, revalidate on reconnect |

### 9.2 Platform baseline decisions still open

- **Identity:** a standards-based OIDC provider, MFA for administrators, enterprise SSO later. Build-vs-buy decision required.
- **Authorization:** role- and scope-based access by organizational unit. Model it before building screens.
- **Biometric and photo data:** **[Proposal]** avoid storing biometric templates centrally without legal review. Prefer terminals that keep templates on the device.
- **Legal:** **[Unknown]** applicable data protection and labor-record rules in the first and future markets. Needs qualified review before collecting employee data.
- **Supply chain:** the repository has no CI, secret scanning, dependency policy, `SECURITY.md` or code-ownership rules. Add them when implementation is authorized, following the Actions constraints in [INTEGRATION_ARCHITECTURE.md](../../INTEGRATION_ARCHITECTURE.md#level-2--asynchronous-collaboration).
- **AI data boundary:** decide H-03 before any real employee or company data reaches an AI client, including during discovery.

## 10. Technical and delivery risks

| ID | Risk | Likelihood / impact | Response |
| --- | --- | --- | --- |
| DR-1 | Offline scope grows into "everything offline" | High / High | Approve tiered offline scope as a requirement |
| DR-2 | Stack chosen before the problem is validated | Medium / High | Gate stack ADRs behind discovery exit evidence |
| DR-3 | Sync correctness defects discovered late | High / High | Time-boxed sync spike with fault injection: airplane mode, clock skew, duplicate replay, schema upgrade while offline |
| DR-4 | Stale governance records mislead contributors | Already occurring / Medium | Reconcile records (G-2); require a state update at every handoff |
| DR-5 | Single human bottleneck for approvals, merges and consent | High / Medium | Delegate bounded authority per task class in the decision log |
| DR-6 | Concurrent agent writes collide | Medium / Medium | Keep the single-writer rule; add CI checks before enabling multiple writers |
| DR-7 | No independent review of the bootstrap baseline yet | Fact / Medium | Commission the drafted baseline review against `d67622b` |
| DR-8 | Privacy or legal exposure from employee, location and biometric data | Medium / High | Legal and privacy review as a discovery deliverable |
| DR-9 | Outdated mobile clients and schema drift | High (offline) / Medium | Versioned protocol, previous-version support, forced-upgrade path |
| DR-10 | Local storage headroom (R-04) limits toolchain setup | Unknown / Low–Medium | Recheck before any runtime installation |

## 11. Unresolved decisions, in order

1. Close the governance gaps: register DISC-003, reconcile INT-004 and R-01, record the repository-name deviation, and name the decision owner (H-01).
2. Authorize discovery (DISC-001, H-02): stakeholders, sources and the data classes allowed for AI services (H-03).
3. Confirm the product identity: whether "Dawam" is attendance and workforce management, who the users are, and what devices they use.
4. Validate the offline requirement: measured outage profile, offline tiers and maximum offline duration.
5. Decide the attendance trust model: allowed verification signals, and the privacy and legal stance on biometrics, location and photos.
6. Set non-functional targets: scale, RPO/RTO, uptime, latency and data residency.
7. After items 1–6, an ADR set covering:
   - client platform
   - sync approach and conflict policy
   - tenancy model
   - identity provider
   - backend language and framework
   - hosting and region
   - observability
   - CI/CD and supply-chain controls.
8. Budget and evaluation criteria (H-06). The zero-spend rule must be revised before any hosted runtime, app-store account or managed sync service.

## 12. Recommended next actions

1. Don't start implementation. Discovery isn't authorized and the product identity isn't recorded.
2. Reconcile the durable records so the repository reflects its actual state.
3. Treat offline-first as a validated, tiered requirement rather than a blanket principle. Expect a narrow offline core of append-only attendance events.
4. Favor proven architecture:
   - a modular monolith on a relational system of record with database-enforced tenant isolation
   - append-only events with idempotent sync and server-side derived calculations
   - a mobile client for trusted offline capture, an online-only web console, and device integration behind an adapter.
5. Once authorized, run two time-boxed spikes and record their results as ADR inputs, not production code:
   - an offline sync spike with fault injection
   - a clock and location integrity spike.
6. Treat employee and biometric data as the top security and legal concern. Settle H-03 and obtain legal review before handling real data.
7. Commission the independent baseline review drafted in the [integration report](../../PHASE_00_04_INTEGRATION_REPORT.md), pinned to `d67622b`.

## 13. Residual unknowns and handoff

- **Unknowns:** product domain, users, market jurisdiction, connectivity data, scale targets and budget. All architecture recommendations depend on resolving them.
- **Path ownership:** this task claimed only `docs/reports/DISC-003-antigravity.md` on `reports/disc-003-antigravity`. The claim is released on publication.
- **Next authorized action:** the owner decides whether to register DISC-003 or record this report under DISC-001, answers H-01 to H-03, and commissions an independent review of this report if it is to inform decisions.
