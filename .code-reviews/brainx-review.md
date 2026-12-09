---
diff_hash: 7245021c6f42d1ad4961b93df738f955bbbcbc2ba1cfe2612c7c517b1ac2f353
reviewed_at: 2026-12-09T13:41:29Z
---

## Summary

Adds smart-home device reading to the AI floor plan pipeline. The extraction prompt (code and `docs/ai-extraction-prompt.md`), JSON output schema and zod raw schema gain a `devices` array (light, fan, ac, tv, switch, sensor, cover with mount, variant, label, confidence); old answers without devices still parse via `.default([])`. `rescale` and `toPlan` carry devices through to plan coordinates, the pass-2 overlay draws them as green dots, and `toPlanDoc` maps them to plan-schema `Device`s through a new `placeDevice` helper: room by point-in-polygon (else nearest centroid), mount validated against `DEVICE_MOUNTS`, wall-mounted devices snapped onto the nearest wall face within 0.5 m, with fallbacks to the kind's other mount or a drop for switches. The web draft summary counts devices. Stack: NestJS (`apps/api`) plus the React web app (`apps/web`). Scope: all changes (staged with `git add -A`). `tsc --noEmit` passes for both apps; `detection.mapping`, `detection.postprocess` (37 tests) and `draft.test.ts` (6 tests) pass. The previous review file is staged for deletion, so this is a fresh review.

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **apps/api/src/detection/to-plan-doc.ts:220** — `placeDevice` picks the room and the wall side independently, so a wall-mounted device can end up on the face of the neighbouring room while `roomId` points at the other room. *(correctness)*
  - status: resolved
  - dev_reasoning: Fixed: the room is now picked from a probe point just in front of the chosen wall face, so room and side always agree. Test added for this exact case.
  - ai_reasoning: Switches, TVs and AC units are usually drawn right on the wall line, so Claude's centre point often falls inside the wall thickness. Room polygons are inner corners, so such a point is in no room and the room comes from the nearest centroid. `nearestWallFace` then picks the side from the point's own sign relative to the centreline (only falling back to the room centroid when it is exactly 0). Example: wall (0,0)-(4,0), thickness 0.2, a small room A above (centroid y=1.55) and a large room B below (centroid y=-3). A switch at (2,-0.01) gets `roomId` A (nearest centroid) but is placed at y=-0.1, on B's face. The editor then shows a room A device hanging in room B. Fix: when the point is within half the wall thickness of the centreline (or on the side away from the chosen room), choose the side facing the chosen room's centroid; or choose the room after snapping, from the snapped position.

### Low (0)

## Reviewed files
- .code-reviews/brainx-review.md (deleted; previous review)
- apps/api/src/detection/detection.service.ts
- apps/api/src/detection/image.ts
- apps/api/src/detection/postprocess.ts
- apps/api/src/detection/prompt.ts
- apps/api/src/detection/raw-schema.ts
- apps/api/src/detection/to-plan-doc.ts
- apps/api/src/detection/types.ts
- apps/api/test/detection.mapping.test.ts
- apps/api/test/detection.postprocess.test.ts
- apps/api/test/fixtures/claude-two-rooms.json
- apps/web/src/ai/draft.test.ts
- apps/web/src/ai/draft.ts
- docs/ai-extraction-prompt.md
