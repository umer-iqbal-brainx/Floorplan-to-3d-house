---
diff_hash: f69652c61694a122071ce87797e31e8181e54ee26420c332d46b0fefffc67cf7
reviewed_at: 2026-12-10T12:03:46Z
---

## Summary

Stack: no marker in `packages/geometry` (TypeScript + three.js library, no React/NestJS/Express dependency), so this is a generic review (correctness, security, obvious bugs). Free-standing devices (and wall devices whose wall is gone) now flip their frame normal `n` so it points toward the centre of the room's bounding box, so a floor TV shows its screen to the room instead of to the nearby wall. A new `boxCentre` helper sits next to `longAxis`. A test moves the kitchen floor TV next to the north wall and checks that the screen is on the room side of the frame. Offsets match (`p` and `roomPolygon` both include `floor.offset`); the empty fallback polygon is guarded by `length > 2`; mirrored frames were already produced by the wall branch (`side = -1`), so winding is handled. Geometry tests pass (135/135). The previous review file is removed from the index as part of the new cycle. Scope: all changes (staged with `git add -A`).

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (1)
- **packages/geometry/src/devices.ts:321** — Bounding-box centre can point the wrong way in non-convex rooms *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: In an L-shaped or U-shaped room the bounding-box centre can sit outside the room, or on the far side of a wall from the device. A floor TV in one arm of an L can then turn its screen toward the inner corner wall. It is a cosmetic orientation choice with no data impact. A sturdier check: probe a short step along `+n` and `-n` with `pointInPolygon` (as the wall branch does with `ROOM_PROBE_M`) and keep the bbox centre only as the tie-breaker.

## Reviewed files
- .code-reviews/brainx-review.md (deleted, previous review cycle; not reviewed)
- packages/geometry/src/devices.ts
- packages/geometry/test/house.test.ts
