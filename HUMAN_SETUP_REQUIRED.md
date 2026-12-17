# Owner setup and approval gate

## Minimum one-time owner involvement

1. Approve the GitHub owner or organization, private repository creation or use of a specific existing private repository, and the sanitized file list for an initial push. Explicitly authorize that push. Keep the historical audit, production data, employee data and secrets out. Approve the permitted data class and which AI surfaces may receive it.
2. Complete required GitHub sign-in, organization approval and per-client consent for one pilot writer and one optional ChatGPT read-only connection. Select only this repository. Review the exact rights each app requests. Defer any integration whose scope is broader than authorized.
3. Approve the merge authority and private branch protection if the account supports it. If unavailable, approve an integrator-only write pilot or defer additional writers. Keep the new-spend limit at zero unless explicitly revised.

Approval can be recorded as one bounded decision for the pilot. The execution plan can then prepare the sanitized baseline and links, perform authorized setup steps and run checks. Account sign-in, installation consent, organization-admin decisions and actions the tools cannot perform stay with their authorized owner. The owner does not need to upload individual reports.

## Execution after approval

- Recheck local Git status under an authorized identity. Prepare an explicit allowlist commit from the reviewed baseline and repair references to excluded local-only files in the publishable docs. Verify the resulting tree and review changes before any transfer. Do not alter Git ownership protections.
- Confirm remote visibility before uploading. Attach only the approved remote and verify resulting scope and revocation paths. Leave paid features, Actions jobs, cloud runtimes, API keys and webhooks disabled or unused for the initial pilot.
- After the approved baseline push, run one synthetic Level 1 retrieval and one Level 2 Issue-to-PR handoff with owner-approved sandbox edits. Test scope, effective instructions, SHA, independent review, path release and denial of unapproved operations. Record sanitized results in the [integration report](PHASE_00_04_INTEGRATION_REPORT.md) before onboarding more clients.
- If approval is declined or access fails, retain the local foundation and record the blocker. See the [Phase 00.04 integration report](PHASE_00_04_INTEGRATION_REPORT.md) for the approved pilot's status. Level 3 requires its own feasibility, security, authentication and cost decision.

[Architecture and executive summary](INTEGRATION_ARCHITECTURE.md) · [Authentication and costs](AUTHENTICATION_AND_COST_MATRIX.md) · [Project memory](PROJECT_MEMORY.md)
