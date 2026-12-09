import { emptyPlanDoc, type DetectionJob, type PlanDoc } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { canUndo } from '../editor/model';
import { doc, initState, plan, reduce, type Ctx } from '../editor/model';
import { idGen, planWith, wall } from '../editor/testUtil';
import { draftSummary, elapsed, hasWork, replaceWarning, scaleNote, usageSummary } from './draft';

const aiPlan: PlanDoc = {
  ...planWith([
    { ...wall('ai-wall-1', 0, 0, 4, 0), source: 'ai' },
    { ...wall('ai-wall-2', 4, 0, 4, 3), source: 'ai' },
    { ...wall('ai-wall-3', 4, 3, 0, 3), source: 'ai' },
    { ...wall('ai-wall-4', 0, 3, 0, 0), source: 'ai' },
  ]),
  openings: [
    {
      id: 'ai-door-1',
      wallId: 'ai-wall-1',
      kind: 'door',
      t: 0.5,
      widthM: 0.9,
      heightM: 2.1,
      sillM: 0,
      hinge: 'start',
      swing: 'left',
    },
  ],
  rooms: [
    {
      id: 'ai-room-1',
      label: 'Kitchen',
      polygon: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 3 },
        { x: 0, y: 3 },
      ],
    },
  ],
};

const job = (calls: DetectionJob['calls'], totalCostUsd: number | null): DetectionJob => ({
  floorId: 'f',
  status: 'done',
  stage: null,
  startedAt: '2026-12-08T10:00:00Z',
  finishedAt: '2026-12-08T10:01:00Z',
  error: null,
  draft: null,
  calls,
  totalCostUsd,
});

describe('AI panel text', () => {
  it('knows when a floor has work a draft would replace', () => {
    expect(hasWork(emptyPlanDoc())).toBe(false);
    expect(hasWork(aiPlan)).toBe(true);
    expect(replaceWarning(aiPlan)).toMatch(/already has 4 walls, 1 door or window\./);
  });

  it('summarises a draft', () => {
    expect(draftSummary(aiPlan)).toBe('4 walls, 1 door, 1 room');
    const withDevices: PlanDoc = {
      ...aiPlan,
      devices: [
        {
          id: 'ai-light-1',
          kind: 'light',
          position: { x: 2, y: 1.5 },
          roomId: 'ai-room-1',
          entityId: null,
        },
        {
          id: 'ai-tv-1',
          kind: 'tv',
          position: { x: 2, y: 0.05 },
          roomId: 'ai-room-1',
          entityId: null,
          wallId: 'ai-wall-1',
        },
      ],
    };
    expect(draftSummary(withDevices)).toBe('4 walls, 1 door, 1 room, 2 devices');
  });

  it('explains where the scale came from', () => {
    const base = { plan: aiPlan, confidence: {}, warnings: [], defaulted: [] };
    expect(scaleNote({ ...base, mPerPx: 0.0125, scaleSource: 'hints' }).text).toMatch(
      /printed sizes \(0\.0125 m per pixel\)/,
    );
    expect(scaleNote({ ...base, mPerPx: 0.01, scaleSource: 'default' }).warn).toBe(true);
  });

  it('reports token usage and cost, or says the bridge has none', () => {
    const call = (pass: 1 | 2, inputTokens: number | null) => ({
      pass,
      model: 'claude-opus-5-5',
      inputTokens,
      outputTokens: inputTokens === null ? null : 5000,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUsd: null,
      latencyMs: 1,
    });
    expect(usageSummary(job([call(1, 3000), call(2, 6500)], 0.236))).toBe(
      '2 calls: 9,500 tokens in, 10,000 out, about USD 0.24',
    );
    expect(usageSummary(job([call(1, null)], null))).toBeNull();
  });

  it('formats elapsed time', () => {
    expect(elapsed(7_400)).toBe('0:07');
    expect(elapsed(135_000)).toBe('2:15');
  });
});

describe('editor: loadPlan', () => {
  const ctx: Ctx = { newId: idGen(), floorId: 'g', floors: [{ id: 'g', name: 'G', index: 0 }] };

  it('replaces plan and scale in one undo step, keeping the AI room labels', () => {
    let s = initState({ plan: emptyPlanDoc(), mPerPx: 0.01, offset: { x: 0, y: 0 } }, ctx);
    s = reduce(s, { type: 'loadPlan', plan: aiPlan, mPerPx: 0.0125 }, ctx);
    expect(doc(s).mPerPx).toBe(0.0125);
    expect(plan(s).walls).toHaveLength(4);
    expect(plan(s).rooms.map((r) => r.label)).toEqual(['Kitchen']);
    expect(plan(s).openings).toHaveLength(1);

    s = reduce(s, { type: 'undo' }, ctx);
    expect(plan(s).walls).toHaveLength(0);
    expect(doc(s).mPerPx).toBe(0.01);
    expect(canUndo(s.history)).toBe(false);
  });
});
