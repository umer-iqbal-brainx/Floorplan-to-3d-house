# Home Assistant package (M3-A): devices, card YAML, zip

2026-12-08 · Internal. Code: `apps/web/src/editor/devices.ts` (+ `panelDevices.tsx`), `packages/ha-card/`, `apps/api/src/ha-package/`, `apps/web/src/export/haPackage.ts`. Card contract: [spikes/floor3d-card.md](spikes/floor3d-card.md). One-click push (M3-B): `docs/ha-connect.md`; it pushes the same card config.

## Devices in the editor

The **Device** tool (key `E`) places Home Assistant devices on the plan. They are stored in the floor's `PlanDoc.devices` (`Device` in `packages/plan-schema`). Pick the kind, then (where there is a choice) the fitting and what it is mounted on, then click.

| Kind | Mounts (default first) | In the 3D model | Card binding |
|---|---|---|---|
| Light (bulb or tube light) | ceiling, wall | `Light_<Room>_NN` is the diffuser: a 0.2 m domed flush light (white `_Base` ring) on a ceiling, an 11 cm globe on a sconce plate (`_Plate`) at 2.0 m on a wall; a tube is a 1.2 m tube under or in front of its batten (`_Batten`), along the room's long side or the wall | `light`: a point light, `vertical_alignment` bottom (ceiling) or middle (wall) |
| Ceiling fan | ceiling | `Fan_<Room>_NN` is the hub and four 1.2 m wooden blades, 0.25 m under the ceiling on a canopy and down rod (`_Rod`) | `rotate` about y, 1 turn/s (scaled by the fan's `percentage`) |
| Air conditioner | wall, ceiling | `AC_<Room>_NN` is the white body: a rounded 0.9 x 0.3 x 0.22 m wall split unit at 2.2 m, or a 0.6 m ceiling cassette (`_Grille`); dark vent and display (`_Louver`) | `color`: cool blue, heat orange, auto green, dry violet, fan_only pale blue |
| TV | wall, floor | `TV_<Room>_NN` is the screen of a 1.2 x 0.7 m set (dark casing and bezel `_Frame`), centre 1.3 m on a wall or 0.9 m on a pedestal (`_Stand`) turned to face into the room | `color`: blue while `on`, `playing`, `paused`, `idle` or `buffering` |
| Switch or plug | wall | `Switch_<Room>_NN` is an 86 mm square plate at 1.2 m with two rockers (`_Rocker`) | `color`: yellow while `on` |
| Sensor | ceiling, wall | `Sensor_<Room>_NN` is the dome or lens: a 9 cm dome on a ring (`_Base`) on the ceiling, or a round lens on a square base at 2.2 m on a wall. A sensor saved before mounts existed (no `mount`) keeps its old 8 cm box at 1.54 m until a mount is picked; new sensors always save their mount | `color`: red while `on`, `binary_sensor` entities only (a temperature sensor is not bound) |
| Cover | none | `Cover_<Room>_NN`, 20 cm cube at 1.5 m | `color`: teal while `open`, `opening` or `closing` |
| Door sensor | on its door | binds the door leaf `Door_<Room>_NN` (a double door has two) | `door` |

- Devices can go in open areas (garden, open space, porch) like in rooms. Under an open sky a ceiling fitting stands on a 2.4 m pole (`_Pole`); under a porch cover it hangs under the cover (`docs/open-areas.md`).
- Ceiling and floor devices belong to the smallest room under the click. Dragging one with Select moves it into the room it lands in; dropping it outside every room leaves it where it was.
- Wall devices (`mount: 'wall'`, `wallId`) are placed by clicking on or next to a wall, on the room's side. They sit on that wall face, slide along walls when dragged, and follow the wall when it moves. If the wall is deleted they drop to the kind's other mount (a wall TV stands on the floor, a wall light goes to the ceiling); a switch, which only goes on walls, is removed.
- The properties panel can switch a device between mounts (to a wall: the nearest wall within 2 m) and a light between bulb and tube.
- A door sensor belongs to the room the door swings into (else the other side). It stays at the door's centre, follows the door when the door is dragged, and is removed when the door is deleted or turned into a window. One door sensor per door.
- Markers show the kind by shape (light: rays, or a capsule for a tube; fan: blades; AC: wide box; TV: screen on a stand; switch: plate; door: rounded badge; cover: square; sensor: diamond). Filled = linked to an entity, hollow and dashed = not linked.
- The properties panel has the **Home Assistant entity** field (`EntityPicker` from `apps/web/src/ha`). Without an HA connection it is a typed entity id (`domain.object_id`); with m3-connect's picker it lists matching entities (`DEVICE_KIND_DOMAINS` in `plan-schema` says which domains fit each kind). Clearing the field unlinks the device.
- Door sensors should be `binary_sensor` entities with `device_class: door` (`on` = open).
- `mount`, `wallId` and `variant` are optional, so older plans stay valid; an omitted `mount` means the kind's default. The API validates plans with the same schema, so a running API must be rebuilt to keep these fields.

Each fitting is one bound mesh (one material, so the card can recolour it; a fan's hub and blades are symmetric so the card spins them in place) plus inert detail meshes named `<bound name>_<Part>` (role `deviceDetail`, `partOf` the device id). The card never binds the details, so a switched-on AC tints only its body and a playing TV lights only its screen. Materials are per finish (`DeviceDiffuser`, `DeviceFixture`, `DeviceBlade`, `DeviceAppliance`, `DeviceCasing`, `DeviceScreen`, `DeviceGrille`) instead of one amber placeholder.

Node names come from `packages/geometry` and are unchanged by M3 (hierarchy in `docs/plan.md` section 4). They do not depend on the entity id, so linking or relinking an entity never renames a node.

## floor3d-card config (`@floorplan/ha-card`)

```ts
buildCardConfig(project, { modelPath: '/local/floorplan3d/<id>/home.glb?v=<version>' }) // or
buildCardConfig(project, cardModelRef(project.id, version))                            // { path, objfile }
toYaml(config)                         // YAML 1.1 safe ('yes', 'no', '#...' are quoted)
HA_GLB_OPTIONS                         // { roof: false, ceilings: false, levels: true }
haProjectFolder(projectId)             // lowercased id, must match [a-z0-9_-]{1,64}
cardModelRef(projectId, version?)      // { path: '/local/floorplan3d/<id>/', objfile: 'home.glb?v=...' }
haModelUrl(projectId, version?)        // the same as one URL
```

`buildCardConfig` builds the house with `HA_GLB_OPTIONS` to read node names and the bounding box. It is pure and synchronous (browser and Node). The GLB that goes with the config must be exported from the same project with `HA_GLB_OPTIONS`.

**Floors as card levels.** With `levels: true` every node under `Floor_N` (the group included) starts with `lvlNNN`, its floor's position from the bottom (`lvl000` = lowest floor), in both the GLB and the OBJ. floor3d-card shows one level at a time with a button per floor and strips the 6-character prefix on load, so the YAML's `object_id`s are the plain names (spike rule 7). `House` and the empty `Roof` stay in level 0; stairs belong to the floor they start from. The app's own 3D viewer and **Download GLB** do not use the prefix.

Output (`light` and `door` keys verified in the spike; `rotate` and `color` from the card source, checked in the Docker Home Assistant):

```yaml
type: 'custom:floor3d-card'
name: 'Elm Street 12'
path: /local/floorplan3d/<project_id>/
objfile: 'home.glb?v=0123456789ab'
backgroundColor: '#202428'
globalLightPower: 0.3
header: 'yes'
editModeNotifications: 'yes'
click: 'yes'                     # a click on a device toggles its entity
camera_position: {x, 'y', z}     # card frame, see below
camera_target: {x, 'y', z}
initialLevel: 0                  # opens on the lowest floor (-1 = all floors)
hideLevelsMenu: 'no'             # one button per floor (shown when there are 2+ floors)
entities:
  - entity: light.living_room
    type3d: light
    object_id: Light_LivingRoom_01
    light: {lumens: 800, distance: 8, decay: 2, vertical_alignment: bottom, shadow: 'no'}
  - entity: binary_sensor.front_door
    type3d: door
    object_id: Door_LivingRoom_01
    door: {doortype: swing, side: left, direction: outer, degrees: 90}
  - entity: fan.living_room
    type3d: rotate
    object_id: Fan_LivingRoom_01
    rotate: {round_per_second: 1, axis: 'y'}
    action: overlay                # see "Click to toggle"
  - entity: fan.living_room
    type3d: gesture
    object_id: Fan_LivingRoom_01   # and one per detail mesh (Fan_LivingRoom_01_Rod)
    gesture: {domain: homeassistant, service: toggle}
  - entity: climate.living_room
    type3d: color
    object_id: AC_LivingRoom_01
    colorcondition: [{state: cool, color: '#5ab4f0'}, {state: heat, color: '#f0915a'}, ...]
```

- Only devices with an entity id are bound. Lights bind their placeholder; door sensors bind every leaf of their opening, with `side`, `direction` and `doortype` taken from the leaf (geometry computes them with the spike's door rules).
- Camera: the card shifts the model by minus half its bounding box size, so the model centre lands at `(minX, 0, minZ)` in the card frame. The target is that point; the camera sits above and in front (+Z), scaled to the larger plan side.
- Click to toggle: with `click: 'yes'` a short click (under 200 ms, the card's limit) on a device toggles its entity, when its domain can be toggled (`TOGGLE_DOMAINS`: light, switch, input_boolean, fan, media_player, climate, humidifier, remote). Lights use the card's own light click. Fans, TVs, ACs and switches get a `gesture` entry calling `homeassistant.toggle`, and their `rotate` or `color` entry gets `action: overlay`: the card runs its default click action once for each matching entry without an `action`, so without it one click would toggle twice. `overlay` does nothing because the card has no overlay. Every detail mesh (TV frame, switch rocker, fan rod, light base) gets a gesture too. Sensors and door sensors cannot be toggled, so clicks on them do nothing. Checked in the Docker Home Assistant on 2026-12-08: one click turned each linked device on or off exactly once.
- Golden files: `packages/ha-card/test/golden/two-floor.yaml` and `rich.yaml` (double door, unlinked light, second floor).

## Zip (`GET /api/v1/projects/:id/ha-package`)

Built from the project in the database and its **latest stored export** (`exports/<projectId>/home.glb`, see [export.md](export.md)).

```
floorplan3d/<project_id>/home.glb    the stored export, as is
floorplan3d/<project_id>/home.obj    OBJ + MTL built from the current plan with HA_GLB_OPTIONS
floorplan3d/<project_id>/home.mtl
floor3d-card.yaml                    model path /local/floorplan3d/<project_id>/home.glb?v=<version>
README.txt                           install steps (see below)
```

- `<project_id>` is the project UUID (always lowercase, matches `[a-z0-9_-]+`). Other ids are refused with 400 before anything is read.
- `<version>` is the first 12 hex characters of the GLB's sha256, the same rule as the companion integration (M3-B), so a re-download after a change gets past Home Assistant's 31-day `/local` cache.
- Every `object_id` in the YAML must exist as a node in the stored GLB, compared after removing a leading `lvlNNN` level prefix (as the card does). An older export without prefixes still passes; it just has no floor buttons. If not (a device was added or a room renamed after the export), the API answers **409** "Export the model again". 404: unknown project or no export yet.
- If the stored GLB has ceilings or a roof, the README says so (they hide the rooms from the card's camera).
- The zip is deterministic: the same project and GLB give the same bytes.

### Download HA package (web)

Export section of the project sidebar, under the GLB and OBJ downloads. It shows how many devices are linked, then on click:

1. saves pending plan edits (stops with a message if a floor cannot be saved),
2. exports the GLB with `HA_GLB_OPTIONS` in the browser,
3. stores it as the project's latest export (`PUT .../export.glb`),
4. downloads `GET .../ha-package` as `<project-name>-ha-package.zip`.

Steps 1 to 3 mean the zip always matches the plan as it is now, and never has ceilings or a roof. The saved export is then the Home Assistant version; **Download GLB** replaces it again with the options ticked there.

### README.txt

Install floor3d-card (HACS, or the v.1.5.3 release JS as a dashboard resource), copy `floorplan3d/` into `/config/www/` (restart Home Assistant once if `/config/www` did not exist), then paste `floor3d-card.yaml` into a manual card. It lists the bound entities, how to update, and that `/local/` is served without login.

## Tests

- `pnpm --filter @floorplan/ha-card test`: golden YAML, every `object_id` exists in the HA GLB once, on its own floor level, `initialLevel` and level menu, double door, unlinked and unverified kinds left out, camera, YAML quoting and a round trip through a YAML 1.1 parser.
- `pnpm --filter @floorplan/web test`: device tool (`editor/devices.test.ts`: placing, linking, door sensors following and dying with their door, moving, undo, rescale, schema validity) and the download flow (`export/haPackage.test.ts`).
- `pnpm --filter @floorplan/api test`: zip contents, determinism, pooled `Buffer` input, ceilings warning, stale export, level prefixes stripped before the check (`test/ha-package.test.ts`); endpoint 200 / 400 / 404 / 409 with real Postgres (`test/ha-package.e2e.test.ts`, needs Docker).

## Manual check with the Docker Home Assistant

The test instance (`infra/docker-compose.ha.yml`) has `light.light_livingroom`, `light.light_kitchen`, `binary_sensor.door_main` and `binary_sensor.door_kitchen`, toggled through `input_boolean.<same suffix>`. floor3d-card is already loaded there.

1. In the app, open a project, trace a room with a door, and with the Device tool place a light in the room and a door sensor on the door. Link `light.light_livingroom` and `binary_sensor.door_main`.
2. Export section > **Download HA package**.
3. Unzip and copy the `floorplan3d` folder into `infra/ha-config/www/` of the checkout whose `infra/ha-config` is mounted as `/config` (check with `docker inspect fp3d-ha-homeassistant-1`).
4. Home Assistant > a storage dashboard > Edit > Add card > Manual, paste `floor3d-card.yaml`, save.
5. Toggle `input_boolean.light_livingroom` and `input_boolean.door_main`: the light in the model turns on and off, the door swings open and closed.

Checked on 2026-12-08 with HA 2026.11.3 and a 4 x 3 m room (door on the south wall, `swing: left`). The zip came from the app button; the card loaded `home.glb?v=<hash>` from `/local/`. The light lit the room on `on` and went dark on `off`. The door leaf rotated to +90 degrees (`outer`, the swing side in the plan) on `on` and back to 0 on `off`, about its left hinge.

Also checked on 2026-12-08, same room, with stand-in helpers (`input_boolean.fp3d_fan`, `fp3d_tv`, `fp3d_switch`, `input_select.fp3d_ac` with off/cool/heat, `binary_sensor.door_kitchen` as the sensor, `light.light_kitchen` as a wall tube light). The fan turned 1 turn per second about its own centre, the AC turned blue on cool and orange on heat, the TV blue, the switch yellow, the sensor red, and the wall tube light lit the room; all went back to the model colour on off.

The check ran in the hidden browser pane of the Claude app, where floor3d-card thinks it is covered and stops its animation loop (see the spike's card quirks). The light changes without the loop, but the door tween froze until the loop was run by hand. In a normal visible browser tab this should not happen; it was not checked there.

## Known limits

- Covers get a 20 cm placeholder box that turns teal while the cover is open or moving; a click opens or closes it (`homeassistant.toggle`). The card's own `cover` animation keys are not used (not verified). Numeric sensors (temperature, humidity) are not bound; the card's `text` type could show them later.
- Wall fans, floor lamps and pedestal fans are not modelled: a fan spins about a vertical axis only, which is right for a ceiling fan.
- Placeholders are plain boxes in the device colour; the card recolours or lights them, it does not swap in real models.
- Floors are card levels: the card opens on the lowest floor; each level button turns its floor on or off. Checked in the Docker Home Assistant on 2026-12-10.
- The card opens looking over the front (+Z) wall, so devices on its inside, and floor devices right in front of it, are hidden until the user turns the view. Checked live on 2026-12-10: a steeper opening view does not fix it (49° reaches 11 of 15 clickable test devices, 78° only 13) and loses the 3D look, so the angle stays; the package README tells users to turn the view.
- Switches and sensors are a few pixels wide at the opening zoom; they click fine zoomed in.
- `/local/` has no auth: anyone who can reach Home Assistant can fetch the model.
