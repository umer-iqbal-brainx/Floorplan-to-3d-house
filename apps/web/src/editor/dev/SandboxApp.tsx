/** Dev-only sandbox: two floors, the sample plan image, and the last onChange validated. */
import { emptyPlanDoc, PlanDocSchema, type Floor, type PlanDoc } from '@floorplan/plan-schema';
import { useState } from 'react';
import sampleUrl from '../../../../../spikes/claude-extraction/samples/synth-a.png';
import { PlanEditor } from '../index';

const ground: Floor = {
  id: 'ground',
  index: 0,
  name: 'Ground',
  elevationM: 0,
  heightM: 2.8,
  imageKey: 'sample',
  scale: { mPerPx: 0.01 },
  offset: { x: 0, y: 0 },
  plan: emptyPlanDoc(),
};
const first: Floor = { ...ground, id: 'first', index: 1, name: 'First', elevationM: 2.8 };
const floors = [ground, first].map(({ id, name, index }) => ({ id, name, index }));

export function SandboxApp() {
  const [data, setData] = useState<Record<string, Floor>>({ ground, first });
  const [current, setCurrent] = useState<'ground' | 'first'>('ground');
  const [last, setLast] = useState<{ plan: PlanDoc; valid: string } | null>(null);
  const floor = data[current]!;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <div style={{ display: 'flex', gap: 8, padding: 8, alignItems: 'center' }}>
        <strong>Editor sandbox</strong>
        {(['ground', 'first'] as const).map((id) => (
          <button key={id} onClick={() => setCurrent(id)} disabled={id === current}>
            {data[id]!.name}
          </button>
        ))}
        <span data-testid="validity">{last ? `onChange: ${last.valid}` : 'no change yet'}</span>
      </div>
      <div style={{ flex: 1, minHeight: 0, border: '1px solid #d9e2ec' }}>
        <PlanEditor
          floor={floor}
          underlay={current === 'first' ? data.ground : undefined}
          imageUrl={current === 'ground' ? sampleUrl : undefined}
          floors={floors}
          onChange={(plan, scale, offset) => {
            const r = PlanDocSchema.safeParse(plan);
            const valid = r.success ? 'valid PlanDoc' : `INVALID: ${r.error.issues[0]?.message}`;
            setLast({ plan, valid });
            setData((d) => ({
              ...d,
              [current]: {
                ...d[current]!,
                plan,
                scale: scale ?? d[current]!.scale,
                offset: offset ?? d[current]!.offset,
              },
            }));
            (window as unknown as { __lastPlan: unknown }).__lastPlan = {
              plan,
              scale,
              offset,
              valid,
            };
          }}
        />
      </div>
    </div>
  );
}
