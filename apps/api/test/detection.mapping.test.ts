// Post-processing plus PlanDoc mapping on a recorded-style Claude answer (no API calls).
import { PlanDocSchema, type Wall } from '@floorplan/plan-schema';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makeClaudeClient } from '../src/detection/detection.module.js';
import { postprocess, signedArea } from '../src/detection/postprocess.js';
import {
  OUTPUT_SCHEMA,
  PASS1_TEMPLATE,
  PASS2_TEMPLATE,
  SYSTEM_PROMPT,
} from '../src/detection/prompt.js';
import { parseRaw } from '../src/detection/raw-schema.js';
import { placeDevice, toPlanDoc } from '../src/detection/to-plan-doc.js';
import { fill } from '../src/detection/detection.service.js';
import { loadConfig } from '../src/config.js';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/claude-two-rooms.json', import.meta.url), 'utf8'),
) as unknown;

// Claude saw a 500 x 400 copy of a 1000 x 800 original.
const raw = parseRaw(fixture)!;
const res = postprocess(raw, { originalWidth: 1000, originalHeight: 800 });
const floorAbove = { id: 'f1', direction: 'up' as const };
const mapped = toPlanDoc(res.plan, { floorId: 'f0', stairTarget: floorAbove });
const plan = mapped.plan;

const len = (w: Wall) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
const key = (p: { x: number; y: number }) => `${p.x},${p.y}`;

