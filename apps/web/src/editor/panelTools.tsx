/** Properties panel sections for the scale and align tools, and the default plan summary. */
import { OpeningKindSchema, type OpeningKind } from '@floorplan/plan-schema';
import { NumberField, Panel, Row } from './fields';
import { doc, plan, scaleSpanPx, type Action, type EditorState } from './model';
import { fmt, KIND_LABEL } from './panelLabels';

type Dispatch = (a: Action) => void;

export function ScaleSection({ state, dispatch }: { state: EditorState; dispatch: Dispatch }) {
  const d = doc(state);
  const span = scaleSpanPx(state);
  return (
    <Panel title="Scale">
      <p className="pe-hint">
        Click two points on the image whose real distance you know (a dimension line or a wall),
        then type that distance.
      </p>
      <Row label="Current">{d.mPerPx.toPrecision(4)} m/px</Row>
      {span !== null ? (
        <>
          <Row label="Picked">{fmt(span, 0)} px</Row>
          <NumberField
            key={span}
            label="Real length"
            unit="m"
            value={Number(fmt(span * d.mPerPx))}
            min={0.01}
            onCommit={(lengthM) => dispatch({ type: 'applyScale', lengthM })}
          />
          <p className="pe-hint">
            Press Enter to apply. Traced items keep their place on the image.
          </p>
        </>
      ) : (
        <p className="pe-hint">
          {state.scalePoints.length === 1 ? 'Click the second point.' : 'Click the first point.'}
        </p>
      )}
    </Panel>
  );
}

export function AlignSection(props: {
  state: EditorState;
  dispatch: Dispatch;
  hasUnderlay: boolean;
}) {
  const { state, dispatch, hasUnderlay } = props;
  const o = doc(state).offset;
  return (
    <Panel title="Floor alignment">
      <p className="pe-hint">
        {hasUnderlay
          ? 'Drag to line the faded floor below up with this floor. Arrow keys nudge by 1 cm (Shift: 10 cm).'
          : 'This is the reference floor (no floor below), so it has nothing to align to.'}
      </p>
      <NumberField
        key={`x${o.x}`}
        label="Offset X"
        unit="m"
        value={o.x}
        onCommit={(x) => dispatch({ type: 'setOffset', offset: { ...o, x } })}
      />
      <NumberField
        key={`y${o.y}`}
        label="Offset Y"
        unit="m"
        value={o.y}
        onCommit={(y) => dispatch({ type: 'setOffset', offset: { ...o, y } })}
      />
    </Panel>
  );
}

/** Nothing selected: settings of the active tool and a summary of the plan. */
export function PlanSection({ state, dispatch }: { state: EditorState; dispatch: Dispatch }) {
  const p = plan(state);
  const title = state.tool === 'wall' ? 'New walls' : state.tool === 'door' ? 'New doors' : 'Plan';
  return (
    <Panel title={title}>
      {state.tool === 'wall' && (
        <>
          <NumberField
            key={`dt${state.wallProps.thicknessM}`}
            label="Thickness"
            unit="m"
            value={state.wallProps.thicknessM}
            min={0.01}
            max={2}
            onCommit={(thicknessM) => dispatch({ type: 'setWallDefaults', props: { thicknessM } })}
          />
          <label className="pe-check">
            <input
              type="checkbox"
              checked={state.wallProps.exterior}
              onChange={(e) =>
                dispatch({ type: 'setWallDefaults', props: { exterior: e.target.checked } })
              }
            />
            Exterior wall
          </label>
          <p className="pe-hint">
            Click to start, click to add corners. Enter, Esc or double-click ends the chain. Hold
            Alt to turn snapping off.
          </p>
        </>
      )}
      {state.tool === 'door' && (
        <label className="pe-field">
          <span>Type</span>
          <select
            value={state.doorKind}
            onChange={(e) => dispatch({ type: 'setDoorKind', kind: e.target.value as OpeningKind })}
          >
            {OpeningKindSchema.options
              .filter((k) => k !== 'window')
              .map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
          </select>
        </label>
      )}
      <Row label="Scale">{doc(state).mPerPx.toPrecision(4)} m/px</Row>
      <Row label="Walls">{p.walls.length}</Row>
      <Row label="Doors/windows">{p.openings.length}</Row>
      <Row label="Stairs">{p.stairs.length}</Row>
      <Row label="Rooms">{p.rooms.length}</Row>
      <details className="pe-keys">
        <summary>Shortcuts</summary>
        <ul>
          <li>V select, W walls, D doors, N windows, S stair, P stair outline, K scale, A align</li>
          <li>Enter finish, Esc cancel, Del delete, X split wall, M merge wall</li>
          <li>H / F flip door hinge / swing</li>
          <li>Ctrl/Cmd+Z undo, Shift+Ctrl/Cmd+Z or Ctrl+Y redo</li>
          <li>Wheel zoom, drag empty space / Space+drag / right-drag pan, 0 fit</li>
          <li>Hold Alt: no snapping</li>
        </ul>
      </details>
    </Panel>
  );
}
