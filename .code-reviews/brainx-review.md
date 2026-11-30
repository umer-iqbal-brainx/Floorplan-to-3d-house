---
diff_hash: a1bd1ba5163b1d1c1a6561b97bc290dbf9dd2deab399e97527464e74b11ee8f9
reviewed_at: 2026-11-30T09:08:04Z
---

## Summary

Stack: React (apps/web). The 3D viewer's scene background token switches from `--fp-color-paper` to `--fp-color-sheet`, with the test updated to match. The fallback value (`CANVAS_COLORS.background3d`) is unchanged, and `readSceneColors` logic is untouched. The floating toolbars (`--hv-surface: var(--fp-color-sheet)` in viewer.css) now share the canvas colour, and they stand off it only through `--hv-shadow` (popover shadow), which is already applied to them. The updated comment says this is intended. `sceneColors.test.ts` passes (3/3). Note: `apps/web/src/styles/tokens.css` is not present on this branch, so neither token resolves here yet and the fallback is used. That predates this diff.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (1)
- **apps/web/src/viewer/sceneColors.ts:17** — The comment cites "as agreed with m1-app", a branch/worktree name that will mean nothing once merged. *(maintainability)*
  - status: fixed
  - dev_reasoning: Comment now states the reason: matches the app's surfaces; toolbars separate via --fp-shadow-popover.
  - ai_reasoning: State the reason itself (for example, "matches the app's sheet surface; toolbars separate via --fp-shadow-popover") instead of pointing to a temporary branch name.

## Reviewed files
- apps/web/src/viewer/sceneColors.ts
- apps/web/src/viewer/sceneColors.test.ts
