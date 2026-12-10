---
diff_hash: 3119a84b10b444cfb79e910700e51376bd01ea1394cff75caaeceff6e656c90b
reviewed_at: 2026-12-10T12:33:30Z
---

## Summary

Stack: NestJS (apps/api `@nestjs/core`), with TypeScript packages. Scope: all changes (staged with `git add -A`).

Documentation only. The HA package README (`readme.ts`) now describes what each bound device does in the card and adds a "Using the card" section (click to toggle, drag/zoom, front wall hides devices at the opening view, level buttons). `docs/ha-package.md` records the opening-view limitation and the small click targets for switches and sensors. No code or behaviour changes. Claims were checked against `packages/ha-card/src/config.ts` (`TOGGLE_DOMAINS`, `COLOR_CONDITIONS`, `bindLook`); two small wording inaccuracies found.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (2)
- **apps/api/src/ha-package/readme.ts:55** — "sensors ... change colour with their state" is broader than the binding: only `binary_sensor` entities get a colour binding; a temperature or humidity `sensor` entity is bound to nothing (`bindLook` returns `[]`). *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: A user who binds `sensor.living_temperature` will expect a colour change and see none. Say "on/off sensors (binary_sensor)" or similar, matching the existing note for door sensors.
- **apps/api/src/ha-package/readme.ts:60** — "Click a light, fan, AC, TV, switch or cover to turn it on or off" holds only when the bound entity's domain is in `TOGGLE_DOMAINS`, and for a cover the toggle opens or closes it rather than turning it on or off. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: E.g. a switch placeholder bound to a `sensor.*` or `binary_sensor.*` entity gets no gesture, so the click does nothing. Minor; consider "turn it on or off (covers open or close)" and noting the click works for controllable entities.

## Reviewed files
- apps/api/src/ha-package/readme.ts
- docs/ha-package.md
- .code-reviews/brainx-review.md (deleted previous review; not reviewed)
