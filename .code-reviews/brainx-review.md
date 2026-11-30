---
diff_hash: 012824a09274187ce1b23c3e33ad4b3930201426aee89e9320c5fae296c9af55
reviewed_at: 2026-11-27T14:55:00Z
---

## Summary

Adds roof generation (M1-D) to `packages/geometry/src/roof/`: outline cleanup with an input-edge map (`outline.ts`), per-edge mitred/bevelled offset for overhangs and parapets, a self-written weighted straight skeleton by wavefront simulation with result validation (`skeleton.ts`), meshing via `THREE.ShapeUtils` with gable walls clipped at the wall top (`mesh.ts`), and `buildRoof` (`index.ts`), which never throws and degrades gable -> hip -> flat with typed warnings. Adds `three` / `@types/three` 0.187.0 (same version as `apps/web`, so one Three instance), 56 tests including 300 seeded random houses, and `docs/roof.md` with the library evaluation (CGAL-based packages rejected for GPL risk).

Stack: no NestJS/React/Express/Rails/Laravel/Flutter/iOS/Android marker matched (TypeScript library package), so the generic criteria were applied. `tsc --noEmit` is clean and `vitest run` passes (56/56). Checked by hand: clockwise-to-CCW edge remapping in `cleanOutline`, inward/outward sign in `offsetOutline` (parapet inset goes inward), the plan-to-world mapping (x, h, -y), and that the sloped ceiling uses the wall outline with the same weights as the built roof (hip weights after a gable fallback). No Critical, High or Medium issues found; the five findings are all Low.

The previous `brainx-review.md` belonged to the already-committed spike preview (4978aba) and was replaced by this fresh review.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (5)
- **packages/geometry/src/roof/index.ts:229** — Explicit `gableEdges` that are out of range (e.g. `[0, 99]` on an 8-point outline) are dropped without any warning. `want` only filters non-integers and negatives, so `want.size === requested.length` and the "invalid" warning is skipped. The reverse also happens: a duplicated valid index (`[1, 1]`) makes `want.size` smaller and shows the "some gable edge numbers were invalid" warning when none were. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Filter with `i < outline.length` (pass the input length in, or check against the highest index in `clean.sourceEdges`) and compare against `new Set(requested).size` instead of `requested.length`.
- **packages/geometry/src/roof/index.ts:85** — A pitch of 89 degrees or more is reported with code `pitch-too-low`. The message text is right, but a UI that switches on the code will tell the user the pitch is too low when it is too high. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Rename the code to something neutral such as `pitch-out-of-range` (update `RoofWarningCode`, the doc table and tests), or add a separate `pitch-too-high` code.
- **packages/geometry/src/roof/index.ts:107** — When a gable build fails and is retried as hip, `trySloped` runs the overhang offset again. If the offset failed the first time, the same `overhang-ignored` warning is pushed twice, so the UI shows a duplicate. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: De-duplicate warnings by code and message before returning, or skip the push in `trySloped` when an identical warning is already present.
- **packages/geometry/src/roof/index.ts:51** — The last-resort `catch` calls `roof.clear()`, which detaches meshes already added (e.g. `Roof_Surface` and `Roof_Gables` when the ceiling step throws a non-SkeletonError) without disposing their geometries and materials. It is only an error path, but in a long-running viewer that rebuilds the roof on each edit the GPU buffers leak. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Traverse the group and call `geometry.dispose()` and `material.dispose()` on each mesh before `clear()`.
- **packages/geometry/src/index.ts:2** — `buildRoof` and the roof types are not exported from the package entry point, and `package.json` `exports` only exposes `dist/index.js`, so `apps/web` cannot import the roof yet. `docs/roof.md` shows an internal `./roof/index.js` import, which suggests this is deliberate until the scene builder lands, but nothing says so. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Either add `export * from './roof/index.js';` to `src/index.ts`, or note in `docs/roof.md` that the module is internal until the M1 scene builder wires it in.

## Reviewed files
- docs/roof.md
- packages/geometry/package.json
- packages/geometry/src/roof/index.ts
- packages/geometry/src/roof/mesh.ts
- packages/geometry/src/roof/outline.ts
- packages/geometry/src/roof/skeleton.ts
- packages/geometry/src/roof/types.ts
- packages/geometry/test/roof.test.ts (skimmed: structure, seeded randomness, coverage)
- pnpm-lock.yaml (dependency changes only: three 0.187.0, @types/three 0.187.0)
