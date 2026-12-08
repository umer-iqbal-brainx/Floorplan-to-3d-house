---
diff_hash: 8388c1d758a0d404ef7702563378830b3694f0c2358d965a2d101688b9d058ac
reviewed_at: 2026-12-08T11:13:21Z
---

## Summary

M3-A appliance devices. `plan-schema` adds kinds `fan`, `ac`, `tv`, `switch`, optional `mount` (`ceiling`/`wall`/`floor`), `wallId` and light `variant` (`bulb`/`tube`), with cross-field validation and `DEVICE_KIND_DOMAINS` (for the m3-connect picker). `geometry` moves placeholder sizing into a new `devices.ts` (wall devices sit on the wall face, fans are two crossed blades). `ha-card` binds fans with `type3d: rotate` and AC/TV/switch/binary sensors with `type3d: color`; wall lights use `vertical_alignment: middle`. The editor gains mount/fitting pickers, wall placement and dragging, `setDeviceMount`/`setDeviceVariant` actions, and `syncDoorDevices` becomes `syncDevices` (keeps wall devices on their wall, falls back when the wall is deleted). Docs updated. The previous review file deletion is part of the staged set.

Stack: no marker at the monorepo root; `apps/web` is React (react.md applied to `apps/web`), packages reviewed with the general criteria. No security concerns: no new inputs cross a trust boundary beyond the schema, which validates the new fields.

## Findings

### Critical (0)

### High (1)
- **apps/web/src/editor/devices.ts:364** — `syncDevices` re-derives a wall device's side from its stored position (`faceSpot(w, d.position)`), so moving a wall toward the device's room by at least half its thickness flips the device to the other face. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `faceSpot` picks the side by the sign of `(p - a) · left`. Example: wall (0,0)-(4,0), 0.15 m thick, TV stored at (2, 0.075) on the north (room) side. Drag the wall to y = 0.2: the stored point is now south of the centreline, so the TV is snapped to y = 0.125 on the south face, outside its room, while `roomId` still names the north room. `geometry/src/devices.ts:128` uses the same side test, so the 3D placeholder and the HA card also show it on the wrong side. The new test only moves the wall away from the room (y = -0.5), which hides this. Fix: choose the face whose probe lands in `d.roomId` (as `roomOffFace` does on placement), or keep the side from the pre-edit wall, and add a test that moves the wall into the room.

### Medium (0)

### Low (1)
- **apps/web/src/editor/canvasShapes.tsx:358** — Wall-mounted markers (tube light, AC, TV, switch) are always drawn axis-aligned, so on a vertical wall the 22 px tube / 20 px AC marker lies across the wall instead of along it; the 3D placeholder is oriented along the wall. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Cosmetic. Rotate the shape by the wall angle when `d.wallId` is set (the wall is available from the plan). Same idea applies to the floor TV / ceiling AC in `geometry/src/devices.ts:120`, which are fixed to world x regardless of the room.

## Reviewed files
- .code-reviews/brainx-review.md (deleted, previous review)
- apps/web/src/editor/Toolbar.tsx
- apps/web/src/editor/canvasShapes.tsx
- apps/web/src/editor/devices.test.ts
- apps/web/src/editor/devices.ts
- apps/web/src/editor/editor.css
- apps/web/src/editor/icons.tsx
- apps/web/src/editor/model.ts
- apps/web/src/editor/panelDevices.tsx
- apps/web/src/editor/panelTools.tsx
- apps/web/src/ha/EntityPicker.tsx
- docs/ha-package.md
- docs/plan.md
- packages/geometry/src/devices.ts
- packages/geometry/src/house.ts
- packages/geometry/src/index.ts
- packages/geometry/test/house.test.ts
- packages/ha-card/src/config.ts
- packages/ha-card/test/card.test.ts
- packages/ha-card/test/golden/appliances.yaml (golden snapshot, skimmed)
- packages/plan-schema/src/model.ts
- packages/plan-schema/test/schema.test.ts
