---
diff_hash: fb60ab0efc790fbe624dbaeeb1e4ce8ed56e79885401effd85abf173416b5cb4
reviewed_at: 2026-12-10T09:06:32Z
---

## Summary

Makes each floor a floor3d-card level. `buildExportScene` gains a `levels` option (off by default) that prefixes every node under each `Floor_N` group, the group included, with `lvlNNN` by its position from the bottom; `House` and `Roof` stay unprefixed. `levelPrefix`, `stripLevelPrefix` and `LEVEL_PREFIX` are exported from `@floorplan/geometry`. `HA_GLB_OPTIONS` turns `levels` on, the card config adds `initialLevel: 0` and `hideLevelsMenu: 'no'` (golden YAML updated), and the API's stale-export check (`glbNodeNames`) strips the prefix before comparing `object_id`s, so older unprefixed exports still pass. `buildCardConfig` still reads names from `buildHouse` (no prefixes), so `object_id`s stay plain, which matches the card stripping the 6 characters on load. Docs (export, ha-package, floor3d-card spike rule 7) are updated.

Stack: NestJS (`apps/api`) plus TypeScript packages (`packages/geometry`, `packages/ha-card`). Scope: all changes (already staged with `git add -A`). The existing review file belonged to the already committed ac79a74, so this is a fresh review. Verified locally: geometry + ha-card tests (135 + 19) pass, `apps/api` `test/ha-package.test.ts` (9) passes, `pnpm -r typecheck` is clean. Other `HA_GLB_OPTIONS` consumers (`apps/web/src/export/haPackage.ts`, `apps/web/src/ha/PushPanel.tsx`) only export and upload/push the GLB and do no name checks of their own, so they need no change.

Note (not a finding, already disclosed in `docs/ha-package.md` and the spike doc): the level rules come from reading the card v1.5.3 source and are not yet checked in a running Home Assistant. Because `levels` is now on by default for the HA export, a mismatch with the real card (for example, if it did not strip the prefix) would break every binding, so the Docker Home Assistant check is worth doing before release.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (1)
- **packages/ha-card/test/card.test.ts:238** — The test rebuilds the level prefix inline (`` `lvl${String(level).padStart(3, '0')}` ``) instead of using the `levelPrefix` helper exported from `@floorplan/geometry`, which the same file already imports from (`stripLevelPrefix`) and which `packages/geometry/test/export.test.ts` uses. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Duplicates the prefix format in a second place; if the format ever changes, this assertion would need a separate edit. Import `levelPrefix` alongside `stripLevelPrefix` and write `expect(prefixes![0], e.object_id).toBe(levelPrefix(level))`. No functional impact.

## Reviewed files
- .code-reviews/brainx-review.md (previous review, replaced)
- apps/api/src/ha-package/package.ts
- apps/api/test/ha-package.test.ts
- docs/export.md
- docs/ha-package.md
- docs/spikes/floor3d-card.md
- packages/geometry/src/export/index.ts
- packages/geometry/src/export/scene.ts
- packages/geometry/test/export.test.ts
- packages/ha-card/src/config.ts
- packages/ha-card/src/index.ts
- packages/ha-card/src/model.ts
- packages/ha-card/test/card.test.ts
- packages/ha-card/test/golden/appliances.yaml
- packages/ha-card/test/golden/rich.yaml
- packages/ha-card/test/golden/two-floor.yaml
