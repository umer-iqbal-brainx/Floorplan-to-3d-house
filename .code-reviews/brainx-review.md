---
diff_hash: f72c548bc9c4f8905f29b4558c8b666ccdb8861cfc9eed3fb8fa71552669e038
reviewed_at: 2026-11-27T14:53:01Z
---

## Summary

Adds the M1-B 2D plan editor under `apps/web/src/editor/`. A pure reducer (`model.ts`) handles tools, selection, undo history (`history.ts`) and commits. Pure helpers cover wall-graph edits (`walls.ts`: add with junction splitting, split, merge, vertex move, delete), openings (`openings.ts`, `glyphs.ts`), stairs (`stairs.ts`), snapping (`snap.ts`), scale (`scale.ts`), viewport maths (`view.ts`) and room id/label reconciliation (`roomLabels.ts`). The React layer is `PlanEditor` (keyboard, resize, fit, `onChange`), `EditorCanvas` (Konva drawing, drags committed once on release), `PropertiesPanel` and `fields.tsx`. There is also a dev-only sandbox under `dev/`. The previous review file is removed from the index; this file replaces it.

Stack: React (`apps/web/package.json`, Vite, react-konva). No Redux, router or API calls are involved, so those React criteria do not apply. `tsc --noEmit`, `eslint src/editor` and the 58 editor tests are clean. Hooks have correct deps or deliberately use refs for window listeners, listeners and the ResizeObserver are cleaned up, `useImage` guards against stale loads, and there is no `dangerouslySetInnerHTML` or secret. The findings below were confirmed by running a throwaway probe test through `initState`/`reduce`/`moveVertex`; the probe was deleted afterwards.

## Findings

### Critical (0)

### High (1)
- **apps/web/src/editor/roomLabels.ts:71** — `withRooms` silently deletes devices (and AI room labels) whenever the walls do not close a face around them, and this runs on load (`model.ts:129`) as well as on every wall edit. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Reproduced: a 4x3 room whose last wall stops 5 cm short of the corner (an ordinary AI-extraction gap, larger than the 0.02 m room `epsM`), with room `Kitchen` and one light device. After `initState` the plan has 0 rooms and 0 devices. The next edit reports that plan through `onChange`, so the app persists the loss. The same happens when a user deletes one wall to redraw it. Undo restores it, but only while the user notices. Devices carry `entityId` bindings to Home Assistant, so dropping them is data loss. Keep orphaned devices instead (for example on the nearest or previous room, or flag them for the user), and do not drop AI rooms on load when no face matches. At the least, warn through `message` before devices are removed. Add a test for the gap case.

### Medium (1)
- **apps/web/src/editor/walls.ts:179** — Dragging a junction onto the middle of another wall (or across it) leaves an unsplit T-junction or crossing. That breaks the wall-graph rule `addWall` enforces and `docs/plan.md` states ("Walls are split only at real junctions (T/L)"). *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Reproduced: walls `a (0,0)-(4,0)` and `b (2,2)-(2,3)`. `moveVertex` with `(2,2)` moved to `(2,0)` gives `a` still `(0,0)-(4,0)` with `b` ending on its middle. `snapVertexDrag` will snap there on purpose (wall-line snap). `findRoomPolygons` splits T-junctions internally, so rooms still come out. But `wallsAt`, `mergeCollinear`, the junction handles and the 3D builder see no junction there, and splitting or merging `a` later behaves differently than if the wall had been drawn. After moving the endpoints, split other walls at the moved point and at any new crossings, reusing the `splitAtPoint`/`segmentIntersection` logic from `addWall`.

### Low (3)
- **apps/web/src/editor/model.ts:329** — With the stair-outline tool, double-clicking to finish (as the hint suggests) stores the last point twice. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Reproduced: clicks at (0,0), (3,0), (3,1), (3,1), then `finish`, give a stair polygon `[(0,0),(3,0),(3,1),(3,1)]` with a zero-length edge. `PolygonSchema` accepts it, but downstream geometry (3D extrusion, `stairRun`) gets a degenerate edge. Skip a point within `JOIN_EPS_M` of the previous one, or dedupe in `normalisePolygon`.
- **apps/web/src/editor/model.ts:178** — Edits that change nothing still record an undo step, because `renameRoom`, `patchStair`, `patchOpening`, `flipHinge` and similar helpers always return a new plan object, and `commitPlan` only compares references. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Reproduced: `renameRoom` on a missing id pushed 1 history entry. In the UI this happens when a room name is committed with only trailing whitespace changed (`TextField` compares untrimmed text, then trims), or when Delete is pressed on an already unnamed room. The user then needs an extra Ctrl+Z, and `onChange` fires for nothing. Return the same `plan` when nothing changed, or compare before pushing.
- **apps/web/src/editor/EditorCanvas.tsx:71** — `EditorCanvas` (575 lines) and `PropertiesPanel` (404 lines) are well past the roughly 200-line component guideline. The canvas mixes drag handling with rendering for every layer. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Extract the window drag listener into a `useCanvasDrag` hook, and move the per-entity layers (stairs, openings, room labels, drafts) and each panel section (wall, opening, stair, room, scale, align) into their own small components. Also remove the unused `hover` entry in `colors.ts:7`.

## Reviewed files
- .code-reviews/brainx-review.md (deleted from the index, replaced by this file)
- apps/web/src/editor/EditorCanvas.tsx
- apps/web/src/editor/PlanEditor.tsx
- apps/web/src/editor/PropertiesPanel.tsx
- apps/web/src/editor/colors.ts
- apps/web/src/editor/dev/SandboxApp.tsx
- apps/web/src/editor/dev/index.html
- apps/web/src/editor/dev/main.tsx
- apps/web/src/editor/editor.css (skimmed)
- apps/web/src/editor/fields.tsx
- apps/web/src/editor/glyphs.test.ts (skimmed)
- apps/web/src/editor/glyphs.ts
- apps/web/src/editor/history.ts
- apps/web/src/editor/index.ts
- apps/web/src/editor/misc.test.ts (skimmed)
- apps/web/src/editor/model.test.ts (skimmed)
- apps/web/src/editor/model.ts
- apps/web/src/editor/openings.test.ts (skimmed)
- apps/web/src/editor/openings.ts
- apps/web/src/editor/roomLabels.ts
- apps/web/src/editor/scale.ts
- apps/web/src/editor/snap.test.ts (skimmed)
- apps/web/src/editor/snap.ts
- apps/web/src/editor/stairs.ts
- apps/web/src/editor/testUtil.ts
- apps/web/src/editor/useImage.ts
- apps/web/src/editor/view.ts
- apps/web/src/editor/walls.test.ts (skimmed)
- apps/web/src/editor/walls.ts
