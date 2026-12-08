import type { PlanDoc } from '@floorplan/plan-schema';
import { useMemo } from 'react';
import { autoLinks } from './suggest';
import { useHa } from './useHa';
import './ha.css';

/**
 * Links every unlinked device on the floor to the entity in its room that fits it best, in one
 * step. Shown only while connected and when there is at least one room-matched suggestion.
 */
export function AutoLinkButton({
  plan,
  linkedElsewhere,
  onLink,
}: {
  plan: PlanDoc;
  /** Entity ids linked on the other floors: not offered again. */
  linkedElsewhere: ReadonlySet<string>;
  onLink(links: ReadonlyMap<string, string>): void;
}) {
  const { status, entities } = useHa();
  const list = status.state === 'connected' ? entities.list : null;
  // Only devices and rooms matter: wall edits and drags do not rerun the matching.
  const { devices, rooms } = plan;
  const links = useMemo(
    () => (list ? autoLinks({ devices, rooms }, list, linkedElsewhere) : new Map<string, string>()),
    [devices, rooms, list, linkedElsewhere],
  );
  if (links.size === 0) return null;
  const n = links.size;
  return (
    <div className="ha-autolink">
      <button type="button" className="btn btn-quiet" onClick={() => onLink(links)}>
        Link {n} suggested {n === 1 ? 'entity' : 'entities'}
      </button>
      <p className="pe-hint">
        Matches unlinked devices to Home Assistant entities named for or placed in the same room.
        Check the links after; undo puts them back.
      </p>
    </div>
  );
}
