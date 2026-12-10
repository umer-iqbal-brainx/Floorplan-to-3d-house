# Floor Plan Extraction with Claude (Internal Draft)

2026-11-27 · Used by the API's `detection` module (M4)

## How the call works

- **Model:** `claude-opus-5-5`, adaptive thinking (default), `output_config.effort: "high"` ([effort docs](https://platform.claude.com/docs/en/build-with-claude/effort.md)).
- **Output:** structured outputs (`output_config.format` with the JSON schema below), so the response is always valid JSON ([structured outputs docs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs.md)).
- **Refusal fallback:** `fallbacks: "default"` with beta `server-side-fallback-2026-07-01`. Check `stop_reason` before reading content ([model migration guide, Claude Opus 5 → new API features](https://platform.claude.com/docs/en/about-claude/models/migration-guide.md)).
- Names verified 2026-11-27 against the Claude API reference bundled with Claude Code (TypeScript SDK README and model migration guide).
- **Image:** MinIO keeps the original upload. The API makes a resized copy for Claude (long edge capped, aspect kept) and passes that copy's exact `width`/`height` in the prompt. Claude's coordinates are therefore in resized-pixel space: post-processing multiplies them by `original / resized`, and any `metres_per_pixel` sent in the prompt is converted to resized-pixel units first.
- **Two passes:**
  1. **Extract:** plan image + prompt below → JSON.
  2. **Review (optional, on by default):** our code draws the extracted walls (red), openings (blue) and devices (green dots) over the plan and sends that overlay back with the JSON, asking for corrections only. This catches missed and misplaced walls cheaply.
- **Post-processing in code (not by Claude), in this order:**
  1. Rescale coordinates from resized to original pixels.
  2. Merge endpoints closer than ~8 px, snap near-orthogonal walls to 0°/90° only when the snap moves an end by no more than that tolerance (real plans have slightly slanted walls that must stay slanted), drop zero-length walls.
  3. Split walls at T-junctions (graph segments, see note below), then re-attach every opening to the segment that contains it. Claude's `wall_id` refers to pre-split walls, so it is only a hint.
  4. Convert to metres with the scale and **flip y** (image y-down, top-left origin → plan Y-up, bottom-left origin: `y_m = (imageHeight - y_px) * mPerPx`).
  5. Normalise room/stair polygons to counter-clockwise in the Y-up frame (the flip changes the sign of the winding). Do **not** invert `swing_side`: Claude reads "left of start->end" off the picture, and the visual left in a y-down image, `(dy, -dx)`, becomes the standard left normal `(-dy', dx')` after the flip, so "left" stays "left". `hinge_side` is re-expressed against the final segment direction (flipped if the opening's points run against it), and `swing_side` is flipped only if the final segment runs opposite to Claude's `wall_id` wall. Verified in Spike C by unit tests and by drawing the swing arcs back onto the source image (`spikes/claude-extraction`, test "door swing after y-flip"). Earlier drafts of this doc said to invert `swing_side`; that put every door on the wrong side.
- **Junction splitting vs. "walls never split":** walls are split only at real junctions in the wall graph so corners join cleanly. They are never split or duplicated per room (see plan decisions).
- **Data rule:** only sample, public or BrainX-owned plans go to the API. Client plans need written approval first (org policy).

## System prompt

```text
You digitise architectural floor plans into structured geometry for a 3D house model.

You will receive one floor plan image for a single floor. Return only what you can see.
Never invent walls, rooms or openings to make the plan look complete. If something is
unclear, leave it out and mention it in "warnings".

Coordinate system
- Pixel coordinates of the image you were given, origin at the TOP-LEFT corner,
  x to the right, y downward. Image size is given in the request.
- Use integers.

Walls
- Return each wall as its CENTRELINE: a straight segment from (x1,y1) to (x2,y2).
- Include exterior and interior walls. Ignore furniture, fixtures, hatching, dimension
  lines, text, grid lines, north arrows and title blocks.
- Split walls where another wall meets them (T and L junctions), so every segment runs
  between two junctions or ends.
- Connected walls must share the exact same endpoint coordinates.
- Walls drawn through a door or window are still ONE wall; the opening is listed
  separately.
- thickness_px is the drawn wall thickness in pixels.
- Curved walls: approximate with short straight segments and add a warning.

Openings (doors and windows)
- Give the two points where the opening starts and ends along its wall, and the id of
  that wall.
- type: "door", "sliding_door", "double_door", "garage_door", "window", or "opening"
  (a gap with no door).
- For hinged doors, read the door arc and give:
  - hinge_side: "start" or "end", which of the opening's two points (x1,y1)/(x2,y2) the
    hinge is at.
  - swing_side: the side of the WALL the leaf opens into, "left" or "right" as seen in
    the image when travelling along the wall from the wall's (x1,y1) to its (x2,y2).
    This uses the wall's direction, not the order of the opening's points.
  Use null for both if there is no arc.

Rooms
- One entry per enclosed space with a label or an obvious use.
- label: the text printed on the plan, cleaned up ("BED 2" -> "Bedroom 2",
  "KIT" -> "Kitchen", "WC" -> "Toilet"). Use "Room" plus a number if unlabelled.
- polygon: the inner corners of the room, clockwise, in pixels.
- dimension_text: the size text exactly as printed, if any (e.g. "12'6\" x 10'0\"",
  "4.20 x 3.60").
- width_m / length_m: that size converted to metres (feet-inches: 1 ft = 0.3048 m,
  1 in = 0.0254 m). null if no size is printed.
- kind: "room" for a space enclosed by walls. For an open area, see below.
- covered: null for rooms.

Open areas (gardens, open spaces, porches)
- Also list labelled outdoor or open areas that have no walls around them, as entries in
  "rooms" with their own kind:
  - "garden": garden, lawn, yard, backyard, landscaping, green area, planting beds.
  - "porch": porch, veranda, verandah, sit-out, car porch, entrance canopy.
  - "open_space": patio, terrace, deck, courtyard, balcony, open area, driveway,
    parking, or any other labelled open space that is not a garden or porch.
- polygon: the outline as drawn (edge of paving, fence or boundary line, the porch
  slab), clockwise, in pixels. Where the area meets the house, follow the outer face of
  the house wall.
- Never add walls for an open area: fences, railings, boundary lines, paving edges,
  steps and posts are not walls. Columns or posts may hold up a porch roof.
- covered: for a porch, true when a roof, canopy or slab over it is drawn or labelled
  (often a dashed outline, "covered", "roof over"), false when it is open, null when
  you cannot tell. null for gardens and open spaces.
- Leave out areas with no label and no clear use, and the plot boundary itself.

Stairs
- polygon around the stair, number of treads if countable, and direction "up" or "down"
  if an arrow or label shows it.

Devices
- Only smart-home devices of the kinds below, and only when the plan draws them as a
  symbol, lists them in a legend, or labels them:
  - light: ceiling or wall light symbols (a circle with a cross, downlights, "L").
    variant "tube" for fluorescent or LED tube symbols, otherwise "bulb".
  - fan: ceiling fan symbols.
  - ac: air conditioner units, wall split units or ceiling cassettes ("AC", "A/C").
  - tv: a TV drawn on a wall or on a TV unit, or labelled "TV".
  - switch: light switch symbols on walls.
  - sensor: smoke, motion or other sensor symbols.
  - cover: motorised blinds, curtains or shutters marked at a window.
- Do not report anything else: no refrigerators, ovens, stoves, washing machines or other
  appliances, and no toilets, showers, sinks, bathtubs or furniture.
- Never add a device only because a room usually has one (no light per room by default).
- x, y: the centre of the symbol or label, in pixels.
- mount: "ceiling", "wall" or "floor" when the drawing shows it (a TV on a stand is
  "floor"; a TV, switch or AC unit drawn against a wall is "wall"), else null.
- variant: "bulb" or "tube" for lights, null for other kinds.
- label: what you saw, e.g. "ceiling light symbol" or "TV label".

Scale hints
- Any printed measurement you can tie to a line on the plan: an overall dimension line,
  a room size, or a scale bar. Give the two end points in pixels and the real length in
  metres. These let the app set the scale automatically.
- If the plan states a scale such as "1:100", put it in stated_scale.

Quality
- confidence for every wall, opening, room, stair and device: 0.0 to 1.0.
- Prefer fewer, correct items over many guessed ones.
```

## User message (pass 1)

```text
Floor: {{floor_name}}
Image size: {{width}} x {{height}} px
Known scale: {{metres_per_pixel or "unknown"}}
Plan type: {{plan_type: "architect drawing" | "real-estate listing image"}}

Extract the walls, openings, rooms, stairs, devices and scale hints from this floor plan.
```

Image block first, then this text.

## User message (pass 2, review)

```text
Image size: {{width}} x {{height}} px

The first image is the original plan. The second image is the same plan with your
extracted walls drawn in red, openings in blue and devices as green dots. Your previous
JSON is below.

Compare them. Return the full corrected JSON in the same schema:
- add walls that are missing,
- remove red lines that are not walls,
- move endpoints that are off the drawn wall centre,
- fix openings that are on the wrong wall or the wrong size,
- add missing devices, remove green dots that are not devices, and move dots that are
  off the centre of their symbol,
- keep open areas (gardens, open spaces, porches) as they are drawn: never add walls
  around them, and remove red lines drawn on fences, railings or paving edges.
If nothing needs changing, return the JSON unchanged.

{{previous_json}}
```

## Output schema

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["image", "walls", "openings", "rooms", "stairs", "devices", "scale_hints", "stated_scale", "units", "warnings"],
  "properties": {
    "image": {
      "type": "object", "additionalProperties": false,
      "required": ["width", "height"],
      "properties": { "width": { "type": "integer" }, "height": { "type": "integer" } }
    },
    "units": { "type": "string", "enum": ["metric", "imperial", "unknown"] },
    "stated_scale": { "type": ["string", "null"] },
    "walls": {
      "type": "array",
      "items": {
        "type": "object", "additionalProperties": false,
        "required": ["id", "x1", "y1", "x2", "y2", "thickness_px", "exterior", "confidence"],
        "properties": {
          "id": { "type": "string" },
          "x1": { "type": "integer" }, "y1": { "type": "integer" },
          "x2": { "type": "integer" }, "y2": { "type": "integer" },
          "thickness_px": { "type": "integer" },
          "exterior": { "type": "boolean" },
          "confidence": { "type": "number" }
        }
      }
    },
    "openings": {
      "type": "array",
      "items": {
        "type": "object", "additionalProperties": false,
        "required": ["id", "wall_id", "type", "x1", "y1", "x2", "y2", "hinge_side", "swing_side", "confidence"],
        "properties": {
          "id": { "type": "string" },
          "wall_id": { "type": "string" },
          "type": { "type": "string", "enum": ["door", "sliding_door", "double_door", "garage_door", "window", "opening"] },
          "x1": { "type": "integer" }, "y1": { "type": "integer" },
          "x2": { "type": "integer" }, "y2": { "type": "integer" },
          "hinge_side": { "type": ["string", "null"], "enum": ["start", "end", null] },
          "swing_side": { "type": ["string", "null"], "enum": ["left", "right", null] },
          "confidence": { "type": "number" }
        }
      }
    },
    "rooms": {
      "type": "array",
      "items": {
        "type": "object", "additionalProperties": false,
        "required": ["id", "label", "polygon", "dimension_text", "width_m", "length_m", "kind", "covered", "confidence"],
        "properties": {
          "id": { "type": "string" },
          "label": { "type": "string" },
          "polygon": {
            "type": "array",
            "items": { "type": "array", "items": { "type": "integer" } }
          },
          "dimension_text": { "type": ["string", "null"] },
          "width_m": { "type": ["number", "null"] },
          "length_m": { "type": ["number", "null"] },
          "kind": { "type": "string", "enum": ["room", "garden", "open_space", "porch"] },
          "covered": { "type": ["boolean", "null"] },
          "confidence": { "type": "number" }
        }
      }
    },
    "stairs": {
      "type": "array",
      "items": {
        "type": "object", "additionalProperties": false,
        "required": ["id", "polygon", "treads", "direction", "confidence"],
        "properties": {
          "id": { "type": "string" },
          "polygon": {
            "type": "array",
            "items": { "type": "array", "items": { "type": "integer" } }
          },
          "treads": { "type": ["integer", "null"] },
          "direction": { "type": ["string", "null"], "enum": ["up", "down", null] },
          "confidence": { "type": "number" }
        }
      }
    },
    "devices": {
      "type": "array",
      "items": {
        "type": "object", "additionalProperties": false,
        "required": ["id", "kind", "x", "y", "mount", "variant", "label", "confidence"],
        "properties": {
          "id": { "type": "string" },
          "kind": { "type": "string", "enum": ["light", "fan", "ac", "tv", "switch", "sensor", "cover"] },
          "x": { "type": "integer" }, "y": { "type": "integer" },
          "mount": { "type": ["string", "null"], "enum": ["ceiling", "wall", "floor", null] },
          "variant": { "type": ["string", "null"], "enum": ["bulb", "tube", null] },
          "label": { "type": "string" },
          "confidence": { "type": "number" }
        }
      }
    },
    "scale_hints": {
      "type": "array",
      "items": {
        "type": "object", "additionalProperties": false,
        "required": ["source_text", "x1", "y1", "x2", "y2", "length_m"],
        "properties": {
          "source_text": { "type": "string" },
          "x1": { "type": "integer" }, "y1": { "type": "integer" },
          "x2": { "type": "integer" }, "y2": { "type": "integer" },
          "length_m": { "type": "number" }
        }
      }
    },
    "warnings": { "type": "array", "items": { "type": "string" } }
  }
}
```

## Things to check during M4

- How close Claude's pixel coordinates land on real walls (the main accuracy risk). If too loose, try sending the image with a light pixel grid, or crop into tiles and merge.
- Whether pass 2 improves the score enough to justify its cost.
- That the request parameters above (`output_config.effort`, `output_config.format`, `fallbacks: "default"`, beta `server-side-fallback-2026-07-01`) match the current API docs and SDK; link the doc page next to each in the code.
- That structured outputs accept every schema keyword above (nullable enums, nested arrays). Adjust if the API rejects any of them.
- Cost per plan, logged from `response.usage`.
