# Dawam shared API contract
Source: approved issue #6. The coordinator alone revisions this file and records changes in the issue. No production authentication or real data.

## Shared API contract v0 (prototype only)
Transport: JSON, API prefix /api/v1, ISO UTC timestamps, integer whole IQD amounts for synthetic data only. Configure API base URL; no credentials in client. Local dev only, explicit synthetic demo mode. `X-Dawam-Demo-Actor` values: admin, accountant, employee-1, employee-2, kiosk. Map actors to seeded tenant/role on server; reject unknown actors; do not treat header as production authentication. Employee can clock/read own records; kiosk clocks selected same-branch employee and cannot view payroll; admin/accountant can read scoped reports and payroll but cannot replay other-tenant events. Use a second synthetic tenant in authorization tests.
- GET /health -> {status:"ok"}.
- GET /api/v1/demo/bootstrap -> {actor:{id,role,companyId,employeeId?},branch:{id,name},employees:[{id,displayName,companyId,branchId}]}; seed branch-1, employee-1 and employee-2. Filter fields and rows by actor. No real identities.
- POST /api/v1/attendance/events -> body {clientEventId,employeeId,kind:"IN"|"OUT",occurredAt,source:"KIOSK"|"PHONE",verification:"DEMO_PIN"|"DEMO_QR"}. Return {id,clientEventId,employeeId,kind,occurredAt,source,verification,status:"ACCEPTED"|"REVIEW",receivedAt}. Accepted means accepted into prototype record, not verified real presence. Validate tenant and role server-side, source actor, finite timestamp, sequencing; identical retry returns original event without duplication; changed payload with same tenant-scoped id returns 409; out-of-order/duplicate check-in or unmatched checkout flags REVIEW. Preserve raw event.
- GET /api/v1/attendance -> {events:[above]}; actor scope enforced.
- GET /api/v1/payroll/preview?employeeId=employee-1&month=2026-12 -> {employeeId,month,currency:"IQD",policy:"monthly"|"hourly",baseAmount,adjustmentsAmount,totalAmount,workedMinutes,warnings:[]}. Synthetic fixed monthly and hourly examples only. Count only accepted, paired events; no assumed deductions or compliance guarantees. Round explicitly; preserve trace. Kiosk denied payroll; employees own only; admins/accountants own tenant.
- Error JSON {error:{code,message}} with suitable 400/401/403/409. Only demo-compatible origin/local bind by default; no public deployment. If auth/storage/sync is simulated, label clearly and test real DB separately.
- Frontend can develop with clearly labeled local fixture mode or through the API; never silently substitute fixtures after a failed real API call.
Contract updates proposed in Issue, no unilateral breaking changes.

