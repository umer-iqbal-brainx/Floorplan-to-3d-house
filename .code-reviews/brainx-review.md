---
diff_hash: f7d0bde468bf4f297a20d0b43b2cc2a493fc66850013044ccd1968139ec2b312
reviewed_at: 2026-12-10T09:14:13Z
---

## Summary

Adds an optional "Sync floors and rooms to Home Assistant" step after a push. `apps/web/src/ha/rooms.ts` reads the HA floor, area, entity and device registries, plans (pure `planRoomSync`) which floors and areas to reuse by name or create, adds the floor name to room labels used on more than one floor, puts reused floorless areas on our floor, and gives linked entities their room as area only when neither the entity nor its HA device has one. `syncHaRooms` then runs the plan over the websocket. `PushPanel` gets a checkbox (on by default), runs the sync after the card is saved, reports a sync failure as a note rather than a failed push, and shows a `RoomsNote` summary. CSS for the checkbox and docs (`docs/ha-connect.md`) are updated. Tests cover the planner and the call order of the sync.

Stack: React (`apps/web`). Scope: all changes (already staged with `git add -A`). The previous review file belonged to the already committed b4c6936, so this is a fresh review. Verified locally: `apps/web` `vitest run src/ha` (6 files, 38 tests) passes and `tsc --noEmit` is clean. The push check already requires an admin account, which the registry calls need.

## Findings

### Critical (0)

### High (0)

### Medium (2)
- **apps/web/src/ha/rooms.ts:79** — `nameKey` (trim, collapse spaces, lowercase) is looser than Home Assistant's own name uniqueness rule for floors and areas (`normalize_name`: NFKD, casefold, all spaces removed), so names HA treats as the same are seen as different here. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Example: HA already has an area `Livingroom`, the plan has a room `Living room`. `haAreaByName` misses it, the planner chooses `create`, HA rejects `config/area_registry/create` because the name is in use, and `syncHaRooms` throws partway through. Every later area and every entity assignment is then skipped on each push, with only an HA error message shown. Matching HA's rule (for example `s.normalize('NFKD').toLowerCase().replace(/\s+/g, '')` for the key, keeping the display name as is) would reuse the existing area instead.

- **apps/web/src/ha/rooms.ts:88** — Plan floor names are not unique (the schema only enforces unique `index`, `packages/plan-schema/src/model.ts:314`), but `planRoomSync` gives each plan floor its own `create` step. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Two floors both named `Floor` (or `Upper`) with no matching HA floor produce two `config/floor_registry/create` calls with the same name; HA rejects the second, so the sync aborts before any area is created and fails the same way on every push. Dedupe floor steps by `nameKey(name)` (map later floors to the first one's HA floor) or make the HA name unique (for example add the level), and add a test for it.

### Low (1)
- **apps/web/src/ha/PushPanel.tsx:143** — While `syncHaRooms` runs (four registry reads plus one sequential websocket call per created floor, area and assigned entity), the panel still shows the last push step as running and gives no sign that the rooms sync is in progress. *(ux)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Functionally correct, the button stays disabled and the result appears at the end. On a large plan the save step seems to hang for a while. A short "Syncing floors and rooms" status (an extra step or a note) would make the wait clear.

## Reviewed files
- .code-reviews/brainx-review.md (previous review, replaced)
- apps/web/src/ha/PushPanel.tsx
- apps/web/src/ha/ha.css
- apps/web/src/ha/rooms.test.ts (run: pass)
- apps/web/src/ha/rooms.ts
- docs/ha-connect.md

Context used: apps/web/src/ha/entities.ts (`HaDevice`, `HaEntityEntry`), apps/web/src/ha/client.ts (`ws`), apps/web/src/ha/push.ts, packages/plan-schema/src/model.ts (floor validation).
