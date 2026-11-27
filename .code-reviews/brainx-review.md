---
diff_hash: b9a33f2d9fa86d49bc2ef01b155c826e21c0b48ccd215e0d08e9bce9949e58c1
reviewed_at: 2026-11-27T14:33:12Z
---

## Summary

Adds the first M1 editor geometry code under `apps/web/src/editor/`: `geom.ts` (2D vector helpers, segment intersection, shoelace area, centroid, point-in-polygon, rounding) and `rooms.ts` (`findRoomPolygons`, which splits wall centrelines at crossings and T-junctions, merges points within `epsM`, prunes dangling edges and walks planar faces to return CCW room polygons), plus `rooms.test.ts` with 9 cases.

Stack: React (`apps/web/package.json`). The React criteria barely apply because these are pure TypeScript modules with no components or hooks; the general criteria drive this review. `tsc --noEmit` and `eslint src/editor` are clean, and the 9 tests pass. The face walk orientation (turn to the edge just clockwise of v->u, keep positive-area faces) is correct, and the spike removal in `cleanPolygon` handles wrap-around indices correctly. The findings below were confirmed by running throwaway inputs through `findRoomPolygons` (the probe test was deleted afterwards).

## Findings

### Critical (0)

### High (1)
- **apps/web/src/editor/rooms.ts:51** — Nearly collinear overlapping walls are never split, so the room they bound disappears. The parallel branch only runs when `|denom| <= 1e-12 * li * lj`, which in practice means exactly parallel. Two walls that overlap and differ by a tiny angle take the intersection branch, which finds the crossing far outside both segments and adds no split. The overlapping edges are never joined at a shared node. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Reproduced with `[w(0,0,3,0), w(2,0.001,4,0), w(4,0,4,2), w(4,2,0,2), w(0,2,0,0)]`. The 1 mm deviation is far inside the 0.02 m `epsM` tolerance, yet the result is `[]` instead of one 8 m² room. AI-extracted and hand-drawn walls will often be off by this much. Fix: treat a pair as collinear when the endpoints of each wall are within `eps` of the other wall's line (a distance check, not `denom`), or always add a split wherever an endpoint of one wall lies within `eps` of the other segment (`closestOnSegment` in `geom.ts` already does this). Add this case to the tests.

### Medium (1)
- **apps/web/src/editor/rooms.ts:163** — Wall loops that are not connected to anything (a column, shaft or chimney drawn as a free-standing rectangle inside a room) are wrongly counted as rooms, and the room around them reports the wrong area. The inner loop's CCW face is kept as a room. The enclosing room's face never includes the hole, because faces are walked per connected component. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Reproduced with a 6x4 room and a separate 1x1 loop inside it: areas `[24, 1]`, where a correct result is one room of 23 m² (or 24 with an explicit hole) and no 1 m² room. Either detect faces that lie inside another component's face (use `pointInPolygon` from `geom.ts`) and subtract them or attach them as holes, or document this as a known limitation and test for it so the editor does not rely on it.

### Low (2)
- **apps/web/src/editor/rooms.ts:23** — `rooms.ts` re-implements `sub`, `cross`, `dot`, the shoelace area and the segment intersection, all of which `geom.ts` in the same commit already provides. `geom.ts` is not imported anywhere, so it ships as dead code with no tests. *(maintainability)*
  - status: ignored
  - dev_reasoning: geom.ts is no longer in this commit (it lands with the editor modules that use it). rooms.ts stays self-contained on purpose: m1-geometry is moving it verbatim into packages/geometry, which cannot import from apps/web, so the few lines of vector maths are duplicated deliberately until then.
  - ai_reasoning: The header comment explains that `rooms.ts` stays dependency-free so it can move to `packages/geometry`. If that is the plan, move both files there together and have `rooms.ts` import `geom.ts`. Otherwise drop the unused helpers from `geom.ts` until something needs them. Either way, two copies of the same maths will drift apart.
- **apps/web/src/editor/rooms.ts:187** — `cleanPolygon` only removes a straight-through vertex when the normalised cross product is below `1e-9`. Merged nodes can be up to `epsM` off the line, so with realistic input the T-junction vertices are not removed. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: With a dividing wall drawn from `(2, 0.01)`, the result still has 4 vertices per room here because node merging snaps to the first point. A junction node created on the long wall first and then matched by a slightly off endpoint, though, leaves a vertex a few millimetres off the line, and the strict `1e-9` keeps it. The test "drops collinear vertices" only covers exact coordinates. Use a distance tolerance tied to `eps` (perpendicular offset of `cur` from `prev`-`next` below `eps`) instead of the angle threshold.

## Reviewed files
- apps/web/src/editor/geom.ts
- apps/web/src/editor/rooms.ts
- apps/web/src/editor/rooms.test.ts
