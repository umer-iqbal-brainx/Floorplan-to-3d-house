---
diff_hash: b38e2f22ff5ceffbc61a74364ee4cf0da33f57bb4462d64a1a302de5eca3a92c
reviewed_at: 2026-11-27T14:43:55Z
---

## Summary

M1 geometry. `@floorplan/geometry` gains the Plan JSON to Three.js builder (`buildHouse`): mitred wall footprints with opening spans (no CSG), slabs and ceilings from the traced floor outline, stair blocks that cut holes in the upper slab and lower ceiling, room floor surfaces, door leaves with floor3d-card binding data, window panes, device placeholders, a flat roof stand-in behind the `BuildRoofFn` contract, card-safe unique node naming, `findRoomPolygons` moved in from the editor, a two-floor fixture and golden/unit tests. `apps/web` gains `HouseViewer` (R3F canvas, floor/roof visibility, top-down and reset framing), `viewMode` helpers with tests, and a dev-only demo page. Adds `three` / `@types/three` to the geometry package.

Stack: the repo root has no stack marker (pnpm monorepo). `apps/web` is React, so `resources/react.md` was applied to `apps/web/src/viewer/**`; the generic criteria were applied to `packages/geometry`. The previous `brainx-review.md` belonged to the already-committed preview3d spike (8eb3479 line), so this is a fresh review of the new diff.

Verified locally: `pnpm typecheck` clean, `pnpm test` all green (geometry 54, web 5, schema 25, api 10), eslint and prettier clean on the changed paths. A probe of the fixture build confirmed the light placement issue below (`Light_LivingRoom_01` y 2.71 to 2.77, `Ceiling_0` y 2.63 to 2.65, `Slab_1` y 2.65 to 2.80). Coordinate mapping (plan (x, y) to world (x, h, -y)), wall/opening span maths, stair hole routing and the view-mode visibility rules checked out.

## Findings

### Critical (0)

### High (1)
- **packages/geometry/src/house.ts:306** — Ceiling light placeholders are placed at `elev + floor.heightM - CEILING_THICKNESS_M - 0.01`, but the ceiling of any floor with a floor above is lowered to `above.elevationM - SLAB_THICKNESS_M` (line 203). On every non-top floor the light ends up above the ceiling, buried inside the upper floor's slab. In the fixture, `Light_LivingRoom_01` spans y 2.71 to 2.77 while `Ceiling_0` tops out at 2.65 and `Slab_1` fills 2.65 to 2.80, so the light is invisible from the room in the viewer and in the exported scene floor3d-card binds to. *(correctness)*
  - status: fixed
  - dev_reasoning: Lights now hang under the ceiling actually built (ceilBottom, which drops under the upper slab). New test asserts it; golden updated.
  - ai_reasoning: Compute the ceiling underside once (same `ceilTop` logic as the ceiling, minus `CEILING_THICKNESS_M`) and hang the light just below it. Add a test asserting a light's max Y is below its floor's ceiling min Y on a lower floor.

### Medium (0)

### Low (4)
- **packages/geometry/src/roofStub.ts:31** — `buildFlatRoof` calls `createMaterials()` to get one roof material, allocating a full set of ten materials per build, while the house's own `mats.roof` (created in `buildHouse`) is never used. The roof therefore gets a material outside the per-build set the materials comment promises. *(maintainability)*
  - status: fixed
  - dev_reasoning: Roof material moved out of the house set; the stub uses a single createRoofMaterial().
  - ai_reasoning: Create a single roof material in the stub (or let `BuildRoofFn` receive the material), and drop the unused `roof` entry from `HouseMaterials` if the roof builder owns it.
- **packages/geometry/src/polygon.ts:51** — `centroid` (polygon.ts) and `sideOf` (walls.ts:220) are exported but not used anywhere in the repo. *(maintainability)*
  - status: fixed
  - dev_reasoning: Removed centroid and sideOf.
  - ai_reasoning: Remove them, or keep them only if m1-roof or the editor will import them shortly.
- **packages/geometry/src/rooms.ts:209** — `rooms.ts` keeps private copies of `pointInPolygon`, signed `area` and `sub`/`cross`/`dot` that already exist in `polygon.ts` in the same package. The "dependency-free" note made sense in the editor, but now both files live in `packages/geometry` and two point-in-polygon implementations can drift. *(maintainability)*
  - status: fixed
  - dev_reasoning: rooms.ts now imports cross, dot, sub, signedArea and pointInPolygon from polygon.ts; private copies deleted. Its 12 tests still pass.
  - ai_reasoning: Import the helpers from `./polygon.js` (also pure, only plan-schema types) and delete the local copies.
- **apps/web/src/viewer/demo/Demo.tsx:12** — Layout uses static inline `style={{...}}` objects (lines 12, 13, 34). The React criteria allow inline styles only for dynamic values, and the viewer already has `viewer.css`. Dev-only harness, so impact is nil. *(consistency)*
  - status: fixed
  - dev_reasoning: Moved the layout into demo/demo.css classes; no inline styles left.
  - ai_reasoning: Move the three layout rules into kebab-case classes in a small demo stylesheet or `viewer.css`.

## Reviewed files
- apps/web/src/viewer/HouseViewer.tsx
- apps/web/src/viewer/demo/Demo.tsx
- apps/web/src/viewer/demo/index.html
- apps/web/src/viewer/demo/main.tsx
- apps/web/src/viewer/index.ts
- apps/web/src/viewer/viewMode.test.ts
- apps/web/src/viewer/viewMode.ts
- apps/web/src/viewer/viewer.css
- packages/geometry/package.json
- packages/geometry/src/dispose.ts
- packages/geometry/src/fixtures.ts
- packages/geometry/src/house.ts
- packages/geometry/src/index.ts
- packages/geometry/src/materials.ts
- packages/geometry/src/mesh.ts
- packages/geometry/src/names.ts
- packages/geometry/src/openings.ts
- packages/geometry/src/outline.ts
- packages/geometry/src/polygon.ts
- packages/geometry/src/roofStub.ts
- packages/geometry/src/rooms.ts
- packages/geometry/src/stairs.ts
- packages/geometry/src/walls.ts
- packages/geometry/test/golden/two-floor.txt (skimmed, generated golden output)
- packages/geometry/test/house.test.ts (skimmed)
- packages/geometry/test/names.test.ts (skimmed)
- packages/geometry/test/outline.test.ts (skimmed)
- packages/geometry/test/rooms.test.ts (skimmed)
- packages/geometry/test/summary.ts (skimmed)
- packages/geometry/test/walls.test.ts (skimmed)
- pnpm-lock.yaml (dependency change only: three 0.187.0, @types/three 0.187.0)
