---
diff_hash: 8edd094d20f8a3a573c8fd67d466cb158debf9649d257fdead13e2dbe9f0dced
reviewed_at: 2026-12-08T17:19:05Z
---

## Summary

Resizable, foldable panes for the project screen (React stack, `apps/web`). Adds a shared `Splitter` (WAI-ARIA window splitter), `FoldButton` and `Rail` components; wires them into `ProjectWorkspace` (project sidebar, plan / 3D split) and `PlanEditor` (properties panel), backed by the existing persisted `useLayout` store. The plan editor stays mounted when folded with its shortcuts disabled; the 3D viewer redraws synchronously on resize to avoid blank frames; grid layouts move to flex driven by CSS custom properties. Hooks are called before the early return, effects clean up, and no security-relevant surface is touched. Findings are limited to drag-end state sync and a few inconsistent limits/labels.

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **apps/web/src/layout/Splitter.tsx:73** — Drag end can leave the pane at a size that differs from the saved layout. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: During a drag, `onPreview` writes the CSS variable (`--ws-sidebar`, `--pe-panel-w`, `--plan-share`) straight to the DOM from a rAF. `end()` cancels the pending frame and only calls `onCommit` when `d.last !== d.size`. If the user drags away and back to the start width, the last preview frame (the start width) can be cancelled on release and no commit runs. The DOM keeps an intermediate value, and React does not rewrite it because the `style` prop value did not change. The same happens when `onCommit` clamps to the value already in state. The pane then shows one width while the layout (and `aria-valuenow`) says another, until something else changes that value. Fix: in `end()`, call `props.onPreview(d.last)` synchronously before the commit check, or restore the committed value when nothing is committed.

### Low (3)
- **apps/web/src/layout/Splitter.tsx:112** — `pointercancel` commits the drag instead of reverting it. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `onPointerCancel` and `onLostPointerCapture` both go through `end()`, which commits `d.last`. A cancelled pointer (the browser takes over the gesture, or a system interruption) saves whatever width the pointer had reached. That is rare with `touch-action: none`, but it is usually better to restore `d.size` via `onPreview` on cancel and commit only on `pointerup`.
- **apps/web/src/editor/editor.css:216** — CSS minimums don't match the JS limits for the properties panel and canvas. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `.pe-side` has `min-width: 200px`, but `PANEL.min` is 220. `.pe-canvas` (line 194) has `min-width: 160px`, but `MIN_CANVAS_PX` is 240. When the body is narrow, flex can shrink the panel below 220. `measure()` then reports `size` below `min`, so the first pointer move or arrow press jumps the panel to 220. Align the CSS values with the constants, or derive one from the other.
- **apps/web/src/layout/Splitter.tsx:171** — Rail tooltip lowercases the whole label, including user content. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `title={`Show ${props.label.toLowerCase()}`}` turns "Plan: Ground Floor" into "Show plan: ground floor" and "3D model" into "Show 3d model". Lowercase only the first character, or pass the tooltip text in explicitly.

## Reviewed files
- .code-reviews/brainx-review.md (deletion of previous review; not reviewed)
- apps/web/src/editor/PlanEditor.tsx
- apps/web/src/editor/editor.css
- apps/web/src/editor/keys.ts
- apps/web/src/layout/Splitter.tsx
- apps/web/src/layout/layout.css
- apps/web/src/layout/layoutState.ts
- apps/web/src/projects/ProjectWorkspace.tsx
- apps/web/src/styles.css
- apps/web/src/viewer/HouseViewer.tsx