describe('AI draft from a Claude answer', () => {
  it('passes the shared plan schema', () => {
    const parsed = PlanDocSchema.safeParse(plan);
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  });

  it('takes the scale from the printed dimension (10 m over 800 original px)', () => {
    expect(res.scaleSource).toBe('hints');
    expect(res.mPerPx).toBeCloseTo(0.0125, 6);
  });

  it('splits walls only at the T-junctions, never per room, and marks them as AI', () => {
    // top and bottom split where the middle wall meets them; left, right and middle stay whole.
    expect(plan.walls).toHaveLength(7);
    expect(plan.walls.every((w) => w.source === 'ai')).toBe(true);
    const segs = new Set(plan.walls.map((w) => [key(w.a), key(w.b)].sort().join('|')));
    expect(segs.size).toBe(plan.walls.length);
    // Total length: perimeter 10 + 7.5 + 10 + 7.5 plus the 7.5 m middle wall, nothing doubled.
    expect(plan.walls.reduce((s, w) => s + len(w), 0)).toBeCloseTo(42.5, 1);
  });

  it('converts to metres with the y-flip (image top becomes the high y)', () => {
    const ys = plan.walls.flatMap((w) => [w.a.y, w.b.y]);
    expect(Math.max(...ys)).toBeCloseTo((800 - 100) * 0.0125, 3);
    // The bottom-left corner was drawn 1 px apart (350 / 351); merging averages it.
    expect(Math.min(...ys)).toBeCloseTo((800 - 700) * 0.0125, 1);
  });

  it('re-attaches openings to the split segment that holds them', () => {
    const win = plan.openings.find((o) => o.kind === 'window')!;
    const host = plan.walls.find((w) => w.id === win.wallId)!;
    // The window sits on the right half of the top wall.
    expect(Math.min(host.a.x, host.b.x)).toBeCloseTo(6.25, 2);
    expect(win.widthM).toBeCloseTo(2.5, 2);
    const door = plan.openings.find((o) => o.kind === 'door')!;
    const mid = plan.walls.find((w) => w.id === door.wallId)!;
    expect(mid.exterior).toBe(false);
    expect(door.widthM).toBeCloseTo(1.125, 2);
  });

  it('drops an opening that is on no wall and says so', () => {
    expect(plan.openings).toHaveLength(2);
    expect(res.warnings.join()).toMatch(/Opening ghost is not on any wall/);
  });

  it('keeps room labels and makes polygons counter-clockwise', () => {
    expect(plan.rooms.map((r) => r.label)).toEqual(['Living Room', 'Kitchen']);
    for (const r of plan.rooms) expect(signedArea(r.polygon)).toBeGreaterThan(0);
  });

  it('leads stairs to the next floor and fills what the plan does not show', () => {
    expect(plan.stairs[0]).toMatchObject({ fromFloorId: 'f0', toFloorId: 'f1', direction: 'up' });
    expect(mapped.defaulted.join()).toMatch(/tread count/);
    expect(mapped.defaulted.join()).toMatch(/height and sill/);
  });

  it('drops stairs when the project has only one floor', () => {
    const solo = toPlanDoc(res.plan, { floorId: 'f0', stairTarget: null });
    expect(solo.plan.stairs).toEqual([]);
    expect(solo.dropped.join()).toMatch(/no other floor/);
  });

  it('puts devices in their room, on the wall face when wall-mounted', () => {
    const living = plan.rooms.find((r) => r.label === 'Living Room')!.id;
    const kitchen = plan.rooms.find((r) => r.label === 'Kitchen')!.id;
    const light = plan.devices.find((d) => d.kind === 'light')!;
    expect(light).toMatchObject({ roomId: living, variant: 'tube', entityId: null });
    expect(light.mount).toBeUndefined(); // ceiling is the default, so it is not stored
    expect(light.position.x).toBeCloseTo(150 * 0.025, 2);
    expect(light.position.y).toBeCloseTo((400 - 200) * 0.025, 2);

    const tv = plan.devices.find((d) => d.kind === 'tv')!;
    const left = plan.walls.find((w) => w.id === tv.wallId)!;
    expect(tv.roomId).toBe(living);
    expect(tv.mount).toBeUndefined(); // wall is the TV default
    // On the room-side face of the left wall: centreline x plus half the thickness.
    expect(tv.position.x).toBeCloseTo((left.a.x + left.b.x) / 2 + left.thicknessM / 2, 3);
    expect(tv.position.y).toBeCloseTo(5, 2);

    const sw = plan.devices.find((d) => d.kind === 'switch')!;
    const mid = plan.walls.find((w) => w.id === sw.wallId)!;
    expect(mid.exterior).toBe(false);
    expect(sw.roomId).toBe(kitchen);
    expect(sw.position.x).toBeGreaterThan((mid.a.x + mid.b.x) / 2); // kitchen side
  });

  it('falls back to another mount, or drops a device, when no wall is near', () => {
    const ac = plan.devices.find((d) => d.kind === 'ac')!;
    expect(ac.mount).toBe('ceiling');
    expect(ac.wallId).toBeUndefined();
    const fan = plan.devices.find((d) => d.kind === 'fan')!;
    expect(fan.mount).toBeUndefined();
    expect(mapped.defaulted.join()).toMatch(
      /ai-ac-1: mount \(no wall close enough, set to ceiling\)/,
    );
    expect(mapped.defaulted.join()).toMatch(/ai-fan-1: mount \(floor is not possible\)/);
    expect(mapped.defaulted.join()).toMatch(/ai-switch-1: mount/);
    expect(plan.devices.filter((d) => d.kind === 'switch')).toHaveLength(1);
    expect(mapped.dropped.join()).toMatch(
      /switch "switch symbol far from any wall": no wall close enough/,
    );
  });

  it('gives a device drawn on the wall line the room its face looks into', () => {
    const wall: Wall = {
      id: 'w',
      a: { x: 0, y: 0 },
      b: { x: 4, y: 0 },
      thicknessM: 0.2,
      exterior: false,
      source: 'ai',
    };
    const box = (y0: number, y1: number) => [
      { x: 0.1, y: y0 },
      { x: 3.9, y: y0 },
      { x: 3.9, y: y1 },
      { x: 0.1, y: y1 },
    ];
    const small = { id: 'small', label: 'Small', polygon: box(0.1, 3) };
    const large = { id: 'large', label: 'Large', polygon: box(-6, -0.1) };
    // Inside the wall thickness, slightly below the centreline: nearest centroid is the small
    // room, but the switch hangs on the large room's face, so it belongs to the large room.
    const out = placeDevice(
      {
        id: 's',
        kind: 'switch',
        at: { x: 2, y: -0.01 },
        mount: 'wall',
        variant: null,
        label: 'switch',
        confidence: 1,
      },
      [wall],
      [small, large],
    );
    expect(out).toMatchObject({ roomId: 'large', wallId: 'w', position: { x: 2, y: -0.1 } });
  });

  it('drops devices when the draft has no rooms', () => {
    const roomless = toPlanDoc({ ...res.plan, rooms: [] }, { floorId: 'f0', stairTarget: null });
    expect(roomless.plan.devices).toEqual([]);
    expect(roomless.dropped.join()).toMatch(/no room to put it in/);
  });

  it('reads answers from before devices were added', () => {
    const old: Record<string, unknown> = { ...(fixture as Record<string, unknown>) };
    delete old.devices;
    expect(parseRaw(old)?.devices).toEqual([]);
  });

  it('gives every item a unique id and a confidence', () => {
    const ids = [
      ...plan.walls,
      ...plan.openings,
      ...plan.rooms,
      ...plan.stairs,
      ...plan.devices,
    ].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(mapped.confidence[id]).toBeGreaterThan(0);
  });

  it('uses the floor scale when it is given', () => {
    const given = postprocess(raw, { originalWidth: 1000, originalHeight: 800, mPerPx: 0.02 });
    expect(given.scaleSource).toBe('given');
    expect(given.mPerPx).toBe(0.02);
  });

  it('rejects an answer in the wrong shape', () => {
    expect(parseRaw({ walls: [] })).toBeNull();
  });
});

