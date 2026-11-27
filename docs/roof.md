# Roof generation (M1-D)

Code: `packages/geometry/src/roof/`. Tests: `packages/geometry/test/roof.test.ts`.

## API

```ts
import { buildRoof } from './roof/index.js';

const { roof, ceiling, warnings } = buildRoof(outline, project.roof, topElevationM);
```

The module is internal to `@floorplan/geometry` for now: the scene builder (m1-geometry, M1-C)
imports it from `./roof/index.js` and decides whether to re-export it from the package entry
point. `apps/web` gets the roof through the built house scene, not by calling `buildRoof`.

- `outline`: top floor exterior outline in plan metres (x right, y up). Either winding; it is
  cleaned first. Not offset by the overhang (buildRoof does that).
- `settings`: `RoofSettings = Roof & { gableEdges?, flatThicknessM?, parapetHeightM? }`.
  `project.roof` is accepted as is.
  - `gableEdges`: indices of input edges (edge i runs from `outline[i]` to `outline[i+1]`) that
    become gable ends. Omitted: picked automatically.
  - `flatThicknessM`: default 0.2. `parapetHeightM`: default 0 (none).
- `topElevationM`: world Y of the top of the top floor walls. The roof planes pass through the
  outer face of the walls at this height; with an overhang the eaves sit lower by
  `overhang * tan(pitch)`.
- Returns world coordinates: Y up, plan (x, y) becomes (x, Y, -y). Meshes have identity
  transforms and baked vertices, one `MeshStandardMaterial` each.
  - `roof` (group `Roof`): `Roof_Surface` (slopes, double sided, or the flat slab),
    `Roof_Gables` (vertical gable walls, clipped at the wall top), `Roof_Parapet`.
  - `ceiling` (group `Ceiling_Roof`, hip and gable only): `Ceiling_Roof_01`, the roof planes over
    the wall outline, 5 cm below the roof, facing down.
  - `warnings`: `{ code, message }[]` for the UI. **buildRoof never throws.**

## Pipeline

1. **Clean the outline** (`cleanOutline`): drop non-finite input, merge points closer than 5 mm,
   remove collinear points (deviation under 5 mm) and zero-width spikes, make it
   counter-clockwise, reject self-intersections with a message naming the edges. Keeps a map from
   cleaned edges to input edges so `gableEdges` survive cleanup.
2. **Choose edge weights.** Hip: every edge 1. Gable: gable ends 0 (they do not move, so their
   face is vertical), the rest 1. Automatic gable ends: the edges whose hip face is a triangle
   (wing ends), shortest first, never two neighbours. A square gets two opposite gables.
3. **Overhang** (`offsetOutline`): each sloped edge moves out by `overhangM`, gable edges stay on
   the wall. Corners are mitred; when a mitre would reach further than 3x the overhang (near
   parallel edges with different offsets) the corner gets a short bevel edge instead.
4. **Weighted straight skeleton** (`straightSkeleton`), see below. Face heights are
   `eave + time * tan(pitch)`.
5. **Meshes**: each face polygon is triangulated with `THREE.ShapeUtils` (earcut). Gable faces are
   triangulated in their own vertical plane and clipped at the wall top.
6. **Ceiling**: the same skeleton on the wall outline, shifted down by 5 cm, normals down.

## Fallbacks

| Problem                                             | Result                              | Warning code          |
| --------------------------------------------------- | ----------------------------------- | --------------------- |
| Outline unusable (self-crossing, < 3 points, NaN)   | empty `Roof` group                  | `invalid-outline`     |
| Overhang makes the outline overlap (narrow courts)  | roof without overhang               | `overhang-ignored`    |
| Gable skeleton fails or no gable end can be found   | hip roof                            | `gable-failed`        |
| Requested gable edges invalid                       | automatic gable ends                | `gable-edges-ignored` |
| Skeleton fails                                      | flat roof                           | `skeleton-failed`     |
| Pitch under 1 or over 89 degrees on hip/gable       | flat roof                           | `pitch-out-of-range`       |
| Parapet inset overlaps itself                       | slab without parapet                | `parapet-skipped`     |
| Ceiling skeleton fails                              | no `ceiling` (viewer keeps flat one)| `ceiling-skipped`     |
| Anything unexpected                                 | empty `Roof` group                  | `skeleton-failed`     |

