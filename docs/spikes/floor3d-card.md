# Spike A: floor3d-card contract (M0-2)

2026-11-27 · Internal. This is the contract for M3 (YAML generator, push) and for `packages/geometry` naming and export.

## Result

Toggling the test light and door sensors in Home Assistant changes the 3D model in floor3d-card. The light turns on and off, and both doors swing open and closed about their hinges. One caveat about the card's animation pausing is covered under Card quirks below.

| Item | Confirmed value |
|---|---|
| Home Assistant | `ghcr.io/home-assistant/home-assistant:2026.11.3` (Docker, `infra/docker-compose.ha.yml`), bound to `127.0.0.1:8123` |
| floor3d-card | **v.1.5.3** (latest release, 2023-04-10; upstream tag is literally `v.1.5.3`). Bundles three.js r130 |
| Install method | Manual, not HACS. `infra/ha-config/install-floor3d-card.sh` downloads the release JS, checks the sha256 and puts it in `www/floor3d-card/`. It is loaded with `frontend.extra_module_url`, so it needs no Lovelace resource and works on storage and YAML dashboards |
| Model file | GLB, served from `/config/www/...` as `/local/...` (`model/gltf-binary`) |
| GLB generator | `spikes/floor3d-card/make-test-room.mjs` (Node, three 0.187.0, `GLTFExporter`) |

Why not HACS: HACS needs a GitHub device login and its own update channel, the card has had no release since 2023, and a pinned file plus a checksum is reproducible in Docker. The tradeoff is that card updates are manual: change `VERSION` and `SHA256` in the script.

## Working card YAML

This is the exact card config on the `floor3d-spike` dashboard (`infra/ha-config/dashboards/floor3d-spike.yaml`), verified in the browser:

```yaml
type: custom:floor3d-card
name: Test room
path: /local/floorplan3d/spike/          # folder URL; the card adds a trailing / if missing
objfile: test-room.glb?v=spike3         # GLB file name; ?query is allowed (cache busting)
backgroundColor: '#202428'
globalLightPower: 0.3
header: 'yes'
editModeNotifications: 'yes'
camera_position: {x: 0, y: 6.5, z: 2.5} # optional, card frame (see Coordinates)
camera_target: {x: 0, y: 0, z: -3}
entities:
  - entity: light.light_livingroom
    type3d: light
    object_id: Light_LivingRoom          # glTF node name, exact match
    light:
      lumens: 800                        # intensity = 0.003 * lumens (2.4 here)
      distance: 8                        # model units (metres). Default 600 assumes cm
      decay: 2
      vertical_alignment: bottom         # light sits at bottom of placeholder bbox
      shadow: 'no'
  - entity: binary_sensor.door_main      # device_class door; 'on' = open
    type3d: door
    object_id: Door_Main
    door:
      doortype: swing
      side: left                         # hinge edge, see Door rules
      direction: outer                   # sign of rotation, see Door rules
      degrees: 90
  - entity: binary_sensor.door_kitchen
    type3d: door
    object_id: Door_LivingRoom_02        # leaf runs along Z
    door:
      doortype: swing
      side: left
      direction: inner
      degrees: 90
```

Key notes:

- `path` + `objfile` are the only model keys for GLB. `mtlfile` is only for `.obj`.
- **Query string on `objfile` works.** The card takes the extension from `objfile.split('?')[0]`, and GLTFLoader requests `path + objfile` as written. Verified with `?v=spike1`, `?v=spike2` and `?v=spike3`. HA serves `/local` with a long cache lifetime, so M3 should push `home.glb?v=<content hash>`.
- `object_id` is matched with `getObjectByName`, i.e. the glTF **node** name after three.js sanitising (letters, digits and `_` are safe).
- The card reacts to `'on'` / anything else. A door `binary_sensor` with `device_class: door` reports `on` = open, which maps to the open rotation.
- `light` binding adds a PointLight at the placeholder's bounding box centre (x, z) and `vertical_alignment` (y). The placeholder mesh itself does not change colour.

Other keys seen in the source but **not verified** here: `object_groups` (bind one entity to several meshes, referenced as `object_id: <groupname>`), `door.hinge` / `door.pane`, `doortype: slide`, `type3d: color | hide | show | text | rotate | room | gesture | cover`, `zoom_areas`, `initialLevel`, `sky`, `shadow`.

## GLB structure the card requires

The test model follows `docs/plan.md` section 4:

