# Export (M2): GLB, plus OBJ + MTL

2026-11-30 · Internal. Code: `packages/geometry/src/export/`, `apps/web/src/export/`, `apps/api/src/exports/`.

## What is exported

The export is the same scene the 3D viewer shows: `buildHouse(project)` from `packages/geometry`. Nothing is rebuilt or renamed on the way out.

| Item | Value |
|---|---|
| Format | glTF 2.0 binary (`.glb`), one file. Fallback: Wavefront `.obj` + `.mtl` |
| Axes and units | Y-up, metres, plan x to +X, plan y to -Z, origin at the bottom-left of floor 0's plan |
| Transforms | Every node (groups and meshes) has an identity transform. Vertices are in model space (floor3d-card rule 1) |
| Meshes | One primitive and one material per mesh. Flat-shaded normals. No textures, no UVs |
| Materials | `pbrMetallicRoughness` flat colours (metallic 0, roughness 0.9). `Glass` uses alpha blend at 0.35 |
| Not included | Lights, cameras, animations, extensions, textures |
| Extras | Each node's `userData` is written as glTF `extras`: `role`, plan ids, and for door leaves `card` (`side`, `direction`, `hinge`, `axis`) for the M3 YAML generator |
| glTF scene name | `Scene` (so the scene never shadows the `House` node in a name lookup) |

### Hierarchy and names

Exactly as `docs/plan.md` section 4 and `packages/geometry/test/golden/two-floor.txt`:

```
House
 ├─ Floor_0
 │   ├─ Structure_0        Wall_Ext_NN, Wall_Int_NN, Slab_0, Ceiling_0
 │   ├─ Room_<Label>       Floor_<Label>, Door_<Label>_NN, Window_<Label>_NN, Light_<Label>_NN
 │   ├─ Room_<Area>        open area: Floor_<Area>, Cover_<Area> and Post_<Area>_NN (covered porch)
 │   └─ Stairs_0_1
 ├─ Floor_1 ...            (top floor under a hip or gable roof: Ceiling_Roof_NN instead of Ceiling_1)
 └─ Roof                   Roof_Surface, Roof_Gables (or one Roof mesh when flat)
```

Open areas (garden, open space, porch) and the porch cover are described in `docs/open-areas.md`; the cover is left out with **Ceilings** off.

Names are unique, ASCII `[A-Za-z0-9_]`, and avoid the substrings floor3d-card treats specially (see `docs/spikes/floor3d-card.md` rule 4). Door leaves are thin boxes in their closed position; the card finds the hinge from the leaf's bounding box, so there is no pivot node.

OBJ has no hierarchy: it keeps one `o <name>` per mesh with the same names, and loses the `Floor_N`, `Structure_N` and `Room_X` groups. Use the GLB wherever possible.

## Options

| Option | Default | Effect |
|---|---|---|
| `roof` | on | Roof meshes under `Roof`. Off leaves the `Roof` group empty |
| `ceilings` | on | `Ceiling_N` and the sloped `Ceiling_Roof_NN`. **Turn off for Home Assistant**: ceilings hide the rooms from floor3d-card's top-down camera (spike rule 6) |
| `levels` | off | Prefixes every node under `Floor_N` with `lvlNNN` (floor position from the bottom), so floor3d-card shows one floor at a time (spike rule 7). **On for Home Assistant** (`HA_GLB_OPTIONS`); the card strips the prefix |
| `weld` | on | Merges duplicate vertices into indexed geometry, about 17 % smaller on the fixture. Triangles, names and bounding boxes do not change |

Meshes are never merged into each other: every wall, door, window, room floor and device is a node Home Assistant can bind to.

API (`@floorplan/geometry`):

```ts
exportGlb(project, { roof, ceilings, weld }): Promise<ArrayBuffer>
exportGlbWithStats(project, opts): Promise<{ glb: ArrayBuffer; stats: ExportStats }>
exportObj(project, { ...opts, mtlFileName }): { obj: string; mtl: string }
glbStats(glb, budgetBytes?): ExportStats   // byteSize, triangleCount, meshCount, nodeCount, warnings
```

In Node, `exportGlb` installs a minimal `FileReader` (GLTFExporter needs it to produce bytes). Browsers use their own.

## Size budget

The plan target is **5 MB** per GLB (`GLB_SIZE_BUDGET_BYTES`). Above it, `glbStats` returns a warning and the Export panel turns its meter amber and shows the warning. Nothing is blocked. The API refuses uploads above 20 MB (nginx allows 21 MB on `/api`).

For scale: the two-floor fixture (10 x 8 m, 2 floors, gable roof) is about 87 KB with 1,052 triangles in 45 meshes. A normal house stays far below the budget. The warning is there to catch unusual plans, such as thousands of tiny wall segments or a very large building.