## Straight skeleton: library or our own?

Evaluated on 2026-11-27 against our test outlines and a fuzz of 4000 random polygons (half
random stars, half rectilinear "house" shapes).

| Package                              | Licence                                | Size              | Result                                                                                           |
| ------------------------------------ | -------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------ |
| `straight-skeleton` 3.0.0 (vHawk)    | MIT wrapper, embeds CGAL compiled to Wasm | 2.1 MB unpacked, async Wasm init | CGAL `Straight_skeleton_2` is GPL-3.0+ (or a paid commercial licence). Shipping it in a client deliverable is a licence risk. Not adopted. |
| `@matthewjacobson/str8` 0.5.0        | MIT wrapper, embeds CGAL 6.1 (Wasm)    | 1.8 MB            | Same CGAL GPL issue. Single maintainer, 0.x. Not adopted.                                        |
| `straight-skeleton-geojson` 0.1.1    | MIT, pure TypeScript                   | 73 kB JS          | Its README says not to use it where robustness matters. Fuzz: threw on 143 of 3000 polygons, including plain rectilinear houses (for example a plain stepped house `[[0,0],[16,0],[16,2],[10,2],[10,8],[6,8],[6,4],[0,4]]`) and returned faces that do not cover the outline on another 103. Not adopted. |
| `skeleton-offset`, `straight-skeleton-offset` | various                     |                   | Offsetting only, unmaintained since 2022.                                                        |

**Decision: our own implementation**, about 1300 lines including cleanup and meshing (the skeleton itself is about 500), no new dependency besides `three`. House outlines are
mostly right angles, which is exactly the degenerate case (many events at the same time) that
breaks the pure-JS library.

### How it works

Wavefront simulation (`skeleton.ts`). Every edge moves inward at its weight; each vertex rides on
the intersection of its two edges' moving lines. The simulation jumps to the next event:

- **edge event**: an edge shrinks to zero, its two vertices merge;
- **split event**: a vertex touches a non-adjacent edge, the wavefront splits in two;
- **spike**: a vertex between two antiparallel, coincident edges is split off at its nearer
  neighbour;
- a wavefront polygon whose width drops to zero becomes a ridge: its vertices are projected onto
  one line and both sides get the same ridge segments.

All events within a tolerance (1e-7 of the outline size) of the same time are resolved together,
one change at a time, until nothing touches. Nodes closer than 1e-6 of the size are merged. Face
boundaries are collected from the vertex trajectories, chained into loops, and nodes that sit in
the middle of another face's edge are inserted (no T-junctions, no cracks).

Every result is **validated** before use: each face closes, every node lies on its edge's plane,
no face is inverted, and the faces tile the outline exactly. Any failure throws `SkeletonError`
and buildRoof falls back. A wrong roof is never shown silently.

Gable roofs use the weighted skeleton with weight 0 on gable edges, which gives vertical gable
walls and ridges that run to them, on any outline.

### Robustness measured

- All test outlines: rectangle, square, L, T, U, plus, concave irregular, near-parallel edges
  (convex and reflex), tiny segments (2 cm), stepped notch.
- 4000 random polygons (stars and rectilinear): 4000 hip skeletons valid.
- 6000 random rectilinear houses with 0, 1 cm and 5 cm point noise: no skeleton failures, no
  fallbacks other than `overhang-ignored` on narrow courtyards. 3 of 6000 (all with 5 cm noise)
  leave a sliver crack under 1 mm wide between faces; invisible, noted as a known limitation.
- The unit test suite runs 300 random noisy houses (hip and gable) on every run.

## Known limitations

- No rake overhang on gable ends: the gable wall is flush with the wall below and the slopes stop
  there.
- Overhang is dropped (with a warning) when it would close a gap narrower than twice the overhang.
- Outlines with holes (courtyards fully enclosed) are not supported; the outline is one ring.
- Roof has no thickness (single double-sided surface); a fascia could be added later.
