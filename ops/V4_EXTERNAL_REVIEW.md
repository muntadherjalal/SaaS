# V4-000 consolidated external review dispositions — proposal r2
2026-12-20 Asia/Baghdad. Two user-provided external reviews both concluded Approve with required changes after source extracts were available; first/second findings below use coordinator-normalized labels, not independent test execution or proof of fixes. Separate internal review T01–T08 in V4_000_REVIEW.md retained. Baseline V2 f10100db2147843d7d5c9f1a5936267292056860; r1 coordination 18648fb50aeead58067a7f5ce1d636e9924cf6c6. Dispositions below proposed only, no implementation authorization.
| Finding | r2 disposition / decision |
|---|---|
| F01 untrusted event time | Accept risk only for synthetic slice; V5 candidate server time trust/corrections and policy tests before any real data/payroll. Do not alter V2 or guess thresholds. |
| F02 UUID/account mismatch | Accept; independent conceptual identity, defer auth binding migration and provisioning; digit-leading UUID limitation explicit. |
| F03 employee creation/lifecycle | Accept conditional staging: existing profiles/org first; owner gate for create with explicit initial pay, no hire date/transfer/termination or automatic account. Nominal preview only. |
| F04 CSRF-bound GET/context | Do not remove binding: cookie alone risks old-tab data exposure before UI discard. Simplify shared generation state, exact tuple and tests. |
| F05 O(N) lookup | Targeted new HR SQL; legacy optimization deferred. |
| F06 environment | Central constants; separate DB/port/cookie/origin/storage/cache. |
| F07 App.tsx complexity | Targeted extraction, shell/regressions gate before HR UI, no rewrite. |
| F08 login limits | Production hardening later; no assertion of single-IP global capacity exhaustion. Synthetic only. |
| F09 create replay | Conservative duplicate conflict/refetch reconciliation, no compare against mutable current row as idempotency proof. |
| F10 names | Normalized scoped uniqueness and collision precheck, no forced rename; preserve display names. |
| F11 audit | Actor+tenant FK, append-only app contract, optional reviewed DB guard, no tamper-proof claim. |
| F12 time | UTC preview labels; no local earned entitlement. |
| F13 cold SW | Fail-closed offline; no guarantee cold shell. |
| F14 UUID | Secure context, no insecure fallback. |
| N01 mandatory update/null/audit fields | Accepted, explicit required fields + six changed-field names on create. |
| N02 context/header/session | Accepted: malformed/absent/duplicate 400, valid mismatch 409; one generation state. |
| N03 route/auth order | Accepted: sibling HR plugin, authenticate once, invalid CSRF no touch, role before validation, no auto HEAD; behavior test rather than assumed option. |
| N04 sequence | Accepted: data/repository before routes, config/shell/regressions before HR screens. |
| N05 path/query guards | Accepted: including encoded separators/NUL, reserved me and query controls; test actual Fastify behavior. |
| N06 audit actor tenant / deterministic seed | Accepted: composite FK, no cascade, stable backfill/seed; future archival separately. |
| N07 cache and origin | Accepted: V4 origin, own cache only, cache write completion and scoped cleanup. |
| N08 UUID / lock / limits | Accepted deferred identity fix before provisioning; assess contention and production limits later. |
Owner approval required: contract r2 exact scope; employee-create internal gate; branch/department uniqueness using DB comparison; defer production timestamp and account redesign; no code until verified environment and separate task activation. No executable tests/reproduction by external reviewers claimed. No new code or changes to approved V1/V2/V3/main.