## Where to export

In a project, the left sidebar has an **Export** section:

- **Roof** and **Ceilings** checkboxes.
- Size against the 5 MB target, triangle and object counts. These update about half a second after an edit.
- **Download GLB**: saves `<project-name>.glb` and stores the same file as the project's latest export in MinIO at `exports/<projectId>/home.glb`. M3 builds the Home Assistant zip and push from that object.
- **Download OBJ + MTL**: saves `<project-name>.obj` and `<project-name>.mtl`. The browser may ask once to allow two downloads. Keep both files in the same folder.

API endpoints (no auth, local only, like the rest of the API):

| Method and path | Purpose |
|---|---|
| `PUT /api/v1/projects/:id/export.glb` | Raw body, `Content-Type: model/gltf-binary`. Checks the GLB header and framing, replaces the latest export. 400 not a GLB, 404 unknown project, 413 over 20 MB |
| `GET /api/v1/projects/:id/export.glb` | The latest GLB (`no-store`, attachment `home.glb`) |
| `GET /api/v1/projects/:id/export` | `{ projectId, byteSize, updatedAt, url }`, or 404 if none yet |
| `DELETE /api/v1/projects/:id/export` | Removes it. Deleting the project also removes it |

## How it is checked

`pnpm --filter @floorplan/geometry test` (`test/export.test.ts`):

- The Khronos glTF Validator (npm `gltf-validator` 2.0.0-dev.3.10) reports zero errors and zero warnings on the fixture GLB, with default options, with roof and ceilings off, and unwelded, and on a single-floor hip-roof project.
- Round trip with three.js `GLTFLoader`: node names, nesting and bounding boxes (to the millimetre, golden-file format) match `buildHouse` output; every node has an identity transform; door `card` extras survive.
- The GLB has no cameras, lights, textures, images, animations or extensions, one primitive per mesh, unique card-safe node names.
- OBJ + MTL load back with `OBJLoader` + `MTLLoader` with the same mesh names and bounding boxes.
- With `levels`, every node of each floor carries its `lvlNNN` prefix (lowest floor first, stairs on their lower floor), `House` and `Roof` do not, and the names with the prefix stripped equal the plain export's names (still unique).

`pnpm --filter @floorplan/api test` (`test/exports.e2e.test.ts`, needs Docker for Postgres): upload, replace, fetch, metadata, rejects, delete and delete-with-project.

## Manual checks

Write the fixture files first:

```bash
pnpm build:packages
```

```bash
pnpm --filter @floorplan/geometry export:fixture
```

This writes `packages/geometry/out/home.glb`, `home-no-ceilings.glb`, `home.obj` and `home.mtl` (git-ignored). For a project made in the app, use **Download GLB** in its Export section.

### glTF viewer (browser)

1. Open https://gltf-viewer.donmccurdy.com/ (or the Khronos sample viewer at https://github.khronos.org/glTF-Sample-Viewer-Release/) and drop `home.glb` on the page. Files are read locally in the browser.
2. Check: the house stands upright (roof up), both floors, stairs, doors in their closed position in the walls, windows tinted blue and see-through, roof on top.
3. Open the viewer's scene panel: the tree starts `House > Floor_0 > Structure_0 ...` as in the hierarchy above.
4. Validation panel (donmccurdy viewer, bottom right): 0 errors, 0 warnings.
5. Drop `home-no-ceilings.glb`: from above you can see into the rooms.

### Blender (not installed on this machine, steps for the user)

Tested target: Blender 4.x.

1. File > Import > glTF 2.0 (.glb/.gltf), select `home.glb`, keep the default options (Y-up is converted to Blender's Z-up automatically).
2. Outliner: `House` with children `Floor_0`, `Floor_1`, `Roof`; expand `Floor_0` to see `Structure_0`, `Room_LivingRoom`, `Room_Kitchen`, `Room_Hall`, `Stairs_0_1`. Group nodes import as Empties, meshes keep the node names (`Wall_Ext_01`, `Door_Kitchen_01`, ...).
3. Select any mesh: Object properties show location 0, rotation 0, scale 1 (identity). Custom properties show the extras (`role`, and `card` on doors).
4. Scale check: the house is 10.3 m wide (N panel, Dimensions on `House` children, or measure tool). Units are metres.
5. Material preview (Z > Material Preview): flat colours, glass transparent.
6. Optional OBJ check: File > Import > Wavefront (.obj), select `home.obj` with `home.mtl` beside it. Same mesh names, no group hierarchy, same size and orientation.

Report anything that differs (missing node, rotated model, wrong scale) against this list.
