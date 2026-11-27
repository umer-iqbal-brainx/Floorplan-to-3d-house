---
diff_hash: 12405b41bd438a1b5083bd6c0e8e4e4d1fca7483663a6248d68e2beb58e8a9d8
reviewed_at: 2026-11-27T12:17:23Z
---

## Summary

M0 scaffold: pnpm workspace (`apps/*`, `packages/*`), shared TS/ESLint/Prettier config, `@floorplan/plan-schema` (zod v4 schemas and types for the plan data model in `docs/plan.md` section 3, with 18 vitest tests) and an empty `@floorplan/geometry` package.

Fresh review. The previous `brainx-review.md` belonged to commit 19bc762, which is already finalized in `.code-reviews/records/`, and none of its files are in this diff, so its findings were not carried over.

Stack: no marker matched (root `package.json` has no `@nestjs/core`, `react` or `express` dependency yet; `apps/` does not exist). Generic review applied (correctness, security, consistency, maintainability). Local checks: `pnpm test` (18 passed), `pnpm typecheck` and `pnpm lint` all pass. The schema matches `docs/plan.md` section 3 field for field. The findings below are gaps in its cross-reference checks.

`diff_hash` is the SHA-256 of `git diff --cached` excluding `.code-reviews/`. There were no unstaged changes (scope option b).

## Findings

### Critical (0)

### High (0)

### Medium (2)
- **packages/plan-schema/src/index.ts:138** — `PlanDocSchema` checks `device.openingId` against the opening ids but never checks `device.roomId` against the room ids. A device that points at a room that doesn't exist passes validation. The HA naming and grouping contract (plan section 4) groups devices by room, so it would get a dangling reference. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `checkUniqueIds(plan.rooms, ...)` at line 117 already returns the room id set but throws it away. Keep it, add a `roomIds.has(d.roomId)` check next to the `openingId` check, and add a test like the existing "rejects a device on an unknown opening".

- **packages/plan-schema/src/index.ts:177** — `ProjectSchema` makes floor ids unique but not `floor.index`. Two floors can both have `index: 0`, or no floor can have it at all. The file header and `Floor.offset` both treat "floor 0" as the coordinate origin and alignment reference, so with duplicate or missing indexes that reference is ambiguous. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: In the `superRefine`, require floor indexes to be unique. If non-empty projects must have a floor 0, check that too, or decide that rule belongs in the API and note it.

### Low (2)
- **packages/plan-schema/src/index.ts:57** — `StairSchema` accepts a stair with `fromFloorId === toFloorId`. It also accepts a stair on a floor that is neither its `fromFloorId` nor its `toFloorId`. Neither describes a real stair, and the geometry builder would have to guard against both. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: In `ProjectSchema.superRefine`, reject `fromFloorId === toFloorId`, and require the owning floor's id to equal one of the two.

- **packages/plan-schema/src/index.ts:80** — `entityId` is `z.string()`, so `''` and arbitrary text are allowed, even though the comment says it is a Home Assistant entity id. The comment on line 81 says door devices attach to an opening, but a `kind: 'door'` device without `openingId` still validates. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Validate `entityId` against the HA `domain.object_id` shape (for example `/^[a-z_]+\.[a-z0-9_]+$/`). Either enforce `openingId` for door devices or change the comment to say it is optional.

## Reviewed files
- .dockerignore
- .nvmrc
- .prettierignore
- .prettierrc.json
- eslint.config.js
- package.json
- packages/geometry/package.json
- packages/geometry/src/index.ts
- packages/geometry/tsconfig.build.json
- packages/geometry/tsconfig.json
- packages/plan-schema/package.json
- packages/plan-schema/src/index.ts
- packages/plan-schema/test/schema.test.ts
- packages/plan-schema/tsconfig.build.json
- packages/plan-schema/tsconfig.json
- pnpm-lock.yaml (skimmed: dependency versions only)
- pnpm-workspace.yaml
- tsconfig.base.json
