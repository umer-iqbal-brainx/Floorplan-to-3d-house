import type { FloorDto } from '@floorplan/plan-schema';
import { formatLevel, slabHeightPx } from './sectionLevels';

function LevelTriangle() {
  return (
    <svg width="10" height="8" viewBox="0 0 10 8" aria-hidden="true">
      <path d="M0.5 0.5h9L5 7.5z" fill="none" stroke="currentColor" />
    </svg>
  );
}

/**
 * Floor switcher drawn as a building section: one slab per floor, top floor first, each with
 * its level mark at the slab's base.
 */
export function SectionStack(props: {
  floors: FloorDto[];
  activeId: string;
  onSelect(id: string): void;
}) {
  const topFirst = [...props.floors].sort((a, b) => b.index - a.index);
  return (
    <ol className="section-stack" aria-label="Floors, top floor first">
      {topFirst.map((f) => (
        <li key={f.id}>
          <button
            type="button"
            className="slab"
            style={{ minHeight: slabHeightPx(f.heightM) }}
            aria-current={f.id === props.activeId ? 'true' : undefined}
            onClick={() => props.onSelect(f.id)}
          >
            <span className="slab-name">{f.name}</span>
            <span className="slab-height num">{f.heightM.toFixed(2)} m</span>
          </button>
          <span className="level-mark num" aria-label={`Level ${formatLevel(f.elevationM)} m`}>
            <LevelTriangle />
            {formatLevel(f.elevationM)}
          </span>
        </li>
      ))}
    </ol>
  );
}
