// Post-processing plus PlanDoc mapping on a recorded-style Claude answer (no API calls).
import { PlanDocSchema, type Wall } from '@floorplan/plan-schema';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makeClaudeClient } from '../src/detection/detection.module.js';
import { postprocess, signedArea } from '../src/detection/postprocess.js';
import { OUTPUT_SCHEMA, PASS1_TEMPLATE, SYSTEM_PROMPT } from '../src/detection/prompt.js';
import { parseRaw } from '../src/detection/raw-schema.js';
import { toPlanDoc } from '../src/detection/to-plan-doc.js';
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

  it('gives every item a unique id and a confidence', () => {
    const ids = [...plan.walls, ...plan.openings, ...plan.rooms, ...plan.stairs].map((x) => x.id);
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
});
