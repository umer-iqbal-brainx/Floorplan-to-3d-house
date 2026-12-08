---
diff_hash: 40387ded8cd8eae7306710f980b6c8ba56d93a335fda7a41d4669fa299e4022d
reviewed_at: 2026-12-08T09:55:22Z
---

## Summary

M3 device tool in the web editor. New `device` tool (key E) places lights, covers and sensors inside a room (`roomAt`, smallest containing room) and door sensors on a door opening (`doorOpeningNear`, one per door, room = the side the door swings into). `syncDoorDevices` runs in `commit` so door sensors follow their opening and are dropped when it is deleted or turned into a window; delete, drag (`moveDevice`, refuses positions outside every room), selection and undo are wired through the existing reducer and pointer hook. `DeviceShape` draws a fixed-size marker per kind (filled when linked, hollow and dashed when not). `panelDevices.tsx` adds the kind picker and the selected-device panel; `ha/EntityPicker.tsx` is a declared stand-in for the M3-B picker (typed entity id, validated against `HA_ENTITY_ID`). `.claude/launch.json` adds a preview config.

Stack: React (Vite, react-konva). No Redux/router in this app, so those sections of the React criteria do not apply. No secrets, no `dangerouslySetInnerHTML`; entity ids are validated in both the picker and the reducer. Checked against surrounding code: `withRooms` already re-homes devices when room ids change, `deleteOpenings`/wall deletion already drop door devices, `remapOpenings` keeps opening ids on a wall split, `scale.ts` scales device positions, and the schema refinements (room, opening references; door needs `openingId`) hold for every path tested.

Checks run: `tsc --noEmit` clean, `vitest run` 116/116 pass (19 files), prettier clean, eslint 0 errors (1 pre-existing `react-hooks/exhaustive-deps` warning at `keys.ts:148`, not in this diff). One Medium and three Low findings. `diff_hash` is the staged diff excluding `.code-reviews/`, matching the previous reviews' convention. The old `brainx-review.md` belonged to the already-committed M3-A work and is replaced by this fresh review.

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **apps/web/src/ha/EntityPicker.tsx:30** — The input text is seeded from `value` once (`useState(value ?? '')`) and never resynced. `DeviceSection` only remounts it on a device change (`key={d.id}`), so an undo/redo of `setDeviceEntity` leaves the old id in the box while the hint below says the opposite. Worse, the next blur calls `commit`, sees `next !== value` and dispatches the stale id again, silently re-doing what the user just undid and clearing the redo stack. Repro: type `light.kitchen`, press Enter (focus stays in the input), click the toolbar Undo (toolbar buttons `preventDefault` on mousedown, so focus is kept), then click the canvas: the device is linked again. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Resync the draft when the prop changes, e.g. track the last seen `value` in state and reset `text`/`error` when it differs (the "adjust state on prop change" pattern), or key the picker on `${d.id}:${d.entityId ?? ''}` in `panelDevices.tsx`. Even though M3-B will replace this file, the stand-in ships in this commit and the same contract should be checked in the replacement.

### Low (3)
- **apps/web/src/editor/devices.ts:46** — `nearestRoom` duplicates `nearestRoom` in `roomLabels.ts:87` (same loop over room centroids, one uses `dist`, the other `Math.hypot`). *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Export one of them (taking `readonly Room[]`) and reuse it, so the fallback rule for "which room owns this point" lives in one place.

- **apps/web/src/editor/canvasShapes.tsx:372** — The door badge passes `stroke={linked ? C.sheet : ink}` after spreading `body`, which already sets exactly that `stroke`. The override is a no-op and suggests the door marker differs from the others when it does not. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Drop the extra `stroke` prop.

- **apps/web/src/editor/panelTools.tsx:113** — The panel title is now a three-level nested ternary on `state.tool`; the React criteria ask for these to be flattened. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Use a small `Partial<Record<Tool, string>>` lookup (`{ wall: 'New walls', door: 'New doors', device: 'New devices' }[state.tool] ?? 'Plan'`).

## Reviewed files
- .claude/launch.json (dev preview config only)
- .code-reviews/brainx-review.md (replaced by this file)
- apps/web/src/editor/EditorCanvas.tsx
- apps/web/src/editor/PropertiesPanel.tsx
- apps/web/src/editor/Toolbar.tsx
- apps/web/src/editor/canvasShapes.tsx
- apps/web/src/editor/colors.ts
- apps/web/src/editor/devices.test.ts (run: passes)
- apps/web/src/editor/devices.ts
- apps/web/src/editor/editor.css
- apps/web/src/editor/icons.tsx
- apps/web/src/editor/keys.ts
- apps/web/src/editor/model.ts
- apps/web/src/editor/panelDevices.tsx
- apps/web/src/editor/panelTools.tsx
- apps/web/src/editor/useCanvasPointer.ts
- apps/web/src/ha/EntityPicker.tsx
- apps/web/src/ha/index.ts
