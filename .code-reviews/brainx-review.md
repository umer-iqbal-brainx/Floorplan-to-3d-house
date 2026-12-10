---
diff_hash: 048df56b65e5552dfc86751e444093bca37f38ad9bb704371cf150bffc84ee1d
reviewed_at: 2026-12-10T13:04:10Z
---

## Summary

Stack: React (apps/web, `react` ^19) with TypeScript workspace packages (`packages/geometry`, `packages/plan-schema`). Scope: all changes (staged with `git add -A`). The previous review file belonged to the already-committed 8c9d446, so this is a fresh review of the new diff.

Adds open areas (garden, open space, porch) as `Room`s with `openKind` and, for porches, `covered`. Schema: optional fields plus a refinement that only a porch may carry `covered`; old plans load unchanged. Editor: new Open area tool (`O`), corner drawing with wall snapping, draggable corners on the selected area, an area panel (type, covered, delete), "Make it an open area" for loose rooms, and `withRooms`/`looseRoomIds` now leave open areas alone. Geometry: open areas build as thin slabs with per-kind materials, a covered porch gets a cover (follows the Ceilings option) and posts at corners away from walls, and ceiling fittings under an open sky stand on a 2.4 m pole. Viewer hides porch covers with the roof and lets the camera pass through them. HA room sync creates areas for open areas with outdoor icons. Docs updated.

Checks run: `vitest` on the four touched test files (69 passed) and `pnpm typecheck` (all packages clean). No security-relevant changes (no new inputs crossing a trust boundary beyond the schema, which validates the new fields).

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **apps/web/src/editor/areas.ts:82** — `setAreaKind` treats any label that merely starts with the old kind's default name as a default label, so changing the type overwrites user-chosen names such as "Porch swing", "Garden shed" or "Open space upstairs". *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `r.label.startsWith(AREA_LABEL[r.openKind])` matches far more than the generated names `nextAreaLabel` produces (`Garden`, `Garden 2`, ...). A user who renamed a porch to "Porch East" and switches it to Open space loses the name silently (undo restores it, but the user may not notice). Match only generated names, e.g. `new RegExp(`^${base}( \\d+)?$`)`, and add a test for a custom name that starts with the kind word.

### Low (2)
- **packages/geometry/src/house.ts:277** — The open-area slab top sits at `elev + ROOM_FLOOR_LIFT_M`, the same height as walled room floors, so where an open area overlaps a room the two coplanar surfaces z-fight. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The editor deliberately supports overlap ("a porch drawn over a room's corner is still reachable", smallest-wins selection), so this case will occur in practice and shows as flicker in the 3D viewer and GLB. Lowering the open-area top slightly (e.g. a few mm under the room floor) or keeping it at `elev` avoids it. Visual only.
- **apps/web/src/editor/areas.ts:102** — `moveAreaVertex` only rejects areas under 0.25 m²; dragging a corner across an opposite edge produces a self-intersecting polygon that is saved, mis-measured by `signedArea`, and triangulated incorrectly in 3D. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: A bow-tie polygon passes the area check whenever the two lobes differ enough. Consider refusing a move that makes any two non-adjacent edges cross, as with the too-small case (plan unchanged). Low impact: it needs a deliberate drag and undo recovers it.

## Reviewed files
- apps/web/src/editor/EditorCanvas.tsx
- apps/web/src/editor/Toolbar.tsx
- apps/web/src/editor/areas.test.ts
- apps/web/src/editor/areas.ts
- apps/web/src/editor/canvasDrafts.tsx
- apps/web/src/editor/canvasShapes.tsx
- apps/web/src/editor/colors.ts
- apps/web/src/editor/icons.tsx
- apps/web/src/editor/keys.ts
- apps/web/src/editor/model.ts
- apps/web/src/editor/panelDevices.tsx
- apps/web/src/editor/panelItems.tsx
- apps/web/src/editor/panelTools.tsx
- apps/web/src/editor/roomLabels.ts
- apps/web/src/editor/useCanvasPointer.ts
- apps/web/src/ha/rooms.test.ts
- apps/web/src/ha/rooms.ts
- apps/web/src/viewer/viewMode.ts
- apps/web/src/viewer/wallPass.ts
- docs/export.md
- docs/ha-connect.md
- docs/ha-package.md
- docs/open-areas.md
- docs/plan.md
- packages/geometry/src/fixtures.ts
- packages/geometry/src/house.ts
- packages/geometry/src/index.ts
- packages/geometry/src/materials.ts
- packages/geometry/src/mesh.ts
- packages/geometry/test/golden/open-areas.txt (golden snapshot; skimmed)
- packages/geometry/test/openAreas.test.ts
- packages/plan-schema/src/model.ts
- packages/plan-schema/test/schema.test.ts
