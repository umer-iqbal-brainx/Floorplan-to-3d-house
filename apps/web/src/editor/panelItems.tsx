/** Properties panel sections for a selected wall, junction, opening, stair or room. */
import {
  OpeningKindSchema,
  type Opening,
  type OpeningKind,
  type Point,
  type Room,
  type Stair,
  type Wall,
} from '@floorplan/plan-schema';
import { AREA_KINDS, AREA_LABEL, areaKindText } from './areas';
import { DeleteButton, NumberField, Panel, Row, TextField } from './fields';
import { dist, signedArea } from './geom';
import type { Action } from './model';
import { isDoorKind, maxOpeningWidth, type OpeningPatch } from './openings';
import { Choice } from './panelDevices';
import { fmt, KIND_LABEL } from './panelLabels';
import type { FloorRef } from './stairs';

type Dispatch = (a: Action) => void;

export function WallSection({ wall: w, dispatch }: { wall: Wall; dispatch: Dispatch }) {
  const patch = (props: Partial<Pick<Wall, 'thicknessM' | 'exterior'>>) =>
    dispatch({ type: 'patchWalls', ids: [w.id], props });
  return (
    <Panel title="Wall">
      <Row label="Length">{fmt(dist(w.a, w.b))} m</Row>
      <NumberField
        key={`t${w.id}${w.thicknessM}`}
        label="Thickness"
        unit="m"
        value={w.thicknessM}
        min={0.01}
        max={2}
        onCommit={(thicknessM) => patch({ thicknessM })}
      />
      <label className="pe-check">
        <input
          type="checkbox"
          checked={w.exterior}
          onChange={(e) => patch({ exterior: e.target.checked })}
        />
        Exterior wall
      </label>
      <div className="pe-buttons">
        <button
          type="button"
          className="pe-btn"
          onClick={() => dispatch({ type: 'splitWall', id: w.id, t: 0.5 })}
          title="Split at the middle (X)"
        >
          Split in half
        </button>
        <button
          type="button"
          className="pe-btn"
          onClick={() => dispatch({ type: 'mergeWall', id: w.id })}
          title="Merge with straight neighbours (M)"
        >
          Merge
        </button>
        <DeleteButton onClick={() => dispatch({ type: 'delete' })} />
      </div>
      {w.source === 'ai' && <p className="pe-hint">Detected by AI.</p>}
    </Panel>
  );
}

export function VertexSection(props: { point: Point; wallCount: number; dispatch: Dispatch }) {
  const { point, wallCount, dispatch } = props;
  return (
    <Panel title="Junction">
      <Row label="Position">
        {fmt(point.x)}, {fmt(point.y)} m
      </Row>
      <Row label="Walls">{wallCount}</Row>
      <p className="pe-hint">Drag to move. Connected walls move with it. Alt turns snapping off.</p>
      <div className="pe-buttons">
        <DeleteButton label="Delete walls here" onClick={() => dispatch({ type: 'delete' })} />
      </div>
    </Panel>
  );
}

export function OpeningSection({
  opening: o,
  wall,
  dispatch,
}: {
  opening: Opening;
  wall: Wall;
  dispatch: Dispatch;
}) {
  const patch = (p: OpeningPatch) => dispatch({ type: 'patchOpening', id: o.id, patch: p });
  return (
    <Panel title={KIND_LABEL[o.kind]}>
      <label className="pe-field">
        <span>Type</span>
        <select value={o.kind} onChange={(e) => patch({ kind: e.target.value as OpeningKind })}>
          {OpeningKindSchema.options.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <NumberField
        key={`w${o.id}${o.widthM}`}
        label="Width"
        unit="m"
        value={o.widthM}
        min={0.1}
        max={Number(fmt(maxOpeningWidth(wall), 3))}
        onCommit={(widthM) => patch({ widthM })}
      />
      <NumberField
        key={`h${o.id}${o.heightM}`}
        label="Height"
        unit="m"
        value={o.heightM}
        min={0.1}
        max={10}
        onCommit={(heightM) => patch({ heightM })}
      />
      <NumberField
        key={`s${o.id}${o.sillM}`}
        label="Sill"
        unit="m"
        value={o.sillM}
        min={0}
        max={10}
        onCommit={(sillM) => patch({ sillM })}
      />
      {isDoorKind(o.kind) && (
        <div className="pe-buttons">
          <button
            type="button"
            className="pe-btn"
            onClick={() => dispatch({ type: 'flipHinge', id: o.id })}
            title="Flip hinge side (H)"
          >
            Flip hinge
          </button>
          <button
            type="button"
            className="pe-btn"
            onClick={() => dispatch({ type: 'flipSwing', id: o.id })}
            title="Flip swing side (F)"
          >
            Flip swing
          </button>
        </div>
      )}
      <p className="pe-hint">Drag along the wall to move. It always stays inside the wall.</p>
      <div className="pe-buttons">
        <DeleteButton onClick={() => dispatch({ type: 'delete' })} />
      </div>
    </Panel>
  );
}

export function StairSection(props: {
  stair: Stair;
  floors: readonly FloorRef[];
  floorId: string;
  dispatch: Dispatch;
}) {
  const { stair: s, floors, floorId, dispatch } = props;
  const others = floors.filter((f) => f.id !== floorId);
  return (
    <Panel title="Stair">
      <label className="pe-field">
        <span>Direction</span>
        <select
          value={s.direction}
          onChange={(e) =>
            dispatch({
              type: 'patchStair',
              id: s.id,
              patch: { direction: e.target.value as Stair['direction'] },
            })
          }
        >
          <option value="up">Up</option>
          <option value="down">Down</option>
        </select>
      </label>
      <label className="pe-field">
        <span>Connects to</span>
        <select
          value={s.toFloorId}
          onChange={(e) =>
            dispatch({ type: 'patchStair', id: s.id, patch: { toFloorId: e.target.value } })
          }
        >
          {others.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name || `Floor ${f.index}`}
            </option>
          ))}
        </select>
      </label>
      <NumberField
        key={`n${s.id}${s.treads}`}
        label="Treads"
        value={s.treads}
        step={1}
        min={1}
        max={100}
        integer
        onCommit={(treads) => dispatch({ type: 'patchStair', id: s.id, patch: { treads } })}
      />
      <p className="pe-hint">
        The arrow runs from the bottom step (this floor) to the top, along the longest side. Drag to
        move.
      </p>
      <div className="pe-buttons">
        <button
          type="button"
          className="pe-btn"
          onClick={() => dispatch({ type: 'reverseStair', id: s.id })}
        >
          Reverse run
        </button>
        <DeleteButton onClick={() => dispatch({ type: 'delete' })} />
      </div>
    </Panel>
  );
}

