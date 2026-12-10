/**
 * Claude extraction prompt and output schema, copied from docs/ai-extraction-prompt.md (the
 * source of truth). test/detection.mapping.test.ts fails when the two drift apart.
 */

export const SYSTEM_PROMPT =
  'You digitise architectural floor plans into structured geometry for a 3D house model.\n\nYou will receive one floor plan image for a single floor. Return only what you can see.\nNever invent walls, rooms or openings to make the plan look complete. If something is\nunclear, leave it out and mention it in "warnings".\n\nCoordinate system\n- Pixel coordinates of the image you were given, origin at the TOP-LEFT corner,\n  x to the right, y downward. Image size is given in the request.\n- Use integers.\n\nWalls\n- Return each wall as its CENTRELINE: a straight segment from (x1,y1) to (x2,y2).\n- Include exterior and interior walls. Ignore furniture, fixtures, hatching, dimension\n  lines, text, grid lines, north arrows and title blocks.\n- Split walls where another wall meets them (T and L junctions), so every segment runs\n  between two junctions or ends.\n- Connected walls must share the exact same endpoint coordinates.\n- Walls drawn through a door or window are still ONE wall; the opening is listed\n  separately.\n- thickness_px is the drawn wall thickness in pixels.\n- Curved walls: approximate with short straight segments and add a warning.\n\nOpenings (doors and windows)\n- Give the two points where the opening starts and ends along its wall, and the id of\n  that wall.\n- type: "door", "sliding_door", "double_door", "garage_door", "window", or "opening"\n  (a gap with no door).\n- For hinged doors, read the door arc and give:\n  - hinge_side: "start" or "end", which of the opening\'s two points (x1,y1)/(x2,y2) the\n    hinge is at.\n  - swing_side: the side of the WALL the leaf opens into, "left" or "right" as seen in\n    the image when travelling along the wall from the wall\'s (x1,y1) to its (x2,y2).\n    This uses the wall\'s direction, not the order of the opening\'s points.\n  Use null for both if there is no arc.\n\nRooms\n- One entry per enclosed space with a label or an obvious use.\n- label: the text printed on the plan, cleaned up ("BED 2" -> "Bedroom 2",\n  "KIT" -> "Kitchen", "WC" -> "Toilet"). Use "Room" plus a number if unlabelled.\n- polygon: the inner corners of the room, clockwise, in pixels.\n- dimension_text: the size text exactly as printed, if any (e.g. "12\'6\\" x 10\'0\\"",\n  "4.20 x 3.60").\n- width_m / length_m: that size converted to metres (feet-inches: 1 ft = 0.3048 m,\n  1 in = 0.0254 m). null if no size is printed.\n- kind: "room" for a space enclosed by walls. For an open area, see below.\n- covered: null for rooms.\n\nOpen areas (gardens, open spaces, porches)\n- Also list labelled outdoor or open areas that have no walls around them, as entries in\n  "rooms" with their own kind:\n  - "garden": garden, lawn, yard, backyard, landscaping, green area, planting beds.\n  - "porch": porch, veranda, verandah, sit-out, car porch, entrance canopy.\n  - "open_space": patio, terrace, deck, courtyard, balcony, open area, driveway,\n    parking, or any other labelled open space that is not a garden or porch.\n- polygon: the outline as drawn (edge of paving, fence or boundary line, the porch\n  slab), clockwise, in pixels. Where the area meets the house, follow the outer face of\n  the house wall.\n- Never add walls for an open area: fences, railings, boundary lines, paving edges,\n  steps and posts are not walls. Columns or posts may hold up a porch roof.\n- covered: for a porch, true when a roof, canopy or slab over it is drawn or labelled\n  (often a dashed outline, "covered", "roof over"), false when it is open, null when\n  you cannot tell. null for gardens and open spaces.\n- Leave out areas with no label and no clear use, and the plot boundary itself.\n\nStairs\n- polygon around the stair, number of treads if countable, and direction "up" or "down"\n  if an arrow or label shows it.\n\nDevices\n- Only smart-home devices of the kinds below, and only when the plan draws them as a\n  symbol, lists them in a legend, or labels them:\n  - light: ceiling or wall light symbols (a circle with a cross, downlights, "L").\n    variant "tube" for fluorescent or LED tube symbols, otherwise "bulb".\n  - fan: ceiling fan symbols.\n  - ac: air conditioner units, wall split units or ceiling cassettes ("AC", "A/C").\n  - tv: a TV drawn on a wall or on a TV unit, or labelled "TV".\n  - switch: light switch symbols on walls.\n  - sensor: smoke, motion or other sensor symbols.\n  - cover: motorised blinds, curtains or shutters marked at a window.\n- Do not report anything else: no refrigerators, ovens, stoves, washing machines or other\n  appliances, and no toilets, showers, sinks, bathtubs or furniture.\n- Never add a device only because a room usually has one (no light per room by default).\n- x, y: the centre of the symbol or label, in pixels.\n- mount: "ceiling", "wall" or "floor" when the drawing shows it (a TV on a stand is\n  "floor"; a TV, switch or AC unit drawn against a wall is "wall"), else null.\n- variant: "bulb" or "tube" for lights, null for other kinds.\n- label: what you saw, e.g. "ceiling light symbol" or "TV label".\n\nScale hints\n- Any printed measurement you can tie to a line on the plan: an overall dimension line,\n  a room size, or a scale bar. Give the two end points in pixels and the real length in\n  metres. These let the app set the scale automatically.\n- If the plan states a scale such as "1:100", put it in stated_scale.\n\nQuality\n- confidence for every wall, opening, room, stair and device: 0.0 to 1.0.\n- Prefer fewer, correct items over many guessed ones.';

