---
diff_hash: b544f6199c70f210a8c73b206975065a1666fba8b56284c26cc6bdc75c947613
reviewed_at: 2026-12-08T17:25:07Z
---

## Summary

M4 web UI for AI plan reading. Adds `AiReadPanel` (start, poll, cancel an AI read of the floor image; load the draft as one undo step after a replace confirmation; keep, discard back to the pre-draft plan, or read again), pure text helpers in `ai/draft.ts` with tests, detection endpoints in the API client (with the same-origin app header on the paid routes), a `loadPlan` editor action plus a `command` prop on `PlanEditor`, and violet highlighting of `source: 'ai'` walls while a draft is under review. Stack: React (Vite, TypeScript). Scope: all changes (staged with `git add -A`). Vitest (src/ai, src/editor: 108 tests) and `tsc --noEmit` pass.

The editor plumbing is sound: `PlanEditor` is keyed by floor and generation and seeds `lastCommand` with the current `seq`, so a stale command is not replayed on remount, and `floor.plan` is updated synchronously by `changePlan`, so the baseline and `hasWork` checks see current edits. The findings are all in the panel's job lifecycle.

## Findings

### Critical (0)

### High (0)

### Medium (3)
- **apps/web/src/ai/AiReadPanel.tsx:145** — Polling uses `setInterval` with no in-flight guard, so a `GET /detect` slower than 2 s overlaps the next one; two responses can both report `done` and call `load` twice (two replace confirmations, and the second `hasWork` check still sees the pre-draft plan because the parent has not re-rendered yet). *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Each poll response also replaces `phase.job`, so the effect tears down and restarts both intervals on every response. Use a chained `setTimeout` (schedule the next poll after the current one settles) or skip a tick while a request is pending.
- **apps/web/src/ai/AiReadPanel.tsx:153** — When "Read again" fails (poll returns `failed`, or `start()` throws at line 177), the phase becomes `failed` while `reviews` still holds the earlier draft and its baseline. The Keep/Discard controls and the AI wall highlight disappear, and the stale baseline comes back only after switching floors, or is silently reused by the next successful read's Discard, which then wipes edits made in between. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `cancel()` and the `cancelled` branch already fall back to `phaseFromReview`; the failure paths should do the same (show the error alongside the review), or clear `reviews` explicitly if abandoning the review is intended.
- **apps/web/src/ai/AiReadPanel.tsx:101** — `handledJobs` is module memory, so after a page reload every floor whose last job is `done` on the API shows "A draft is ready" again, even if that draft was already kept or discarded. Loading it would replace the user's current plan with an old draft. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Persist the handled marker (for example `sessionStorage`/`localStorage` keyed by `floorId@startedAt`, wrapped in try/catch), or have the API record that a job's draft was consumed.

### Low (2)
- **apps/web/src/ai/AiReadPanel.tsx:240** — `phase.job.draft!` (and `props.job.draft!` at line 303) assume every `done` job has a draft, but `DetectionJob.draft` is typed `DetectionDraft | null`. A `done` job with no draft crashes the render from the pickup effect, and in the poll path `load` returns early and leaves the panel polling forever. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Treat `status === 'done' && !draft` as a failure (or narrow the type in the schema) instead of asserting non-null.
- **apps/web/src/ai/AiReadPanel.tsx:98** — The pickup `getDetection` on mount is not cancelled when the user clicks "Read plan with AI" before it resolves; a late response for an older `done` job sets the phase to `ready` and overwrites `starting`/`running`, which stops polling the new job. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Ignore the pickup result once `start()` has run (a ref flag), or only apply it while the phase is still `idle`.

## Reviewed files
- .code-reviews/brainx-review.md (deleted previous review file; not reviewed)
- apps/web/src/ai/AiReadPanel.tsx
- apps/web/src/ai/ai.css
- apps/web/src/ai/draft.test.ts
- apps/web/src/ai/draft.ts
- apps/web/src/api/client.ts
- apps/web/src/editor/EditorCanvas.tsx
- apps/web/src/editor/PlanEditor.tsx
- apps/web/src/editor/canvasShapes.tsx
- apps/web/src/editor/colors.ts
- apps/web/src/editor/index.ts
- apps/web/src/editor/model.ts
- apps/web/src/projects/ProjectWorkspace.tsx
