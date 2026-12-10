---
diff_hash: ce7caaef428f50b5139d3a5ca7250597eeab946cebc25d1a563647b5afcd423d
reviewed_at: 2026-12-10T09:19:58Z
---

## Summary

Stack: React (`apps/web/package.json`). `planRoomSync` no longer merges two same-name rooms on one floor into one HA area; the second gets a number (`Bedroom 2`). Adds a unit test and updates the HA docs, which now say floor3d-card levels were checked in the Docker Home Assistant on 2026-12-10 (a manual-check claim the reviewer cannot verify from the diff). `rooms.test.ts` passes (10/10). The previous review file is removed from the index as part of the new cycle.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (2)
- **apps/web/src/ha/rooms.test.ts:125** — The new test only checks area names, not that each `Bedroom` room maps to its own area, which is the point of the fix (devices in the second bedroom must be assigned `bedroom 2`). *(test-coverage)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Removing the `areaOfRoom` change while keeping the naming loop would still pass. Add a device to each Bedroom in the fixture (or a small local fixture) and assert `plan.assign` gives them different areas.
- **apps/web/src/ha/rooms.ts:136** — The number suffix depends on room order and is not checked against labels used later, so a room literally named `Bedroom 2` after two `Bedroom` rooms becomes `Bedroom 2 2`, and deleting or reordering a room shifts which room gets `Bedroom` vs `Bedroom 2` on the next push. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Nothing in HA is renamed or moved and entities with an area are skipped, so impact is cosmetic or a stale area left in HA. Reserving all base labels before numbering (two passes) would avoid the `Bedroom 2 2` case; order-stability could be noted in the doc comment if accepted.

## Reviewed files
- apps/web/src/ha/rooms.ts
- apps/web/src/ha/rooms.test.ts
- docs/ha-connect.md
- docs/ha-package.md
- docs/spikes/floor3d-card.md
- .code-reviews/brainx-review.md (deletion of previous review; not reviewed)
