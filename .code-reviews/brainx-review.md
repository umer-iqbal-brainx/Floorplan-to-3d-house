---
diff_hash: 944f25f0440560e436776cb135250d04887ecf908dc2642471b2768e551b92b3
reviewed_at: 2026-12-08T12:51:18Z
---

## Summary

Click to toggle on the pushed floor3d-card. The card config now has `click: 'yes'`. Devices linked to an entity in a toggleable domain (`TOGGLE_DOMAINS`) get `gesture` entries calling `homeassistant.toggle` on the body mesh (except lights, which the card toggles by itself) and on every `deviceDetail` mesh. Their `rotate`/`color` entry gets `action: overlay` so the card's default click does not toggle a second time. Doors, sensors and covers are unchanged. Golden YAML files, tests and docs (ha-package.md, ha-connect.md) are updated. Stack: no marker in the table matched at the repo root (pnpm TypeScript monorepo; this package is a pure Node/browser library), so this was a generic review. `vitest` (16 passed) and `tsc --noEmit` pass for `packages/ha-card`.

The double-toggle avoidance depends on how floor3d-card runs default click actions (one per matching entry without `action`). The repo can't verify that; it relies on the manual Docker HA check recorded in docs/ha-package.md (2026-12-08).

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (2)
- **packages/ha-card/test/card.test.ts:197** — `expect(config.entities.length).toBe(5)` was loosened to `toBeGreaterThan(5)`. The test no longer catches extra or missing entries in the rich fixture. The exact count is known (7: five looks plus two light-base gestures), so asserting it would keep the check strict. *(test-coverage)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: A regression that adds duplicate gestures (the double-toggle risk this change is careful about) would still pass this assertion. The golden file does catch it, but this test exists to check the count directly.
- **packages/ha-card/src/config.ts:216** — The `details` index rebuilds the array with a spread on every append (`[...(idx.details.get(k) ?? []), o.name]`). The `doors` branch right below uses get-or-create plus `push`. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: No functional impact (a device has only a few detail meshes), but the two branches use different idioms in the same function for no stated reason.

## Reviewed files
- .code-reviews/brainx-review.md (deletion of previous review file; not reviewed)
- docs/ha-connect.md
- docs/ha-package.md
- packages/ha-card/src/config.ts
- packages/ha-card/test/card.test.ts
- packages/ha-card/test/golden/appliances.yaml
- packages/ha-card/test/golden/rich.yaml
- packages/ha-card/test/golden/two-floor.yaml
