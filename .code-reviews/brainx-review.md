---
diff_hash: dd7a199a2909cbed62c8b38381a6e92f17c9135ba48b41f143dcd8ae5ab50cf7
reviewed_at: 2026-12-08T12:04:55Z
---

## Summary

Stack: React (apps/web, react-three-fiber). Zooming through a wall now acts like walking through it. `wallPass.ts` adds `standInRoom`: if a room floor (`roomFloor`) lies under a spot 0.2 m past the wall, the camera stands there at eye height (1.6 m, kept under the ceiling) and orbits about the centre of that room's floor, with a fallback for narrow rooms. `ZoomMove` gets a `room` flag. `HouseViewer.tsx` blends the field of view to a wider lens (`ROOM_FOV` 72) during the glide when `room` is set, and back to 45 for other passes. `CameraRig` sets it back to 45 when the view is re-framed. The pass test now checks the standing position and target. `docs/plan.md` is updated to match. The old review file is replaced by this one. Re-review: `inRoom` added, a controls `change` listener restores the normal lens on leaving a room, and the room target is checked for line of sight and same-floor. Vitest (17/17) and `tsc --noEmit` pass.

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **apps/web/src/viewer/HouseViewer.tsx:256** — The wide 72° room lens only changes back to 45° on a re-frame or on another pass that doesn't end in a room. If the user leaves the room with ordinary orbit controls (wheel zoom-out, which moves the camera back out through the wall, or orbiting), they see the house from outside with the 72° lens until they press reset or change view or floor. *(correctness)*
  - status: fixed
  - dev_reasoning: N/A
  - ai_reasoning: `WallPassZoom` now listens to the controls' `change` event; when no glide is running, the lens is not 45 and `inRoom(house, camera.position)` is false, it sets `lens.current = FOV` and `useFrame` eases the FOV back. Wheel zoom-out or orbiting out of the room now restores the normal lens. A new pass clears `lens.current` so the two blends don't fight. `inRoom` is covered by a new test.

### Low (2)
- **apps/web/src/viewer/wallPass.ts:85** — The target is the centre of the room floor mesh's bounding box. For an L-shaped or U-shaped room, that point can sit outside the room, behind an inner wall. The narrow-room check only looks at distance and direction, so the camera can end up orbiting a point behind a wall. *(correctness)*
  - status: fixed
  - dev_reasoning: N/A
  - ai_reasoning: `standInRoom` now marks the target `blocked` if a line-of-sight ray from the eye to the room centre hits anything, or if a downward ray from the centre does not hit the same `roomFloor` mesh. Either case falls back to the 1.5 m look-ahead target, as suggested.
- **apps/web/src/viewer/wallPass.test.ts:20** — No tests cover the new branches: a pass where `standInRoom` returns null (walking out of the house, so the old landing path runs and `room` is unset, which is what restores the lens), the narrow-room look-ahead target, or the eye height being capped under a low ceiling. *(test-coverage)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Partly addressed. New tests cover walking out of the house (`room` undefined, lands outside) and `inRoom`. Still untested: the look-ahead fallback (narrow room, or the new blocked/L-shaped guard) and the eye height cap under a low ceiling. A fixture with a narrow or L-shaped room would cover the fallback.

## Reviewed files
- .code-reviews/brainx-review.md (previous review, deleted and replaced)
- apps/web/src/viewer/HouseViewer.tsx
- apps/web/src/viewer/wallPass.ts
- apps/web/src/viewer/wallPass.test.ts
- docs/plan.md