```
House
 └─ Floor_0
     ├─ Structure
     │   ├─ Wall_Ext_01 (south, built as pieces around the door opening, merged to one mesh)
     │   ├─ Wall_Ext_02 (east, opening for Door_LivingRoom_02)
     │   ├─ Wall_Ext_03, Wall_Ext_04
     │   └─ Slab_0
     └─ Room_LivingRoom
         ├─ Floor_LivingRoom
         ├─ Door_Main            (door leaf, south wall, leaf along X)
         ├─ Door_LivingRoom_02   (door leaf, east wall, leaf along Z)
         └─ Light_LivingRoom     (0.2 x 0.06 x 0.2 m placeholder under the ceiling)
```

Rules (all confirmed unless marked):

1. **Every mesh has an identity node transform; vertices are baked in model space.** The card re-parents every node into one flat level group on load (`_initobjects` calls `level.add(node)` for every node), so parent transforms are thrown away. For doors it also moves the geometry to the pivot assuming the node's own position is 0 (`_centerobjecttopivot`), and its rotation tween sets an absolute rotation, so any node rotation is reset when the door closes.
   - Confirmed: with the door's node origin at the hinge (`make-test-room.mjs --door-node-pivot`), the closed door renders shifted by exactly the hinge offset: x 0 to 0.9 instead of 1.0 to 1.9. See `img/floor3d-node-pivot-broken.png`.
   - So "pivot at hinge" in the plan does **not** mean the node origin. The card computes the pivot itself from the leaf's bounding box plus `side`. `packages/geometry` must bake world matrices into geometry (`geometry.applyMatrix4(mesh.matrixWorld)`, then reset position/rotation/scale) before export. Groups stay as named, identity-transform nodes. That keeps the hierarchy for Blender and glTF viewers, and the card ignores it.
2. **One primitive (one material) per bound mesh.** A multi-primitive glTF mesh loads as a `Group` of meshes; the card reads `.geometry` on the bound object and would fail. (From source, not reproduced.) A merged wall with one material is fine.
3. **Door leaf is a thin box mesh, closed position in the wall.** The card picks the leaf's long horizontal axis from its geometry bounding box (X if wider in X, else Z) and pivots about a vertical (Y) axis.
4. **Names**: unique, ASCII, `[A-Za-z0-9_]`. Avoid these substrings, which the card treats specially (from source):
   - `lvl` followed by 3 digits (`lvl000`) marks levels, and the first 6 characters are cut from the name;
   - `_hole_` (made invisible in GLB mode);
   - `transparent_slab`;
   - lowercase `room` (used by the unverified `room` type3d). `Room_` with a capital R does not match.
5. **Y-up, metres.** Works with distances set for metres (camera near 0.1 / far 10000). Defaults assume centimetres: light `distance` defaults to 600 and the axes helper is 300 long. Always emit `light.distance`.
6. Ceilings hide the room from the default top-down camera. The spike leaves `Ceiling_0` out. M3 needs a choice: no ceiling in the HA export, a level setup, or `hide` bindings (not verified).
7. **Levels (one floor at a time).** From the v1.5.3 source (`_initobjects`, `_setVisibleLevel`, `_getLevelBar`):
   - Every node whose name contains `lvl` + 3 digits goes into that level; the card then cuts the **first 6 characters** from the name. So the prefix must be at the very start: `lvl001Wall_Ext_01` becomes `Wall_Ext_01`. Bindings (`object_id`) use the name without the prefix.
   - Every node, group or mesh, is moved into its level group. A node without the prefix goes to level 0, even when its parent has one, so a floor's whole subtree must carry the prefix.
   - `initialLevel` picks the level shown on load (default `-1`, all). Only visible levels take clicks.
   - A level button bar is drawn when there is more than one level, unless `hideLevelsMenu: 'yes'`. Each number button turns its level on or off (several can be on); the top button shows all.
   - Our HA export (`HA_GLB_OPTIONS.levels`) prefixes each `Floor_N` subtree with its position from the bottom (`lvl000` = lowest floor). `House` and `Roof` stay unprefixed (level 0). Stairs sit in the floor they start from. The card config sets `initialLevel: 0` and `hideLevelsMenu: 'no'`.
   - Checked on 2026-12-10 in the Docker Home Assistant (2026.11.3) with the two-floor fixture: the card opened on the ground floor only, the buttons switched floors, and a click on a first-floor light turned its entity on.

## Door rules (confirmed)

The card's door logic, in model coordinates (identity transforms):

