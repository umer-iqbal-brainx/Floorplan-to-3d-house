---
diff_hash: 419b8195f767198f821385bd20903cd220e2f3a9f14cbf5807c880c2c2fb9aae
reviewed_at: 2026-11-30T09:00:09Z
---

## Summary

Restyles the house viewer for the light theme. Adds `ViewerControls.tsx` (floor picker, roof switch, 3D/Plan camera switch, reset button, roof notice), `sceneColors.ts` for the canvas palette, a ground grid, a second fill light and a new material palette in `@floorplan/geometry`. `HouseViewer` can now draw the floor and roof controls itself when the parent passes `onModeChange` / `onShowRoofChange`; the demo harness uses that. Stack: React (Vite, TypeScript). Typecheck passes, web tests 7/7, geometry tests 56/56. No correctness or security issues found; two low-severity notes.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (2)
- **apps/web/src/viewer/ViewerControls.tsx:64**: The fallback label for an unnamed floor is `Floor ${f.index}`. Floor indexes are 0-based (plan-schema requires a floor with index 0), so an unnamed ground floor shows as "Floor 0". *(correctness/ux)*
  - status: fixed
  - dev_reasoning: Unnamed floor 0 now reads 'Ground floor'; others 'Floor N' (matching the Floor_N node numbering).
  - ai_reasoning: Only shows when a floor name is blank. Use `Ground floor` for index 0 and `Floor ${f.index}` above it, or `Floor ${f.index + 1}`, whichever matches the naming the editor uses.
- **apps/web/src/viewer/sceneColors.ts:7**: The viewer background `#eef2f5` is now defined in three places: `SCENE_COLORS.background`, `CANVAS_COLORS.background3d` (apps/web/src/canvasColors.ts:6, still used by HouseCanvas3D) and hard-coded in `.hv-segmented` (viewer.css:56). *(maintainability)*
  - status: fixed
  - dev_reasoning: SCENE_COLORS.background now comes from CANVAS_COLORS.background3d; viewer.css uses one --hv-canvas variable with a comment tying it to sceneColors.ts.
  - ai_reasoning: Changing the palette means editing three files. Have one source of truth (for example, give the CSS a `--hv-canvas` variable alongside the other `--hv-*` tokens, and point one TS constant at the other), or add a comment saying they must stay in sync.

## Reviewed files
- .code-reviews/brainx-review.md (deleted previous review, not code)
- apps/web/src/viewer/HouseViewer.tsx
- apps/web/src/viewer/ViewerControls.tsx
- apps/web/src/viewer/demo/Demo.tsx
- apps/web/src/viewer/demo/demo.css
- apps/web/src/viewer/sceneColors.ts
- apps/web/src/viewer/viewer.css
- packages/geometry/src/materials.ts
