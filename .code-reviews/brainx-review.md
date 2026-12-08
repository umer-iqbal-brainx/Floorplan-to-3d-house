---
diff_hash: 8a248898ae271389c36de7564502991c900c70c2b011d356a8c8964a8971ca6f
reviewed_at: 2026-12-08T11:52:23Z
---

## Summary

Stack: React (apps/web, react-three-fiber). Adds wheel "zoom through walls" to the 3D viewer: `wallPass.ts` decides, per zoom-in wheel step, whether to glide through a wall right under the cursor ("pass") or move camera and orbit target forward together when orbit zoom would stall ("fly"). `HouseViewer.tsx` adds a capture-phase wheel listener (`WallPassZoom`) that runs before OrbitControls, a 320 ms eased glide in `useFrame` (instant under reduced motion), and turns on `zoomToCursor`. Unit tests cover pass, far wall, fly and floor cases. `docs/plan.md` updated to describe the behaviour. The previous review file is replaced by this one.

## Findings

### Critical (0)

### High (0)

### Medium (2)
- **apps/web/src/viewer/wallPass.ts:73** — When no far face is found within `MAX_THICKNESS_M` (1.2 m), the fallback lands the camera 0.25 m + 0.4 m past the near face, which can be inside the wall. This happens when zooming down onto the top of a wall (roof and ceilings hidden, or Plan view): the wall is ~2.7 m tall, so the back ray never reaches its bottom. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Verified against `twoFloorFixture` (ground floor, no roof): `zoomStep` from (0, 3.4, -4) and (0.1, 3.4, -4) looking straight down returns `kind: 'pass'` with position (x, 1.7, -4), inside the west wall. The camera then sits inside the wall mesh, where one-sided faces are invisible, which looks broken. Suggested fix: return null (let orbit zoom handle it) when no exit face is found, instead of guessing a thickness, or only pass when the hit face normal is roughly horizontal (wall sides) or the role is roof/ceiling.
- **apps/web/src/viewer/HouseViewer.tsx:199** — In Plan (top-down) mode, a pass near the edge of the screen (horizontal part of the ray > `LEVEL_ABOVE`) levels the view to near-horizontal, but rotation is disabled in Plan mode (`enableRotate={!topDown}`). The user is left with a tilted, non-top-down view they cannot rotate back from, short of the reset button. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `WallPassZoom` does not know about `topDown`, and `zoomStep` always levels the view for shallow-enough rays. With FOV 45, rays toward the screen corners exceed 0.35 horizontal, so this is reachable after zooming down close to a roof or wall top in Plan view. Suggested fix: pass `topDown` into `WallPassZoom` and either skip wall pass in Plan mode or keep the view straight down (target directly below the landing point).

### Low (1)
- **apps/web/src/viewer/HouseViewer.tsx:230** — A glide in progress is not cancelled when `CameraRig` re-frames (floor change, Plan toggle, reset). If the user clicks reset or switches floor within the 320 ms glide, the remaining glide frames override the new framing. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `glide.current` is only cleared when it completes. Small window and self-correcting with another reset, hence Low. Suggested fix: clear `glide.current` when the `house` / fit key changes, or let `CameraRig` signal a re-frame.

## Reviewed files
- .code-reviews/brainx-review.md (previous review file, replaced; not reviewed)
- apps/web/src/viewer/HouseViewer.tsx
- apps/web/src/viewer/wallPass.ts
- apps/web/src/viewer/wallPass.test.ts
- docs/plan.md