export function RoomSection(props: {
  room: Room;
  loose: boolean;
  hasDevices: boolean;
  dispatch: Dispatch;
}) {
  const { room: r, loose, hasDevices, dispatch } = props;
  if (r.openKind) return <AreaSection area={r} hasDevices={hasDevices} dispatch={dispatch} />;
  return (
    <Panel title="Room">
      <TextField
        key={`${r.id}${r.label}`}
        label="Name"
        value={r.label}
        onCommit={(label) => dispatch({ type: 'renameRoom', id: r.id, label })}
      />
      <Row label="Area">{fmt(Math.abs(signedArea(r.polygon)), 1)} m²</Row>
      {loose ? (
        <>
          <p className="pe-hint">
            The walls no longer enclose this room. It is kept so its name
            {hasDevices ? ' and devices are' : ' is'} not lost. Close the walls around it again, or
            keep it without walls as an open area.
          </p>
          <div className="pe-entity">
            <span className="pe-field-label">Keep it without walls as</span>
            <Choice
              label="Keep it without walls as"
              value={undefined}
              options={AREA_KINDS}
              names={AREA_LABEL}
              onChange={(kind) => dispatch({ type: 'setOpenKind', id: r.id, kind })}
            />
          </div>
          {!hasDevices && (
            <div className="pe-buttons">
              <DeleteButton onClick={() => dispatch({ type: 'delete' })} />
            </div>
          )}
        </>
      ) : (
        <p className="pe-hint">Rooms follow the walls. Close a loop of walls to make a room.</p>
      )}
    </Panel>
  );
}

function AreaSection(props: { area: Room; hasDevices: boolean; dispatch: Dispatch }) {
  const { area: r, hasDevices, dispatch } = props;
  return (
    <Panel title={areaKindText(r)}>
      <TextField
        key={`${r.id}${r.label}`}
        label="Name"
        value={r.label}
        onCommit={(label) => dispatch({ type: 'renameRoom', id: r.id, label })}
      />
      <div className="pe-entity">
        <span className="pe-field-label">Type</span>
        <Choice
          label="Area type"
          value={r.openKind}
          options={AREA_KINDS}
          names={AREA_LABEL}
          onChange={(kind) => dispatch({ type: 'setOpenKind', id: r.id, kind })}
        />
      </div>
      {r.openKind === 'porch' && (
        <label className="pe-check">
          <input
            type="checkbox"
            checked={r.covered === true}
            onChange={(e) => dispatch({ type: 'setCovered', id: r.id, covered: e.target.checked })}
          />
          Covered (roof on posts at storey height)
        </label>
      )}
      <Row label="Area">{fmt(Math.abs(signedArea(r.polygon)), 1)} m²</Row>
      <p className="pe-hint">
        An open area has no walls. Drag its square corners to reshape it; Alt turns snapping off.
        {hasDevices ? ' Deleting it moves its devices to the room around them.' : ''}
      </p>
      <div className="pe-buttons">
        <DeleteButton onClick={() => dispatch({ type: 'delete' })} />
      </div>
    </Panel>
  );
}
