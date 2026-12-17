# Current task registry — 2026-12-18

The coordinator allocates work and changes status. Read WORKFLOW.md and CONTRACT.md once per revision. Only execute an explicitly assigned task. No main write, merge, deployment, purchases, real employee data or secret handling.

| Task | Owner / recommended model | Delivery | State |
|---|---|---|---|
| V1-001 (#7) API | Codex Sol Light for F01; Medium only if needed | feat/v1-api-core, apps/api/ | Delivered 5afbe5fa39ff0f33a4ddb35bc32290ac5c9c06d9; F01 code and scope verified; PostgreSQL rerun pending |
| V1-002 (#8) PWA | Antigravity, Gemini 4 Hydrogen Medium if follow-up needed | feat/v1-pwa-shell, apps/web/ | Delivered e2e658c29889940266f388d36fad5641ec3291bc; F02 delivered 8b856c8dc71ec0c3d44b9e295079235604d1bac8; owner browser checks passed; test/build receipt pending |
| V1-003 (#9) QA | Gemini web | Private [QA document](https://docs.google.com/document/d/1oMvPcGlkUKyF3cd9zWEIkS2acPeGYDvnBDnKN5QjUdU/edit) | Plan delivered, not evidence of completed integration tests |
| V1-004 (#10) verification | Coordinator, automated tests first | Issue #10 | Pending integrated review |

## V1-001 F01 (completed; do not reassign)
Enforce source/verification pairing: KIOSK → DEMO_PIN, PHONE → DEMO_QR. Reject both invalid pairings and test both; preserve role/tenant authorization and replay semantics. Rerun relevant tests and build, commit only apps/api/ and use the publication helper; no unrelated redesign. Report test evidence and SHA. Do not redesign prototype payroll month logic as part of this correction.

Delivery receipt: verified remote head 5afbe5fa39ff0f33a4ddb35bc32290ac5c9c06d9; exactly two changed files in apps/api; both invalid pairings rejected and tested. Codex reports 9 passing tests, typecheck/build pass; PostgreSQL skipped (no demo URL). Coordinator inspected diff, did not independently rerun tests.

## V1-002
Existing implementation delivered. F02 confirmed during owner browser integration; assigned to Antigravity Gemini 4 Hydrogen Medium; owner confirmed two successful HTTP 200 responses and summary two synced after QR offline replay; final OUT displayed syncing in screenshot, so confirm via server read-only receipt. Scope: apps/web only. PunchCard initializes DEMO_PIN even for PHONE and allows incompatible verification; enforce PHONE→DEMO_QR and KIOSK→DEMO_PIN, including actor changes/remount and correct demo label/default. Prevent incompatible submissions before enqueue. Outbox must classify HTTP 400 invalid payload as terminal rejection (not repeatedly retried), preserve existing rejected event and immutable payload/id with clear Arabic error; no silent deletion or mutation, preserve 409 conflict and retry transient failures. Add real unit regression tests for both sources, valid offline replay and 400 no retry. Owner screenshots: online QR IN/OUT accepted; offline two PHONE/PIN entries retained locally then HTTP 400 on reconnect, repeated failed requests. Valid QR offline replay produced two successful HTTP responses; final persisted count/uniqueness verification pending. Old invalid entries now terminal rejected, retained with original IDs. Do not clear them. No main/merge/deploy. F02 delivered; do not reassign. No GitHub Issues API needed. Preserve all other behavior and TASK_PACKET.md. No duplicate implementation. Preserve apps/web/TASK_PACKET.md (legacy snapshot); use this registry and CONTRACT.md going forward. Only review exact changes once; do not regenerate code to prove delivery.

## V1-004
Windows ops bootstrap verified by owner. Next: run both existing apps locally, no new implementation or AI assignment. API uses 127.0.0.1:3001; web defaults to 3000 for API, so set VITE_API_BASE_URL=http://127.0.0.1:3001 before Vite. Use synthetic memory mode first (volatile), then separately verify PostgreSQL persistence and browser offline replay. Memory-mode integration observed; next check existing local PostgreSQL tools/services, no installation or paid resources without approval. No code change needed for the configurable port mismatch.
Review exact changed commits, scope, test results and contract compatibility; verify API plus PWA against synthetic data, including duplicate offline replay, errors, roles and tenant boundaries. Record failures separately. Do not merge or deploy without new owner approval.
