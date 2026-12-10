/** Right-hand panel: properties of the selection, or of the active tool. */
import { useMemo } from 'react';
import { plan, type Action, type EditorState } from './model';
import {
  OpeningSection,
  RoomSection,
  StairSection,
  VertexSection,
  WallSection,
} from './panelItems';
import { DeviceSection } from './panelDevices';
import { AlignSection, PlanSection, ScaleSection } from './panelTools';
import { looseRoomIds } from './roomLabels';
import type { FloorRef } from './stairs';
import { wallsAt } from './walls';

interface Props {
  state: EditorState;
  dispatch(a: Action): void;
  floors: readonly FloorRef[];
  floorId: string;
  hasUnderlay: boolean;
  /** Entity ids linked on the other floors. */
  linkedElsewhere: ReadonlyMap<string, string>;
}

export function PropertiesPanel(props: Props) {
  const { state, dispatch, floors, floorId, hasUnderlay, linkedElsewhere } = props;
  const p = plan(state);
  const sel = state.selection;
  const loose = useMemo(() => looseRoomIds(p), [p]);

  if (state.tool === 'scale') return <ScaleSection state={state} dispatch={dispatch} />;
  if (state.tool === 'align')
    return <AlignSection state={state} dispatch={dispatch} hasUnderlay={hasUnderlay} />;

  switch (sel?.kind) {
    case 'wall': {
      const wall = p.walls.find((w) => w.id === sel.id);
      if (wall) return <WallSection wall={wall} dispatch={dispatch} />;
      break;
    }
    case 'vertex':
      return (
        <VertexSection
          point={sel.point}
          wallCount={wallsAt(p, sel.point).length}
          dispatch={dispatch}
        />
      );
    case 'opening': {
      const opening = p.openings.find((o) => o.id === sel.id);
      const wall = opening && p.walls.find((w) => w.id === opening.wallId);
      if (opening && wall)
        return <OpeningSection opening={opening} wall={wall} dispatch={dispatch} />;
      break;
    }
    case 'stair': {
      const stair = p.stairs.find((s) => s.id === sel.id);
      if (stair)
        return <StairSection stair={stair} floors={floors} floorId={floorId} dispatch={dispatch} />;
      break;
    }
    case 'device': {
      const device = p.devices.find((d) => d.id === sel.id);
      if (device)
        return (
          <DeviceSection
            device={device}
            plan={p}
            linkedElsewhere={linkedElsewhere}
            dispatch={dispatch}
          />
        );
      break;
    }
    case 'room': {
      const room = p.rooms.find((r) => r.id === sel.id);
      if (room) {
        return (
          <RoomSection
            room={room}
            loose={loose.has(room.id)}
            hasDevices={p.devices.some((d) => d.roomId === room.id)}
            dispatch={dispatch}
          />
        );
      }
      break;
    }
  }
  return <PlanSection state={state} dispatch={dispatch} linkedElsewhere={linkedElsewhere} />;
}
