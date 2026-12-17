# Current task registry — 2026-12-18

The coordinator allocates work and changes status. Read WORKFLOW.md and CONTRACT.md once per revision. Only execute an explicitly assigned task. No main write, merge, deployment, purchases, real employee data or secret handling.

| Task | Owner / recommended model | Delivery | State |
|---|---|---|---|
| V1-001 (#7) API | Codex Sol Light for F01; Medium only if needed | feat/v1-api-core, apps/api/ | Delivered dac782f48d4591dc6806490ff03392c2a93bf436; F01 pending |
| V1-002 (#8) PWA | Antigravity, Gemini 4 Hydrogen Medium if follow-up needed | feat/v1-pwa-shell, apps/web/ | Delivered e2e658c29889940266f388d36fad5641ec3291bc; awaiting review; do not rebuild |
| V1-003 (#9) QA | Gemini web | Private [QA document](https://docs.google.com/document/d/1oMvPcGlkUKyF3cd9zWEIkS2acPeGYDvnBDnKN5QjUdU/edit) | Plan delivered, not evidence of completed integration tests |
| V1-004 (#10) verification | Coordinator, automated tests first | Issue #10 | Pending integrated review |

## V1-001 F01 (only when assigned)
Enforce source/verification pairing: KIOSK → DEMO_PIN, PHONE → DEMO_QR. Reject both invalid pairings and test both; preserve role/tenant authorization and replay semantics. Rerun relevant tests and build, commit only apps/api/ and use the publication helper; no unrelated redesign. Report test evidence and SHA. Do not redesign prototype payroll month logic as part of this correction.

## V1-002
Existing implementation delivered; no new assignment. Preserve apps/web/TASK_PACKET.md (legacy snapshot); use this registry and CONTRACT.md going forward. Only review exact changes once; do not regenerate code to prove delivery.

## V1-004
Review exact changed commits, scope, test results and contract compatibility; verify API plus PWA against synthetic data, including duplicate offline replay, errors, roles and tenant boundaries. Record failures separately. Do not merge or deploy without new owner approval.
