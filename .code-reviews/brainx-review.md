---
diff_hash: 386e0c21600fcc44c74993d48f5670785dfd6078649dd71a8091a2262095d53f
reviewed_at: 2026-11-27T14:53:58Z
---

## Summary

Stack: React (Vite + react-three-fiber). Adds `roofWarnings()` in `viewMode.ts`, which reads the `warnings` array that `buildHouse` stores on the Roof node's `userData`, and shows those warnings in a status banner over the 3D viewer, with a unit test and CSS. The data flow matches `packages/geometry/src/house.ts:136`, the CSS uses the existing theme variables, and the `viewMode` tests pass (5/5). Two medium findings: the banner can show while the roof is hidden, and list keys can collide.

## Findings

### Critical (0)

### High (0)

### Medium (2)
- **apps/web/src/viewer/HouseViewer.tsx:58** — The banner's visibility depends only on `showRoof`, but `applyViewMode` hides the roof whenever a floor other than the top floor is selected. With "Show roof" on and a lower floor selected, the banner says "Roof: ..." about a roof that is not on screen. *(consistency)*
  - status: fixed
  - dev_reasoning: Banner now uses isRoofVisible(project, mode, showRoof), the same rule applyViewMode uses, so it only shows when the roof is on screen. Test added.
  - ai_reasoning: Use the same `roofVisible` rule (`showRoof && (mode === 'all' || selected floor is the top floor)`). One way is a small `isRoofVisible(project, mode, showRoof)` helper in `viewMode.ts` that both `applyViewMode` and the banner call, so the two rules cannot drift apart.
- **apps/web/src/viewer/HouseViewer.tsx:61** — `key={w.code}` assumes each warning code appears once. The `RoofWarning` contract (`packages/geometry/src/roofStub.ts:21`) does not promise this, and the real m1-roof builder could report the same code more than once (for example per roof section). Repeated codes give duplicate React keys, which log warnings and can drop or mix up list items. *(correctness)*
  - status: fixed
  - dev_reasoning: Keys are the list index now; warnings are a static list per build, never reordered.
  - ai_reasoning: The list is static per house, so `key={`${w.code}-${i}`}` (with the index) is safe. Another option is to make code uniqueness part of the `RoofWarning` contract and test it.

### Low (0)

## Reviewed files
- .code-reviews/brainx-review.md (deleted previous review; not reviewed)
- apps/web/src/viewer/HouseViewer.tsx
- apps/web/src/viewer/viewMode.test.ts
- apps/web/src/viewer/viewMode.ts
- apps/web/src/viewer/viewer.css
