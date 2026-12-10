---
diff_hash: 4cb47aedc590ab197c64466d8edcfecd32096db7cd4f7cf57b4b034c0f1f7ca6
reviewed_at: 2026-12-10T12:18:21Z
---

## Summary

Stack: React (apps/web), with TypeScript packages (geometry, ha-card). Scope: all changes (staged with `git add -A`).

HA room sync now places the HA device (not the entity) in its area when the entity has a device, avoids putting one HA device in two rooms, and keeps going when HA refuses a single update (reported as `failed` with HA's message, shown as a warning in the push panel). Covers get a 20 cm placeholder, a teal colour binding while open/moving, and a toggle gesture; docs and golden YAML updated. Affected tests pass (169/169 across rooms, ha-card, geometry).

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **apps/web/src/ha/PushPanel.tsx:375** — When every assignment fails and nothing else changed, the note reads "Floors and rooms: already up to date. Home Assistant did not let us place ...", which contradicts itself. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `parts` is empty when all `assign` steps land in `skipped` with reason `failed`, so the fallback "already up to date" is printed next to the failure sentence. Use a different fallback (or omit it) when `failed.length > 0`.

### Low (3)
- **apps/web/src/ha/rooms.ts:189** — An entity skipped because a sibling entity of the same HA device is going to another room is reported as `has-area`, so the panel says it "already had an area in Home Assistant and kept it", which is not true: it had none and now follows its device into the sibling's room. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Consider a distinct reason (e.g. `device-elsewhere`) or wording that covers this case, so the user knows why the device did not land in the drawn room.
- **apps/web/src/ha/rooms.ts:275** — The catch swallows every error, including a dropped WebSocket, so a connection loss mid-loop turns into N `failed` entries with the same message instead of the single "floors and rooms were not synced" error the panel showed before. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Only catch HA command refusals (objects with a `code`), or stop the loop on a connection error, so a transport failure is reported once.
- **apps/web/src/ha/PushPanel.tsx:378** — With several refused updates only the first HA message is shown, joined to all entity ids, which implies they all failed for the same reason. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Show the message per entity, or only claim a shared reason when the messages match.

## Reviewed files
- .code-reviews/brainx-review.md (deleted, previous review file; not reviewed)
- apps/web/src/ha/PushPanel.tsx
- apps/web/src/ha/rooms.test.ts
- apps/web/src/ha/rooms.ts
- docs/ha-connect.md
- docs/ha-package.md
- packages/geometry/src/devices.ts
- packages/ha-card/src/config.ts
- packages/ha-card/test/card.test.ts
- packages/ha-card/test/golden/appliances.yaml
