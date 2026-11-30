---
diff_hash: 31e01805134c736f9273680e1ece3b01e2f1847b63c4be71ac768bb64ade95e0
reviewed_at: 2026-11-30T09:09:18Z
---

## Summary

Restyles the M1-B plan editor onto the shared design tokens. Canvas colours now come from `readCanvasColors()` (reads `--fp-*` CSS variables once, with per-token fallbacks) and are passed to every Konva shape as a `C` prop. Adds a drafting grid, dimension tags and lines for wall and scale drafts, shape-coded snap markers, SVG tool icons, grouped toolbar buttons, a step-by-step scale form (`ScaleForm`), `type="button"` and `pe-btn` classes on panel buttons, and a reworked `editor.css`. Keyboard handling now lets checkboxes and buttons keep shortcuts, but hands Enter/Space to a focused control. A dev-only copy of m1-app's tokens (`dev/tokens.dev.css`) and an Archivo font link are added to the sandbox. The previous review file is removed from the index; this file replaces it.

Stack: React (`apps/web/package.json`, Vite, react-konva). No Redux, router, API calls or `dangerouslySetInnerHTML` are involved. No secrets. The only new external request is the Google Fonts stylesheet in the dev sandbox page, not the app bundle. Tests and typecheck were not run as part of this review.

## Findings

### Critical (0)

### High (1)
- **apps/web/src/editor/keys.ts:69** — `activatesControl` hands Enter and Space to any focused button, so after a toolbar click those keys re-click the tool button instead of finishing the draft or panning. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Clicking a toolbar button focuses it, and clicks on the Konva stage do not move focus away (the canvas is not focusable, and Konva calls `preventDefault` on desktop mouse down). So the usual flow, click "Stair outline", click 4 corners, press Enter to close, now runs the browser's default button activation: `setTool('stairPoly')`, which calls `clearDrafts` (`model.ts:225`) and throws the outline away. The same happens to a wall chain ended with Enter (the chain is just dropped, which is mostly harmless), and holding Space to pan clicks the tool button on key up and never sets `panKey`, so Space-pan is broken after any toolbar click. Before this change those keys reached `keyCommand` because buttons were not treated as fields. Options: keep the editor shortcut when the focused control is inside the toolbar (or blur toolbar buttons after click / on stage mouse down), or only defer Enter/Space for controls inside the properties panel. Add a test with a focused toolbar button (the new test only covers `null`, which does not exercise this logic).

### Medium (1)
- **apps/web/src/editor/editor.css:10** — `editor.css` now depends on about 125 `var(--fp-*)` tokens with no fallbacks, and those tokens exist only in the dev sandbox copy (`dev/tokens.dev.css`). *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `apps/web/src/styles/tokens.css` does not exist on this branch; it comes from the m1-app branch. The canvas is safe because `colors.ts` has per-token fallbacks, but the toolbar, panel and status bar CSS have none. If this branch merges first, or the editor is mounted in the app before m1-app's tokens load, the editor chrome renders with unset colours, fonts and spacing. The editor is not mounted outside `editor/` yet, so the impact is deferred, not immediate. Make the merge order explicit (m1-app first), or import the shared tokens file from the editor entry once it exists, and track deleting `dev/tokens.dev.css` so the two copies do not drift.

### Low (3)
- **apps/web/src/editor/canvasDrafts.tsx:152** — The scale dimension tag recomputes the pixel span with `state.history.present.mPerPx` instead of using `scaleSpanPx`/`doc(state)` like the rest of the editor. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `model.ts:388` already has `scaleSpanPx`, and every other reader goes through `doc(state)`. The live preview (one point plus cursor) needs the raw cursor, so a small shared helper taking two points, or `dist(...) / doc(state).mPerPx`, keeps one definition of the conversion.
- **apps/web/src/editor/Toolbar.tsx:80** — The status message has `role="alert"` inside a container that is already `aria-live="polite"`, so screen readers may announce it twice and assertively. *(accessibility)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Keep one live region. Either drop `role="alert"` (the polite region already announces the swap from hint to message) or move `aria-live` off the parent and keep the alert only for errors.
- **apps/web/src/editor/colors.ts:72** — `roomFill` is a hardcoded `rgba(10, 110, 140, 0.04)` while every other canvas colour comes from a token; `const t = read;` above it is a redundant alias. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The value is the primary colour at 4 % alpha, so it will not follow a change to `--fp-color-primary`. Add a token (for example `--fp-plan-room-fill`) with this value as its fallback, or derive it from `primary`. Use `read` directly instead of aliasing it to `t`.

## Reviewed files
- .code-reviews/brainx-review.md (deleted, replaced by this file)
- apps/web/src/editor/EditorCanvas.tsx
- apps/web/src/editor/Toolbar.tsx
- apps/web/src/editor/canvasDrafts.tsx
- apps/web/src/editor/canvasShapes.tsx
- apps/web/src/editor/colors.test.ts
- apps/web/src/editor/colors.ts
- apps/web/src/editor/dev/index.html
- apps/web/src/editor/dev/main.tsx
- apps/web/src/editor/dev/tokens.dev.css (skimmed: dev-only token copy)
- apps/web/src/editor/editor.css (skimmed for hardcoded values, `!important` and token use)
- apps/web/src/editor/fields.tsx
- apps/web/src/editor/icons.tsx
- apps/web/src/editor/keys.test.ts
- apps/web/src/editor/keys.ts
- apps/web/src/editor/panelItems.tsx
- apps/web/src/editor/panelTools.tsx
