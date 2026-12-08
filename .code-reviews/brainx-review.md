---
diff_hash: cc05c6f033e64870f4e31b33a61f257c7a0ef21e3e60ec12a541d62661777ed2
reviewed_at: 2026-12-08T11:49:07Z
---

## Summary

Replaces the single-box device placeholders in `packages/geometry` with detailed fittings: each device is one bound body mesh (one material per finish, so floor3d-card can recolour it) plus inert `deviceDetail` meshes named `<body>_<Part>`. Adds per-finish device materials, a `deviceDetail` node role, a local Frame/box/cylinder/lathe/extrude toolkit, updated golden output and tests, docs, and demo devices in the web viewer.

Stack: pnpm monorepo, no root marker; `apps/web` is React (react.md criteria applied to `Demo.tsx`); `packages/geometry` reviewed with general criteria (TypeScript + three.js).

Verified locally: `@floorplan/geometry` tests pass (130/130) and `pnpm -r typecheck` passes. The lathe and extrude normals are derived correctly and `TriangleSoup.tri` fixes the winding from them. Fan blades and hub are rotationally symmetric about the hub. Detail names go through `NameRegistry.unique`, so they cannot collide. `ha-card/config.ts` binds only `role === 'device'`, so details are never bound. No problems found with `viewMode.ts` role handling.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (6)
- **packages/geometry/src/devices.ts:326** — Light and sensor pick wall or ceiling geometry from whether the wall resolved (`wall`), while AC, TV and switch pick it from `mount`. A `mount: 'wall'` light whose `wallId` is missing or stale gets a ceiling dome (base ring on top, 0.1 m radius) floating at 2.0 m. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The editor's `syncDevices` keeps `mount: 'wall'` and `wallId` together, so this only affects hand-written or API-supplied plans (the schema allows a wall mount without `wallId`). Branch on `mount` for every kind, as the AC/TV/switch cases already do, so the fallback is a sconce or wall sensor that faces the room's long axis.
- **packages/geometry/src/devices.ts:360** — `Envelope.wall` is set at line 323 but no fitting builder reads it. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: This is a dead field. Remove it, or use it in the light and sensor dispatch above.
- **packages/geometry/src/devices.ts:530** — The wall sensor lens is a full sphere (r 0.028) centred 0.02 m in front of `back`, so it reaches 8 mm behind `back`. `back` is only 2 mm in front of the wall face (`WALL_GAP_M`), which puts the bound body about 6 mm inside the wall. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The overlap is hidden inside the wall solid, so it has no visual effect. However, it pushes the bound body's bounding box past the wall face, unlike every other wall fitting. Centre the lens at `back + 0.028` or further out, or use a hemisphere profile.
- **packages/geometry/src/index.ts:10** — `deviceParts` is now a public export, but its return and argument types (`DeviceParts`, `DevicePart`, `DevicePlacement`, `DeviceFinish`) are not exported, and nothing outside the package uses it. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The old `deviceSoup` was internal. Either keep `deviceParts` internal, or export its types too so consumers can name them.
- **apps/web/src/viewer/demo/Demo.tsx:18** — The demo tube light is at (3, 4) in `r-living`, the same spot as the fixture's existing ceiling light `d-living`. The 1.2 m tube and the 0.2 m dome intersect under the ceiling. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: This is only the demo harness, but the overlap hides both fittings, which defeats the purpose of showing one of each kind. Move the tube, for example to (3, 6).
- **packages/geometry/test/house.test.ts:266** — The floor TV height assertion dropped from 3 decimals to 1 (`toBeCloseTo(0.9, 1)`), which now accepts errors up to about 0.05 m. *(test-coverage)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The screen's centre is 0.905 m by construction (inset 0.022 below, 0.012 above). Assert the envelope (`tvf.all`, frame included) at 0.9 with 3 decimals, or assert 0.905 exactly, so a regression in floor-TV placement is still caught.

## Reviewed files
- apps/web/src/viewer/demo/Demo.tsx
- docs/ha-package.md
- packages/geometry/src/devices.ts
- packages/geometry/src/house.ts
- packages/geometry/src/index.ts
- packages/geometry/src/materials.ts
- packages/geometry/src/mesh.ts
- packages/geometry/test/golden/two-floor.txt
- packages/geometry/test/house.test.ts
