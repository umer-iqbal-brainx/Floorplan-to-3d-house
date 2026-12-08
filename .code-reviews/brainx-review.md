---
diff_hash: b1693cfd6569a83cfa6504774535ee23bd5b41657f2e4d3502696da8d2d6a65e
reviewed_at: 2026-12-08T13:58:51Z
---

## Summary

Stack: React (apps/web). Wall devices are now kept out of door and window spans when placed, moved, or switched to a wall mount: `wallSpotNear` takes the device's half width and `clearOfOpenings` pushes the spot to the nearest clear edge, or skips the wall when none is left. The canvas drag preview now runs `syncDevices` for vertex and opening drags so linked devices follow live, as they do on drop. New test covers a switch and a TV clicked in a doorway and a switch dragged into it. Vitest (19 passed) and `tsc --noEmit` pass.

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **apps/web/src/editor/devices.ts:434** — `syncDevices` re-projects wall devices with `faceSpot` only, not `clearOfOpenings`, so the new "no device in an opening" rule is only enforced on place/move/mount. Adding a door, dragging a door/window along a wall, or moving a vertex can still leave an existing switch or TV inside the opening span. *(correctness / consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `model.ts:212` runs `syncDevices` after every edit and the drag preview now calls it too, but the wall-device branch (lines 429-437) never checks openings. Example: place a switch at t = 2 m on a wall, then drag a 0.9 m door to t = 2 m; the switch stays at t = 2 m, hanging in the doorway, and nothing moves it out until the user drags the switch itself. Either apply `clearOfOpenings` (with `halfWidth(d)`) in `syncDevices`, choosing a fallback when it returns null, or document that the rule is placement-time only and add a test pinning that behavior.

### Low (0)

## Reviewed files
- apps/web/src/editor/devices.test.ts
- apps/web/src/editor/devices.ts
- apps/web/src/editor/useCanvasPointer.ts
