# Open areas: garden, open space, porch

An open area is a named area without walls: a garden, an open space or a porch. It shows in the 3D model, can hold devices (garden light, porch light, gate sensor) and becomes an area in Home Assistant, like a room. No walls are built for it.

## Plan data

An open area is a `Room` with `openKind` (`packages/plan-schema`):

```ts
Room { id, label, polygon[], openKind?: 'garden'|'open_space'|'porch', covered?: boolean }
```

- `openKind` omitted = a room made by walls (as before). Plans saved before open areas load unchanged; `PlanDoc.version` stays 1.
- `covered` is for porches only (validation rejects it on anything else). Omitted or `false` = open to the sky.
- Devices point at an open area with `roomId`, like any room.
- The API validates plans with the same schema, so a running API must be rebuilt to keep these fields (an older one drops them on save).

## Editor

- **Open area** tool (key `O`, in the drawing group). Pick **Garden**, **Open space** or **Porch** in the panel, then click each corner. Click the first corner, press Enter or double-click to finish; Esc drops it. Corners snap to walls and wall corners (Alt turns snapping off), so a porch fits against the house. Areas under 0.25 m², or whose outline crosses itself, are refused; so is a corner drag that would do either.
- New areas are named after their type (`Garden`, `Garden 2`...) and selected, ready to rename.
- With Select, click inside an area to select it (the smallest area or room under the pointer wins). Its corners show as squares; drag them to reshape it. The panel has the name, the type, **Covered** for porches, the size, and **Delete**. Deleting an area moves its devices to the room around them, else the nearest room.
- On the plan, areas are a wash per type (green lawn, grey paving, warm timber) under the rooms, with a dotted outline (solid for a covered porch) and the type and size under the name.
- A room the AI found without closed walls shows as **Walls open**. Its panel offers **Keep it without walls as** Garden, Open space or Porch; the outline and name stay, and it can then be reshaped.
- Walls never take over, reshape or drop an open area, and an open area is never "loose".

## 3D model and export

Each open area is a `Room_<Label>` group like a room (`packages/geometry/src/house.ts`):

| Node | What it is |
|---|---|
| `Floor_<Label>` | Thin slab (8 cm deep, top 2.5 mm above the floor level: between the slab and room floors, so overlaps never flicker), material `Garden` (green), `Paving` (open space) or `PorchFloor`. Role `roomFloor` |
| `Cover_<Label>` | Covered porch only: a 12 cm roof slab over the whole porch, top level with the storey's ceiling top. Material `PorchCover`, role `porchCover` |
| `Post_<Label>_NN` | Covered porch only: a 12 cm square post inside each convex corner that is not on a wall (the wall carries the cover there). Material `PorchPost`, role `porchPost` |
| `<Device>_<Label>_NN` | Devices, as in rooms. Under a cover, ceiling fittings hang under it. Under an open sky a ceiling fitting stands on a 2.4 m pole, an inert `<name>_Pole` detail |

- Open areas have no ceiling and are not part of the slab, the floor outline or the roof.
- Names follow the usual rules, so floor levels (`lvlNNN` prefix in the HA GLB) work unchanged.
- **Cover and Home Assistant**: the cover follows the **Ceilings** export option. The HA GLB has ceilings off, so it leaves the cover out and floor3d-card's top-down camera still sees the porch and its devices; the posts stay. A plain GLB with ceilings on has the cover. In the app's 3D viewer the cover hides with the roof.
- Golden snapshot: `packages/geometry/test/golden/open-areas.txt` (`openAreasFixture()`); tests in `test/openAreas.test.ts`.

## Home Assistant

- Devices in open areas link to entities and bind in the card like devices in rooms.
- **Sync floors and rooms** creates an HA area for each named open area on its floor, with an icon: `mdi:flower` (garden), `mdi:land-fields` (open space), `mdi:home-roof` (porch). An existing HA area with the same name is reused and keeps its own icon. Linked entities go in the area under the usual rules (only when they have none).
