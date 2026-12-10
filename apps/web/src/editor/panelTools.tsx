/** Properties panel sections for the scale and align tools, and the default plan summary. */
import { OpeningKindSchema, type OpeningKind } from '@floorplan/plan-schema';
import { useState } from 'react';
import { NumberField, Panel, Row } from './fields';
import { doc, plan, scaleSpanPx, type Action, type EditorState, type Tool } from './model';
import { AutoLinkButton } from '../ha';
import { AREA_KINDS, AREA_LABEL } from './areas';
import { Choice, DeviceKindPicker } from './panelDevices';
import { fmt, KIND_LABEL } from './panelLabels';

type Dispatch = (a: Action) => void;

const PLAN_TITLE: Partial<Record<Tool, string>> = {
  wall: 'New walls',
  door: 'New doors',
  device: 'New devices',
  area: 'New open area',
};

export function ScaleSection({ state, dispatch }: { state: EditorState; dispatch: Dispatch }) {
  const d = doc(state);
  const span = scaleSpanPx(state);
  return (
    <Panel title="Set the scale">
      <ol className="pe-steps">
        <li data-done={state.scalePoints.length >= 1 || undefined}>
          Click one end of a known length
        </li>
        <li data-done={state.scalePoints.length >= 2 || undefined}>Click the other end</li>
        <li>Type the real length</li>
      </ol>
      {span !== null && (
        <ScaleForm
          key={span}
          spanPx={span}
          initialM={Number(fmt(span * d.mPerPx))}
          onApply={(lengthM) => dispatch({ type: 'applyScale', lengthM })}
        />
      )}
      <Row label="Current scale">{d.mPerPx.toPrecision(4)} m/px</Row>
      <p className="pe-hint">
        Walls you have already traced stay on the image when the scale changes.
      </p>
    </Panel>
  );
}

function ScaleForm(props: { spanPx: number; initialM: number; onApply(lengthM: number): void }) {
  const { spanPx, initialM, onApply } = props;
  const [text, setText] = useState(String(initialM));
  const value = Number(text);
  const valid = text.trim() !== '' && Number.isFinite(value) && value > 0;
  return (
    <form
      className="pe-scale-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onApply(value);
      }}
    >
      <Row label="Picked length">{fmt(spanPx, 0)} px</Row>
      <label className="pe-field">
        <span>Real length</span>
        <span className="pe-input-wrap">
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            value={text}
            autoFocus
            onFocus={(e) => e.target.select()}
            aria-invalid={!valid}
            onChange={(e) => setText(e.target.value)}
          />
          <span className="pe-unit">m</span>
        </span>
      </label>
      <button type="submit" className="pe-btn pe-btn-primary" disabled={!valid}>
        Set scale
      </button>
    </form>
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
export function PlanSection(props: {
  state: EditorState;
  dispatch: Dispatch;
  /** Entity ids linked on the other floors -> floor name. */
  linkedElsewhere: ReadonlyMap<string, string>;
}) {
  const { state, dispatch, linkedElsewhere } = props;
  const p = plan(state);
  const title = PLAN_TITLE[state.tool] ?? 'Plan';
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
      {state.tool === 'area' && (
        <>
          <Choice
            label="Area type"
            value={state.areaKind}
            options={AREA_KINDS}
            names={AREA_LABEL}
            onChange={(kind) => dispatch({ type: 'setAreaDefaults', kind })}
          />
          <p className="pe-hint">
            Click each corner, then click the first corner, press Enter or double-click. No walls
            are built. Name it and cover a porch once it is drawn.
          </p>
        </>
      )}
      {state.tool === 'device' && (
        <DeviceKindPicker
          kind={state.deviceKind}
          mount={state.deviceMount}
          variant={state.deviceVariant}
          dispatch={dispatch}
        />
      )}
      <Row label="Scale">{doc(state).mPerPx.toPrecision(4)} m/px</Row>
      <Row label="Walls">{p.walls.length}</Row>
      <Row label="Doors/windows">{p.openings.length}</Row>
      <Row label="Stairs">{p.stairs.length}</Row>
      <Row label="Rooms">{p.rooms.filter((r) => !r.openKind).length}</Row>
      <Row label="Open areas">{p.rooms.filter((r) => r.openKind).length}</Row>
      <Row label="Devices">
        {p.devices.length}
        {p.devices.length > 0 && ` (${p.devices.filter((d) => d.entityId).length} linked)`}
      </Row>
      <AutoLinkButton
        plan={p}
        linkedElsewhere={linkedElsewhere}
        onLink={(links) => dispatch({ type: 'setDeviceEntities', links })}
      />
      <details className="pe-keys">
        <summary>Shortcuts</summary>
        <ul>
          <li>
            V select, W walls, D doors, N windows, S stair, P stair outline, O open area, E devices,
            K scale, A align
          </li>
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
