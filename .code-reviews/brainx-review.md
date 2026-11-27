---
diff_hash: 92a503c4efacbc43415a60bdb8c3d38f14429361bc5d7984969f57a0c9a7dc68
reviewed_at: 2026-11-27T12:27:47Z
---

## Summary

Adds `src/toSharedPlan.ts`, which maps the spike's post-processed plan to the shared `@floorplan/plan-schema` PlanDoc shape. It fills the fields the AI output lacks with defaults and lists each one in `defaulted`/`dropped`. `extract.ts` and `reprocess.ts` now also write `plandoc*.json`. The change vendors a copy of the zod schema (`vendor/plan-schema.ts`), adds zod as a devDependency, and adds a test that validates the mapped output against the schema.

No stack marker matched (plain TypeScript + vitest spike, no React/Express/Nest), so this was a generic review. `npm test` (19/19) and `npm run typecheck` pass. The vendored schema file was skimmed only for the constraints the mapper has to meet. The staged deletion of the previous `.code-reviews/brainx-review.md` belongs to the review workflow.

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **spikes/claude-extraction/src/toSharedPlan.ts:87**: `plandoc*.json` is written without a check against `PlanDocSchema`. Opening, room and stair ids come straight from Claude, and neither `postprocess` nor `toSharedPlan` dedupes them. The schema's `superRefine` rejects duplicate ids, so a run with a repeated id like `"door1"` writes a plandoc that the real app will reject, and nothing flags it. The only schema check is in the unit test, which uses a hand-made fixture. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Run `PlanDocSchema.safeParse(plan)` in `extract.ts`/`reprocess.ts` (zod is already installed, and both scripts run under tsx in dev). Record the issues in the output, for example as a `schemaIssues` array next to `defaulted`/`dropped`, or log them. Alternatively, dedupe ids in `toSharedPlan` and add an entry to `dropped`/`defaulted`. Either way the spike's fit report would then catch real schema failures.

### Low (0)

## Reviewed files
- .code-reviews/brainx-review.md (deleted; review workflow file)
- spikes/claude-extraction/package.json
- spikes/claude-extraction/package-lock.json (dependency change only: zod 4.6.7, dev)
- spikes/claude-extraction/src/extract.ts
- spikes/claude-extraction/src/reprocess.ts
- spikes/claude-extraction/src/toSharedPlan.ts
- spikes/claude-extraction/src/types.ts
- spikes/claude-extraction/test/toSharedPlan.test.ts
- spikes/claude-extraction/tsconfig.json
- spikes/claude-extraction/vendor/plan-schema.ts (vendored; skimmed for constraints only)
