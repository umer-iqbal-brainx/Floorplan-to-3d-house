// STUB from m1-app so App.tsx can mount the editor before m1-editor's real one is merged.
import type { Floor, PlanDoc, Scale, Vec2 } from '@floorplan/plan-schema';

export interface PlanEditorProps {
  floor: Floor;
  underlay?: Floor;
  imageUrl?: string;
  floors?: { id: string; name: string; index: number }[];
  onChange(plan: PlanDoc, scale?: Scale, offset?: Vec2): void;
}

/** Placeholder: shows the image and lets you add a test wall (exercises autosave). */
export function PlanEditor({ floor, imageUrl, onChange }: PlanEditorProps) {
  const addWall = () => {
    const n = floor.plan.walls.length;
    const y = n * 0.5;
    onChange(
      {
        ...floor.plan,
        walls: [
          ...floor.plan.walls,
          {
            id: `stub-${crypto.randomUUID()}`,
            a: { x: 0, y },
            b: { x: 4, y },
            thicknessM: 0.2,
            exterior: false,
            source: 'user',
          },
        ],
      },
      floor.scale,
      floor.offset,
    );
  };
  return (
    <div className="stub" data-testid="plan-editor-stub">
      <p>
        2D editor stub. {floor.name}: {floor.plan.walls.length} walls.{' '}
        <button type="button" onClick={addWall}>
          Add test wall
        </button>
      </p>
      {imageUrl ? <img className="stub-image" src={imageUrl} alt={`${floor.name} plan`} /> : null}
    </div>
  );
}
