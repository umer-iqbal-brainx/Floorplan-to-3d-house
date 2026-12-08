---
diff_hash: c3710b482626110df224256d623667bd23302f0aca35c2933cabe72e892c56e1
reviewed_at: 2026-12-08T14:03:14Z
---

## Summary

Sensors saved before mounts existed (no `mount`) now keep their old 8 cm box at 1.54 m instead of being read as ceiling sensors. `MOUNT_STORED` and `storedMount()` in plan-schema make new sensors always save their mount, and the editor (`placeDevice`, `setDeviceMount`, `syncDevices`) uses them. The device panel shows the mount choice with nothing selected for a legacy sensor. Geometry also clamps a wall device's stored point onto its wall segment, using the same 0.1 m end margin as the editor. Tests and docs are updated.

Stack: pnpm monorepo, React 19 (apps/web) with TypeScript packages. Applied the React criteria plus the general criteria. Package tests (geometry, plan-schema, web, ha-card) and `pnpm typecheck` pass.

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **apps/web/src/viewer/demo/Demo.tsx:44** — The demo sensor `d-sensor` has no `mount`, so after this change it is read as a pre-mount sensor and drawn as the legacy 8 cm box at 1.54 m, not the ceiling dome. The demo's stated purpose ("One fitting of each kind and mount") no longer holds. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `deviceMount()` now returns `undefined` for a sensor with no `mount` (`MOUNT_STORED`), and `deviceSpec`/`deviceParts` render that case with `cube()`. The demo file is not in the diff, but this change alters how it renders. Fix: add `mount: 'ceiling'` to `d-sensor`.

### Low (0)

## Reviewed files
- apps/web/src/editor/devices.test.ts
- apps/web/src/editor/devices.ts
- apps/web/src/editor/panelDevices.tsx
- docs/ha-package.md
- packages/geometry/src/devices.ts
- packages/geometry/test/house.test.ts
- packages/plan-schema/src/model.ts
- .code-reviews/brainx-review.md (staged deletion of the previous review; skipped)
- apps/web/src/viewer/demo/Demo.tsx (not in diff; read as an affected caller)
