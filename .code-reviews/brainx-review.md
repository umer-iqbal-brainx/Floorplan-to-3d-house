---
diff_hash: c0923a7d27c643e1eb05845fc2517b2daf65295dd75bc72538c5880a096e3068
reviewed_at: 2026-12-10T13:35:20Z
---

## Summary

Stack: React (apps/web, `react` ^19) with TypeScript workspace packages (`packages/geometry`, `packages/plan-schema`). Scope: all changes (staged with `git add -A`). The previous review file belonged to the already-committed 7a19944, so this is a fresh review of the new diff.

Fixes the 9 deferred findings of the M3 merge review:
- Wall devices are kept whole inside the wall ends (`clampAlongWall`: `max(0.1, along/2)`, centred on a wall shorter than the device), in the 3D builder and in the editor (`faceSpot`, `clearOfOpenings`).
- Entity picker: Enter picks the highlighted option unless the typed text exactly matches a listed entity or nothing is highlighted (`enterAction`, pure and tested). The picker is keyed on the device id only and drops typed text itself when the value changes (undo and redo included), so picking keeps focus.
- Push panel: a failed dashboard list no longer leaves Push disabled; Overview stays usable.
- Push: the one-card check reads the dashboard back from HA after saving.
- `clientId` must be an http(s) origin plus `/` exactly; `normaliseHaUrl` reuses `HaUrlSchema`, so a query, fragment, path or user info is refused instead of dropped.
- Viewer: OrbitControls `change` only marks the camera as moved; the in-room raycast runs at most once per frame.
- `deviceCounts` removed; the Export panel uses `deviceLinks` from `ha/push`.

Checks run: `pnpm test` (all packages: 45 + 148 + 19 + 239 + 107 passed), `pnpm typecheck` clean, `pnpm lint` clean (one existing warning in `apps/web/src/editor/keys.ts`, not in this diff). Security: the `clientId` and HA URL validation is tighter than before; no new trust boundary.

Checked and found fine: `clearOfOpenings` uses the same clamp range as `faceSpot`, so a short wall still gets its centred spot; the set-state-during-render reset in `EntityPicker` runs after `error` is declared; the per-frame lens check still ignores camera changes during a glide.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (0)

## Reviewed files
- apps/web/src/editor/devices.test.ts
- apps/web/src/editor/devices.ts
- apps/web/src/editor/panelDevices.tsx
- apps/web/src/export/ExportPanel.tsx
- apps/web/src/export/haPackage.test.ts
- apps/web/src/export/haPackage.ts
- apps/web/src/ha/EntityPicker.tsx
- apps/web/src/ha/PushPanel.tsx
- apps/web/src/ha/client.test.ts
- apps/web/src/ha/client.ts
- apps/web/src/ha/linking.test.ts
- apps/web/src/ha/linking.ts
- apps/web/src/ha/push.test.ts
- apps/web/src/ha/push.ts
- apps/web/src/viewer/HouseViewer.tsx
- packages/geometry/src/devices.ts
- packages/geometry/src/index.ts
- packages/geometry/test/devices.test.ts
- packages/plan-schema/src/ha.ts
- packages/plan-schema/test/ha.test.ts