describe('open areas from a Claude answer', () => {
  const area = (id: string, label: string, kind: string, covered: boolean | null, y0: number) => ({
    id,
    label,
    polygon: [
      [54, y0],
      [246, y0],
      [246, y0 + 40],
      [54, y0 + 40],
    ],
    dimension_text: null,
    width_m: null,
    length_m: null,
    kind,
    covered,
    confidence: 0.8,
  });
  const base = fixture as { rooms: unknown[] };
  const withAreas = parseRaw({
    ...base,
    rooms: [
      ...base.rooms,
      area('a1', 'Porch', 'porch', true, 350),
      area('a2', 'Sit-out', 'porch', false, 350),
      area('a3', 'Garden', 'garden', null, 0),
      // A cover on a garden is not possible: dropped, not an invalid plan.
      area('a4', 'Patio', 'open_space', true, 0),
    ],
  })!;
  const out = toPlanDoc(postprocess(withAreas, { originalWidth: 1000, originalHeight: 800 }).plan, {
    floorId: 'f0',
    stairTarget: floorAbove,
  }).plan;
  const byLabel = (l: string) => out.rooms.find((r) => r.label === l)!;

  it('maps each kind to an open area and keeps walled rooms as they were', () => {
    expect(byLabel('Living Room').openKind).toBeUndefined();
    expect(byLabel('Garden').openKind).toBe('garden');
    expect(byLabel('Patio').openKind).toBe('open_space');
    expect(byLabel('Porch').openKind).toBe('porch');
  });

  it('covers only porches Claude saw a roof over', () => {
    expect(byLabel('Porch').covered).toBe(true);
    expect(byLabel('Sit-out').covered).toBeUndefined();
    expect(byLabel('Patio').covered).toBeUndefined();
    const parsed = PlanDocSchema.safeParse(out);
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  });

  it('reads an answer from before open areas as walled rooms', () => {
    expect(raw.rooms.every((r) => r.kind === 'room' && r.covered === null)).toBe(true);
  });
});

describe('prompt', () => {
  it('fills every placeholder of the pass-1 message', () => {
    const text = fill(PASS1_TEMPLATE, {
      floor_name: 'Ground',
      width: '500',
      height: '400',
      metres_per_pixel: 'unknown',
      plan_type: 'architect drawing',
    });
    expect(text).toContain('Image size: 500 x 400 px');
    expect(text).not.toContain('{{');
  });

  it('matches docs/ai-extraction-prompt.md', () => {
    const md = readFileSync(
      new URL('../../../docs/ai-extraction-prompt.md', import.meta.url),
      'utf8',
    );
    expect(md).toContain(SYSTEM_PROMPT);
    expect(md).toContain(PASS1_TEMPLATE);
    expect(md).toContain(PASS2_TEMPLATE);
    const schemaText = md.slice(md.indexOf('## Output schema'));
    const start = schemaText.indexOf('```json\n') + '```json\n'.length;
    const json = schemaText.slice(start, schemaText.indexOf('\n```', start));
    expect(JSON.parse(json)).toEqual(OUTPUT_SCHEMA);
  });
});

describe('Claude client choice', () => {
  const base = {
    DATABASE_URL: 'postgres://u:p@localhost:5432/db',
    MINIO_ENDPOINT: 'localhost',
    MINIO_ACCESS_KEY: 'floorplan',
    MINIO_SECRET_KEY: 'secret-secret',
    MINIO_BUCKET: 'floorplan',
  };

  it('is off without a key or bridge', () => {
    expect(makeClaudeClient(loadConfig(base))).toBeNull();
  });

  it('prefers the API key over the bridge', () => {
    const cfg = loadConfig({
      ...base,
      ANTHROPIC_API_KEY: 'sk-test',
      CLAUDE_BRIDGE_URL: 'http://127.0.0.1:3100',
    });
    expect(makeClaudeClient(cfg)?.backend).toBe('api');
    expect(
      makeClaudeClient(loadConfig({ ...base, CLAUDE_BRIDGE_URL: 'http://127.0.0.1:3100' }))
        ?.backend,
    ).toBe('bridge');
  });

  it('never puts the key in a config error', () => {
    expect(() =>
      loadConfig({ ...base, ANTHROPIC_API_KEY: 'sk-secret', CLAUDE_BRIDGE_URL: 'ftp://x' }),
    ).toThrow(/CLAUDE_BRIDGE_URL/);
    try {
      loadConfig({ ...base, ANTHROPIC_API_KEY: 'sk-secret', CLAUDE_BRIDGE_URL: 'ftp://x' });
    } catch (err) {
      expect(String(err)).not.toContain('sk-secret');
    }
  });

  it('has a system prompt', () => {
    expect(SYSTEM_PROMPT).toMatch(/floor plans/);
  });

  it('asks for gardens, open spaces and porches without walls', () => {
    expect(SYSTEM_PROMPT).toMatch(/Open areas \(gardens, open spaces, porches\)/);
    expect(SYSTEM_PROMPT).toMatch(/Never add walls for an open area/);
    expect(PASS2_TEMPLATE).toMatch(/never add walls\s+around them/);
  });
});
