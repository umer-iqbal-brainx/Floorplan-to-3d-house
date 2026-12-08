---
diff_hash: 04997ba8137aca1b819c42ce4654904c028bde3750522d57443c171c6e2ce1e0
reviewed_at: 2026-12-08T17:27:07Z
---

## Summary

CSS-only change (React stack, `apps/web`). Adds a `@container (max-width: 560px)` block to the plan editor so that, in a narrow plan pane, the properties panel stacks under the drawing area (splitter hidden, rail and fold arrows rotated, status line stacked). Clips `.pe-body` overflow. In `styles.css`, narrows the stacked-pane arrow rotation selector to the pane toolbar fold button (so the properties-panel fold button is no longer double-rotated by the viewport rule) and gives the plan pane a 640px basis on phone widths so the stacked editor has room. No security-relevant surface. One layout gap: the 640px height is tied to the viewport breakpoint, but the narrow-pane layout is tied to the container width, and the two do not line up between 761px and 1000px.

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **apps/web/src/styles.css:796** — The plan pane only gets the taller 640px basis at viewport widths of 760px or less, but the editor switches to the stacked layout whenever the plan pane is 560px or narrower, which also happens between 761px and 1000px. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Between 761px and 1000px the sidebar stays beside the panes (288px default, up to 480px) while the plan and 3D panes stack, so the plan pane is about 450 to 700px wide and often hits the `@container (max-width: 560px)` rule in `editor.css:535`. In that band the plan pane keeps `flex: 1 0 320px` from the 1000px media block. The stacked editor needs about 44 (pane toolbar) + editor toolbar + 240 (`.pe-canvas` min-height) + the stacked status line, which is more than 320px. `.pe-side` (`flex: 0 1 auto`, `min-height: 0`) is the only item that can shrink, and `.pe-body` now has `overflow: hidden`, so the properties panel gets squeezed to little or no height and becomes effectively unusable. Example: a 900x768 window with the default sidebar. Fix: give the plan pane enough height whenever the panes are stacked (move the 640px basis into the 1000px block, or use a `:has()`/container-based rule), or lower the canvas min-height so the panel keeps space.

### Low (0)

## Reviewed files
- apps/web/src/editor/editor.css
- apps/web/src/styles.css
- .code-reviews/brainx-review.md (deletion of the previous review file; not reviewed)
