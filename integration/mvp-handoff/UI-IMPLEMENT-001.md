# UI-IMPLEMENT-001 — Frozen Silver and Graphite UI

- **Owner** — Codex. **Status** — Blocked. **Date** — 2026-12-21 (Baghdad).
- **Source** — `SaaS-v4-design-002`, branch `codex/v4-design-002`. Baseline `c4960edbf24126ff036a397c65a8e29ca986ffa0`. Final `8aab4906bb2dbbbbd9759a196091d3e210db2882`. Both commits resolve locally. GitHub could resolve neither SHA. Git status was clean during recovery, with zero staged, unstaged or non-ignored untracked changes. Ignored synthetic preview evidence is present.

## Implementation

The commit integrated the Silver and Graphite themes and updated the shell, login presentation and PWA metadata. The task's live login preview used the V4 API proxy. The commit changed these paths:

- `PROJECT_MEMORY.md`, `apps/web/index.html`, `apps/web/public/manifest.webmanifest`.
- Under `apps/web/src/`, `App.tsx`, `App.test.tsx`, `components/LoginForm.tsx`, `hr/hr.test.tsx`, `styles.css`, `ui/Shell.tsx`, `ui/i18n.ts`, `ui/theme.css`, `ui/theme.ts` and `ui/ui.test.tsx`.

## Verification

- From `apps/web`, the task ran `npm test` (70 passed, 0 failed, 0 skipped across five files), `npm run typecheck` and `npm run build`. Recovery checked the committed task entry, the saved Vitest summary, the baseline-to-final path list, and `git diff --check`.
- Chromium exercised both themes in English LTR and Arabic RTL on the live login and fixture-backed overview at 1440, 390 and 320 px. The proxy on 5175 reached the PostgreSQL-backed V4 API and returned HTTP 401 for an unknown synthetic account. The authenticated browser smoke timed out at synthetic sign-in. Protected attendance, payroll, reconnect and sign-out still need live browser coverage. Recovery ran no new implementation tests.
- Frozen Stitch comparison and independent visual review remain pending. The local source revision requires an approved transfer before integration. The [consolidation report](MVP-CONSOLIDATION-001.md) records `PROJECT_MEMORY.md` as the shared path between the V4 Web and API candidates.

## Report handoff

The owner authorized recovery and publication of this single Markdown path under the [report-only handoff](../MVP_HANDOFF.md). Codex owns the publication path through verified readback, then returns it to the coordinator. Next, verify a successful authorized synthetic sign-in and protected flows, and complete the visual comparison and independent review.
