---
diff_hash: f4bca9ef1094c8ae653909c25437c95c120775ad588504b2d03d470dea336360
reviewed_at: 2026-12-08T14:57:19Z
---

## Summary

Adds Home Assistant entity suggestions for devices: a pure ranking module (`apps/web/src/ha/suggest.ts`) that scores entities by room/area match, domain and kind words; a "Suggested for this room" group and a one-click "Suggested" box in the entity picker; a floor-level "Link N suggested entities" button backed by a new `setDeviceEntities` reducer action (one undo step); tests and docs. Stack: React (Vite, TypeScript). The reducer change is sound (`commitPlan` skips no-op plans, invalid ids are dropped, undo covered by a test). Two correctness gaps in the suggestion logic and one efficiency note.

## Findings

### Critical (0)

### High (0)

### Medium (2)
- **apps/web/src/ha/suggest.ts:84** — The "named for another kind" exclusion also drops entities in the kind's own domain. A `fan.bedroom_ceiling` or `fan.air_purifier` (no "fan" word, but "ceiling"/"air" are light/AC words) is never suggested for a fan, and `switch.led_strip` is never suggested for a switch, even though the domain itself says what the entity is. The rule is meant for generic domains (`input_boolean`, `switch` used as a light, `binary_sensor`), per the comment's own examples. Fix: apply it only when `!ownDomain` (or when the domain is not the kind's first domain), and add a test such as `fan.bedroom_ceiling` in area "Bedroom" being a strong fan suggestion. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Valid entities are silently missing from the suggestion list, the one-click "Suggested" box and the auto-link button. The picker still lists them by area, so linking by hand works, hence Medium rather than High.
- **apps/web/src/ha/AutoLinkButton.tsx:20** — `autoLinks` is documented to skip entities "linked on other floors" via `takenElsewhere`, but the only caller never passes it (and `DeviceSection`'s `taken` set is also floor-local). On a multi-floor project with repeated room names ("Bedroom", "Bathroom") matching one HA area, auto-link on the second floor links the same entity already used on the first floor. Either wire the other floors' linked entity ids through to `AutoLinkButton`/`EntityPicker`, or drop the unused parameter and its doc claim and note the limitation in `docs/ha-connect.md`. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The editor state only holds the current floor's plan (`FloorRef` is id/name/index), so the cross-floor dedupe the function advertises never happens in the app. Duplicate links are user-reversible (undo), so Medium.

### Low (1)
- **apps/web/src/ha/AutoLinkButton.tsx:20** — `autoLinks(plan, list)` reruns on every plan change (each wall edit or device drag step) while connected and re-tokenizes every entity name per unlinked device (devices x entities regex splits). With a few thousand HA entities and dozens of devices this is noticeable work per pointer move. Consider memoizing on `plan.devices`/`plan.rooms` instead of `plan`, or precomputing entity word sets once per entity list. *(efficiency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: No functional impact; only a potential UI lag on large HA installs.

## Reviewed files
- .claude/launch.json
- apps/web/src/editor/devices.test.ts
- apps/web/src/editor/devices.ts
- apps/web/src/editor/model.ts
- apps/web/src/editor/panelDevices.tsx
- apps/web/src/editor/panelTools.tsx
- apps/web/src/ha/AutoLinkButton.tsx
- apps/web/src/ha/EntityPicker.tsx
- apps/web/src/ha/ha.css
- apps/web/src/ha/index.ts
- apps/web/src/ha/suggest.test.ts
- apps/web/src/ha/suggest.ts
- docs/ha-connect.md
