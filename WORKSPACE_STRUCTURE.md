# Workspace structure

Phase 00.02 uses root-level Markdown so a new contributor can onboard with a single directory listing.

| Record | Purpose |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Canonical instructions, collaboration workflow and Definition of Done |
| [PROJECT_MEMORY.md](PROJECT_MEMORY.md) | Vision, state, roadmap, decisions, risks, tasks, reviews and handoff protocols |
| `FOUNDATION_REPORT.md` (local only) | Phase scope, workspace validation and host-specific evidence |
| [AI_CAPABILITY_MATRIX.md](AI_CAPABILITY_MATRIX.md) | Client mechanisms and verification status |
| [HUMAN_DECISIONS_REQUIRED.md](HUMAN_DECISIONS_REQUIRED.md) | Open human decisions and questions |
| [PHASE_00_02_HANDOFF.md](PHASE_00_02_HANDOFF.md) | Phase closure and next-session context |
| `ENVIRONMENT_AUDIT_REPORT.md` (local only) | Existing historical audit |
| `CAPABILITY_VERIFICATION.md` (local only) | Phase 00.03 local inspection evidence |
| [Integration report](PHASE_00_04_INTEGRATION_REPORT.md) | Publication manifest and live integration status |
| `.git/` | Local Git metadata |

## Proposed growth

Create paths when a task produces content that belongs there. Update this map and link the durable records from project memory.

| Proposed location | First use |
| --- | --- |
| `docs/discovery.md` | Research questions, source provenance, discovery findings and validated observations |
| `docs/requirements.md` | Requirements with stable IDs, evidence, acceptance criteria and change history |
| `docs/architecture.md` and `docs/adr/` | System boundaries and numbered architectural decisions with rationale, status and consequences |
| `docs/security.md` | Data classification, threat model and approved controls |
| `docs/tasks/` | Detailed planning records, reviews and handoffs when the registry needs supporting material |
| `docs/testing.md` | Verification strategy and traceability to requirements when test planning is authorized |
| Implementation and executable tests | Location TBD when implementation scope and stack have human approval |