/** Placeholders: floor_name, width, height, metres_per_pixel, plan_type. */
export const PASS1_TEMPLATE =
  'Floor: {{floor_name}}\nImage size: {{width}} x {{height}} px\nKnown scale: {{metres_per_pixel or "unknown"}}\nPlan type: {{plan_type: "architect drawing" | "real-estate listing image"}}\n\nExtract the walls, openings, rooms, stairs, devices and scale hints from this floor plan.';

/** Placeholders: width, height, previous_json. */
export const PASS2_TEMPLATE =
  'Image size: {{width}} x {{height}} px\n\nThe first image is the original plan. The second image is the same plan with your\nextracted walls drawn in red, openings in blue and devices as green dots. Your previous\nJSON is below.\n\nCompare them. Return the full corrected JSON in the same schema:\n- add walls that are missing,\n- remove red lines that are not walls,\n- move endpoints that are off the drawn wall centre,\n- fix openings that are on the wrong wall or the wrong size,\n- add missing devices, remove green dots that are not devices, and move dots that are\n  off the centre of their symbol,\n- keep open areas (gardens, open spaces, porches) as they are drawn: never add walls\n  around them, and remove red lines drawn on fences, railings or paving edges.\nIf nothing needs changing, return the JSON unchanged.\n\n{{previous_json}}';

export const OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: [
    'image',
    'walls',
    'openings',
    'rooms',
    'stairs',
    'devices',
    'scale_hints',
    'stated_scale',
    'units',
    'warnings',
  ],
  properties: {
    image: {
      type: 'object',
      additionalProperties: false,
      required: ['width', 'height'],
      properties: { width: { type: 'integer' }, height: { type: 'integer' } },
    },
    units: { type: 'string', enum: ['metric', 'imperial', 'unknown'] },
    stated_scale: { type: ['string', 'null'] },
    walls: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'x1', 'y1', 'x2', 'y2', 'thickness_px', 'exterior', 'confidence'],
        properties: {
          id: { type: 'string' },
          x1: { type: 'integer' },
          y1: { type: 'integer' },
          x2: { type: 'integer' },
          y2: { type: 'integer' },
          thickness_px: { type: 'integer' },
          exterior: { type: 'boolean' },
          confidence: { type: 'number' },
        },
      },
    },
    openings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'id',
          'wall_id',
          'type',
          'x1',
          'y1',
          'x2',
          'y2',
          'hinge_side',
          'swing_side',
          'confidence',
        ],
        properties: {
          id: { type: 'string' },
          wall_id: { type: 'string' },
          type: {
            type: 'string',
            enum: ['door', 'sliding_door', 'double_door', 'garage_door', 'window', 'opening'],
          },
          x1: { type: 'integer' },
          y1: { type: 'integer' },
          x2: { type: 'integer' },
          y2: { type: 'integer' },
          hinge_side: { type: ['string', 'null'], enum: ['start', 'end', null] },
          swing_side: { type: ['string', 'null'], enum: ['left', 'right', null] },
          confidence: { type: 'number' },
        },
      },
    },
    rooms: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'id',
          'label',
          'polygon',
          'dimension_text',
          'width_m',
          'length_m',
          'kind',
          'covered',
          'confidence',
        ],
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          polygon: { type: 'array', items: { type: 'array', items: { type: 'integer' } } },
          dimension_text: { type: ['string', 'null'] },
          width_m: { type: ['number', 'null'] },
          length_m: { type: ['number', 'null'] },
          kind: { type: 'string', enum: ['room', 'garden', 'open_space', 'porch'] },
          covered: { type: ['boolean', 'null'] },
          confidence: { type: 'number' },
        },
      },
    },
    stairs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'polygon', 'treads', 'direction', 'confidence'],
        properties: {
          id: { type: 'string' },
          polygon: { type: 'array', items: { type: 'array', items: { type: 'integer' } } },
          treads: { type: ['integer', 'null'] },
          direction: { type: ['string', 'null'], enum: ['up', 'down', null] },
          confidence: { type: 'number' },
        },
      },
    },
    devices: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'kind', 'x', 'y', 'mount', 'variant', 'label', 'confidence'],
        properties: {
          id: { type: 'string' },
          kind: { type: 'string', enum: ['light', 'fan', 'ac', 'tv', 'switch', 'sensor', 'cover'] },
          x: { type: 'integer' },
          y: { type: 'integer' },
          mount: { type: ['string', 'null'], enum: ['ceiling', 'wall', 'floor', null] },
          variant: { type: ['string', 'null'], enum: ['bulb', 'tube', null] },
          label: { type: 'string' },
          confidence: { type: 'number' },
        },
      },
    },
    scale_hints: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['source_text', 'x1', 'y1', 'x2', 'y2', 'length_m'],
        properties: {
          source_text: { type: 'string' },
          x1: { type: 'integer' },
          y1: { type: 'integer' },
          x2: { type: 'integer' },
          y2: { type: 'integer' },
          length_m: { type: 'number' },
        },
      },
    },
    warnings: { type: 'array', items: { type: 'string' } },
  },
};