- **Hinge (`side`)**: `left` = hinge at the **minimum** coordinate of the leaf's long axis, `right` = at the **maximum**. The pivot is at the middle of the leaf thickness, at floor level (bbox min y), with a vertical axis. `up` / `down` give horizontal axes (windows, not used).
- **Swing (`direction`)**: `outer` = rotate **+degrees** about +Y, `inner` = **-degrees**. It is not tied to the room. Rotating +90 degrees about +Y maps a vector (x, z) to (z, -x).
- **Generator rule for M3**: let `v` be the vector from hinge to free end in the closed position, and `n` the horizontal direction into the swing-side room. Use `outer` if rotating `v` by +90 degrees about +Y points along `n`, i.e. `(v.z, -v.x) . n > 0`; otherwise `inner`.

Measured with the test model:

| Leaf | `side` | Hinge (model) | `outer` (+90) leaf ends at | `inner` (-90) leaf ends at |
|---|---|---|---|---|
| Door_Main, along X (x 1.0 to 1.9, z -0.075) | left | (1.0, 0, -0.075) | z -0.97, into room | z +0.82, outside |
| Door_LivingRoom_02, along Z (x 3.925, z -1.9 to -1.0) | left | (3.925, 0, -1.9) | x 4.82, outside | x 3.02, into room |

## Coordinates

- The model uses Y-up, metres, plan x mapped to +X and plan y mapped to **-Z**, origin at the plan's bottom-left. This is the right-handed mapping, so the room lies in z from -3 to 0.
- The card shifts the whole model by `(-(maxX - minX)/2, -minY, -(maxZ - minZ)/2)`, i.e. minus half the bounding box size, not minus its centre. That only centres the model when its bbox starts at x = 0 and z = 0. With our -Z mapping the model is not centred and the default camera frames it badly. Not a blocker: either emit `camera_position` / `camera_target` in the card frame (what the spike does) or shift the export. **Decision for M3**: emit camera keys; keep the plan's origin. Camera keys are in the card frame: model coordinates plus `(-(maxX - minX)/2, -minY, -(maxZ - minZ)/2)`, here `(-2, 0.1, -1.5)` (measured from the card's `_bboxmodel.position`).

## Card quirks

- **Animation pause when "obscured".** The card checks every 250 ms with `elementFromPoint` whether something covers it. If so it stops its animation loop, and it restarts the loop when the card is visible again. In the hidden browser pane used for this test, the card thought it was obscured. The door tween started in the right direction, then froze until the loop was restarted by hand with the same call the card makes on "visible again". It is expected to behave normally in a visible browser tab, and HA dialogs over the card will pause it the same way. **Not verified in a visible tab**: a quick manual check in a normal browser is worth doing during M3.
- The `entities` card and the 3D card are independent; the 3D card updates on HA state changes over the existing frontend WebSocket. No extra auth.
- Service-worker registration errors in the console come from HA's frontend in this browser, not the card.

## What was verified (2026-11-27)

1. HA 2026.11.3 boots with this config, with no config errors. The companion integration `floorplan3d_push` loads from the default mount (`ha/floorplan3d_push/` on `main`). At the time of the check it was mounted from the m0-ha-push checkout through `FP3D_PUSH_COMPONENT_DIR`, before that branch was merged.
2. CORS: preflight to `/api/` allows `http://localhost:5173`, `http://localhost:5180` and `http://localhost:8080` (`!env_var HA_WEB_ORIGIN`), and refuses other origins.
3. `/local/floor3d-card/floor3d-card.js` and `/local/floorplan3d/spike/test-room.glb?v=...` return 200.
4. The card loads the GLB and renders it (`img/floor3d-off-closed.png`).
5. `light.light_livingroom` on/off changes PointLight intensity between 2.4 and 0, and the room visibly lights up.
6. `binary_sensor.door_main` and `binary_sensor.door_kitchen` on/off rotate the doors to ±90 degrees and back to 0 about the measured hinges. With the committed YAML both doors swing into the room (`img/floor3d-on-open.png`).
7. A door with its node origin at the hinge breaks as described in rule 1 (`img/floor3d-node-pivot-broken.png`).

Not verified: HACS install, `object_groups`, `hinge`/`pane` options, sliding doors, the card in a visible (non-pane) browser tab, card behaviour on HA's newer sections views.

## Reproduce

```bash
infra/ha-config/install-floor3d-card.sh
```

```bash
cd spikes/floor3d-card && npm ci && npm run build:ha
```

```bash
docker compose -p fp3d-ha -f infra/docker-compose.ha.yml up -d
```

Then open http://localhost:8123, onboard or log in, and open the "Floor3D Spike" dashboard. Toggle the switches in the Toggles card.

`configuration.yaml` enables the companion integration (`floorplan3d_push:`), which lives in `ha/floorplan3d_push/` on `main`. The default mount loads it with no extra setup. `FP3D_PUSH_COMPONENT_DIR` is an optional override for testing another checkout.
