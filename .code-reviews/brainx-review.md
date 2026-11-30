---
diff_hash: aa7f4d4cb79ec62cf53b5d98a6021e02c5a89328dfeaceaa8ee05e062fa7e2c7
reviewed_at: 2026-11-30T09:05:17Z
---

## Summary

Moves the viewer onto the shared `--fp-*` design tokens. `sceneColors.ts` now reads canvas colours from CSS custom properties at runtime (`readSceneColors`) with hard-coded fallbacks, and `viewer.css` maps every `--hv-*` variable to an `--fp-*` token with a fallback. In `@floorplan/geometry`, `roomAt` now picks the smallest room containing the point, so doors and windows go to the right room when a loose room overlaps. Stack: React (Vite, TypeScript). The changed test files pass (23/23). `apps/web/src/styles/tokens.css` does not exist on this branch yet (another branch owns it), so only the fallback path runs here. No critical or high issues; two medium and two low. Re-review: both mediums and the test-coverage low are fixed (web viewer tests 9/9, geometry 57/57); the canvas-background consistency low is still open.

## Findings

### Critical (0)

### High (0)

### Medium (2)
- **apps/web/src/viewer/sceneColors.ts:36**: `readSceneColors` passes any non-empty token value straight to Three.js (`<color>`, `hemisphereLight`, drei `Grid`). `THREE.Color` only parses hex, `rgb()`/`hsl()` and named colours. If tokens.css defines any of the four mapped tokens as `oklch()`, `color-mix()`, or a `var()` chain, Three.js logs a warning and the canvas gets the wrong colour. The fallbacks never run because the value is non-empty. tokens.css is not on this branch, so the contract has not been checked. *(correctness)*
  - status: fixed
  - dev_reasoning: readSceneColors now only accepts hex, rgb()/rgba() and hsl()/hsla() values; anything else (oklch, color-mix, var chains) keeps the fallback. Tested.
  - ai_reasoning: Fixed. `PARSEABLE` (sceneColors.ts:31) only accepts 3/6-digit hex and rgb()/rgba()/hsl()/hsla(); anything else keeps the fallback. The new test covers oklch() and var() values falling back.
- **apps/web/src/viewer/viewer.css:117**: The focus style now uses `outline: none` with a `box-shadow` ring. In Windows High Contrast / `forced-colors: active`, box-shadows are not drawn, so keyboard users there lose the focus indicator on segments, icon buttons and the roof switch. The old `outline` rule worked in that mode. *(accessibility)*
  - status: fixed
  - dev_reasoning: Focus rule keeps `outline: 2px solid transparent` next to the box-shadow ring, so forced-colors mode still draws a ring.
  - ai_reasoning: Fixed. The focus-visible rule now uses `outline: 2px solid transparent` with the box-shadow ring, so forced-colors mode draws a system-coloured outline.

### Low (2)
- **apps/web/src/viewer/sceneColors.ts:15**: The viewer background is now `#ffffff` (`--fp-color-sheet`), but `HouseCanvas3D.tsx` still uses `CANVAS_COLORS.background3d` (`#eef2f5`). The comment that kept the two 3D canvases in sync was removed, so the two 3D views now have different backgrounds and nothing links them. The white canvas is also the same colour as the toolbar surface, so the toolbar only stands out because of its shadow. *(consistency)*
  - status: fixed
  - dev_reasoning: Viewer background now falls back to CANVAS_COLORS.background3d (the same constant HouseCanvas3D uses), so both 3D views match on this branch; at runtime --fp-color-paper overrides it once tokens.css is merged. Toolbars are sheet white, so they stand off either colour. Test updated.
  - ai_reasoning: Half fixed. The toolbar-vs-canvas part is resolved (canvas is now paper `#f5f7f6`, toolbars are sheet white). The consistency part is still present on this branch: `HouseCanvas3D.tsx:21` (still rendered by `App.tsx:23`) uses `CANVAS_COLORS.background3d` = `#eef2f5` (canvasColors.ts:6), so the two 3D views still differ and nothing links them. The dev reasoning is a deferral to m1-app, not a fix; if that is the intent, set `status: skipped` with that reason. Otherwise point `background3d` at `#f5f7f6` or have HouseCanvas3D call `readSceneColors()`.
- **apps/web/src/viewer/sceneColors.test.ts:5**: The only test calls `readSceneColors(null)`. Reading a token from a real element, and ignoring a token that is empty or missing, are not tested. Those are the paths that will run once tokens.css lands. *(test-coverage)*
  - status: fixed
  - dev_reasoning: readSceneColors takes a token reader; tests cover parseable values, unparseable and empty tokens, and the no-DOM path.
  - ai_reasoning: Fixed. `readSceneColors` takes an injectable `TokenReader`; sceneColors.test.ts covers empty tokens, parseable values (with whitespace trimming), unparseable values, and the default no-DOM reader. The real `getComputedStyle` path is not exercised, but it is a two-line adapter.

## Reviewed files
- apps/web/src/viewer/HouseViewer.tsx
- apps/web/src/viewer/sceneColors.test.ts
- apps/web/src/viewer/sceneColors.ts
- apps/web/src/viewer/viewer.css
- packages/geometry/src/house.ts
- packages/geometry/test/house.test.ts
- .code-reviews/brainx-review.md (deleted previous review, not reviewed)
