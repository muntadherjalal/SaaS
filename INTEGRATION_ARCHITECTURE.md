# Shared workspace and AI interoperability

## Executive summary

Use one owner-approved private GitHub repository as the shared workspace. Keep durable project memory in Git and use GitHub Issues and Pull Requests for task assignment, review and handoff. After setup, contributors retrieve task links and file revisions directly. ChatGPT's standard GitHub integration serves as a read-only participant. Owner intervention remains necessary for access grants, approval gates and merges. Starting a client session may still require human initiation. Cross-vendor background dispatch requires a separate decision.

Phase 00.03 delivers the design and ends at the approval gate. No external resource, connection, grant, push or orchestration was created. The proposed pilot uses sanitized documentation, existing tools and zero authorized incremental spend.

## Level 1 — Shared repository

- Keep `main` canonical with [AGENTS.md](AGENTS.md) for governance and [project memory](PROJECT_MEMORY.md) for durable state. Plain Git and Markdown preserve portability. The historical environment audit stays out of the initial remote baseline pending explicit clearance. Update baseline references to it so a clean remote clone has no broken links.
- Local coding clients operate in scoped checkouts. Cloud Codex may work against the approved repository after a separate feature and access check. ChatGPT may retrieve published repository context using the built-in connector. Assign branch-specific review to a client that can retrieve the exact SHA if connector search cannot prove branch or revision.
- Start with one writable local client and one read-only retrieval path. Expand client enrollment only as needed. Verify private visibility, trust boundaries and repeatable retrieval before scaling.
- Use protected `main` when available on the chosen private-repository plan. If unavailable, reserve remote write credentials to the integrator and keep other remote access read-only. Defer collaborative writers that need enforced main protection pending an approved control. In particular, a Contents-write GitHub permission alone is not branch-scoped. [GitHub protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)

## Level 2 — Asynchronous collaboration

- Issues own assignment, writable-path claims, scope and status. Branches isolate changes. PRs own diffs, review and verification of an exact revision. Merge durable decisions and state into Git. [Collaboration protocol](AGENT_COLLABORATION_PROTOCOL.md)
- A read-only AI can produce analysis in its own session. If its surface cannot publish the result through an approved channel, route actionable reviews to a write-capable, separately authorized repository client. Two connected clients do not automatically read each other's chats or start each other.
- Optional later Actions checks may validate links and required PR metadata. Use an approved hosted runner, read-only job tokens, no secrets or model calls, pinned actions, short timeouts and controlled artifact retention. Treat event fields as data and avoid privileged workflows that execute untrusted PR code. Leave Actions workflows uncreated at this gate. [GitHub workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax) · [GitHub PR security guidance](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)
- Keep a single writer per path, including project memory, and cap local execution at one model client at a time for the pilot. Fetch once per task start or handoff, avoid background polling and use read-only reviews without extra checkouts when possible.

## Level 3 — Automated orchestration investigation

| Route | Feasibility and decision |
| --- | --- |
| GitHub events plus a bounded worker driving official CLI or SDK interfaces | Documented components exist. A future worker could consume a trusted readiness signal and record a proposed result against a pinned SHA. Auth, supported unattended use, sandboxing, platform limits, retry semantics and real recurring cost remain untested. |
| MCP | Provides interfaces for a host to access tools and data. Use a read-only repository toolset if a future client lacks adequate retrieval. Individual transports, auth and tool support vary. MCP alone supplies neither the task queue nor reliable cross-agent dispatch. |
| Direct agent messaging | A2A specifies discovery and task exchange between implementations. No common supported endpoint, identity or delivery contract was verified across these five user-facing products. Defer adapters and custom services. |
| Vendor-specific event triggers | Eligible ChatGPT Work GitHub PR-triggered tasks are documented. Verify account eligibility, delivery and publishing capabilities before treating this as a handoff mechanism. Retain Issues/PRs as the durable record. |

[Model Context Protocol architecture](https://modelcontextprotocol.io/docs/learn/architecture) · [A2A specification](https://a2a-protocol.org/v0.2.3/specification/) · [ChatGPT GitHub event triggers](https://help.openai.com/en/articles/11145903-connecting-github-to-chatgpt)

Before any Level 3 implementation, verify narrowly scoped service identity and revocation, allowed data flows, approval enforcement, and documented unattended authentication. Verify cost and caps with an expressly authorized synthetic test or equivalent account evidence. Require one active worker per task, idempotency keyed by repository/task/approved SHA/action, bounded retries and timeout, auditable actor and outcomes, explicit cancellation, and human approval for writes beyond the approved branch or repository scope. Stop on duplicate, stale or unauthorized events. Keep event payloads untrusted and workflow changes owner-reviewed. Approve the security and cost evidence before deploying an execution path.

See the [client capability matrix](AI_CAPABILITY_MATRIX.md), [authentication and costs](AUTHENTICATION_AND_COST_MATRIX.md) and [owner setup](HUMAN_SETUP_REQUIRED.md).
