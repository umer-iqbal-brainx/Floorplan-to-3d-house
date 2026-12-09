/** Pure text helpers for the AI plan reading panel (M4). */
import type { DetectionDraft, DetectionJob, PlanDoc } from '@floorplan/plan-schema';

/** True when the floor already has something a draft would replace. */
export function hasWork(plan: PlanDoc): boolean {
  return (
    plan.walls.length > 0 ||
    plan.openings.length > 0 ||
    plan.stairs.length > 0 ||
    plan.devices.length > 0
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "7 walls, 2 doors, 1 window, 2 rooms, 1 stair, 3 devices" (zero counts left out, walls always shown). */
export function draftSummary(plan: PlanDoc): string {
  const doors = plan.openings.filter((o) => o.kind !== 'window').length;
  const windows = plan.openings.length - doors;
  const parts = [count(plan.walls.length, 'wall', 'walls')];
  if (doors) parts.push(count(doors, 'door', 'doors'));
  if (windows) parts.push(count(windows, 'window', 'windows'));
  if (plan.rooms.length) parts.push(count(plan.rooms.length, 'room', 'rooms'));
  if (plan.stairs.length) parts.push(count(plan.stairs.length, 'stair', 'stairs'));
  if (plan.devices.length) parts.push(count(plan.devices.length, 'device', 'devices'));
  return parts.join(', ');
}

/** What the replace confirmation says the draft will remove. */
export function replaceWarning(plan: PlanDoc): string {
  const lost = [
    plan.walls.length && count(plan.walls.length, 'wall', 'walls'),
    plan.openings.length && count(plan.openings.length, 'door or window', 'doors and windows'),
    plan.stairs.length && count(plan.stairs.length, 'stair', 'stairs'),
    plan.devices.length && count(plan.devices.length, 'device', 'devices'),
  ].filter(Boolean);
  return (
    `This floor already has ${lost.join(', ')}. The AI draft replaces all of it ` +
    `(you can undo, or choose Discard to put it back). Load the draft?`
  );
}

export function scaleNote(d: DetectionDraft): { text: string; warn: boolean } {
  const mpp = `${d.mPerPx.toPrecision(3)} m per pixel`;
  switch (d.scaleSource) {
    case 'floor':
      return { text: `Uses this floor's scale (${mpp}).`, warn: false };
    case 'hints':
      return {
        text: `Scale read from the printed sizes (${mpp}). Check one known length with the scale tool.`,
        warn: false,
      };
    case 'default':
      return { text: 'No scale found on the plan. Set it with the scale tool.', warn: true };
  }
}

const fmt = new Intl.NumberFormat('en-US');

/** Token usage and cost of a finished read, or null when the backend did not report usage. */
export function usageSummary(job: DetectionJob): string | null {
  const calls = job.calls;
  if (calls.length === 0 || calls.some((c) => c.inputTokens === null || c.outputTokens === null)) {
    return null;
  }
  const input = calls.reduce((s, c) => s + (c.inputTokens ?? 0), 0);
  const output = calls.reduce((s, c) => s + (c.outputTokens ?? 0), 0);
  const cost = job.totalCostUsd === null ? '' : `, about USD ${job.totalCostUsd.toFixed(2)}`;
  return `${count(calls.length, 'call', 'calls')}: ${fmt.format(input)} tokens in, ${fmt.format(output)} out${cost}`;
}

export const STAGE_LABEL: Record<NonNullable<DetectionJob['stage']>, string> = {
  reading: 'Reading walls, doors and rooms',
  reviewing: 'Checking the first read against the plan',
  processing: 'Building the draft',
};

/** "0:07", "2:15". */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
