/** Tool buttons, undo/redo/fit, and the status line under the canvas. */
import { TOOLS } from './keys';
import { canRedo, canUndo, plan, type Action, type EditorState, type Tool } from './model';

export function Toolbar(props: { state: EditorState; dispatch(a: Action): void; fit(): void }) {
  const { state, dispatch, fit } = props;
  return (
    <div className="pe-toolbar" role="toolbar" aria-label="Editor tools">
      {TOOLS.map((t) => (
        <button
          key={t.tool}
          className={state.tool === t.tool ? 'pe-active' : undefined}
          aria-pressed={state.tool === t.tool}
          title={`${t.label} (${t.key})`}
          onClick={() => dispatch({ type: 'setTool', tool: t.tool })}
        >
          {t.label}
          <kbd>{t.key}</kbd>
        </button>
      ))}
      <span className="pe-sep" />
      <button
        onClick={() => dispatch({ type: 'undo' })}
        disabled={!canUndo(state.history)}
        title="Undo (Ctrl/Cmd+Z)"
      >
        Undo
      </button>
      <button
        onClick={() => dispatch({ type: 'redo' })}
        disabled={!canRedo(state.history)}
        title="Redo (Shift+Ctrl/Cmd+Z)"
      >
        Redo
      </button>
      <button onClick={fit} title="Fit to view (0)">
        Fit
      </button>
    </div>
  );
}

export function StatusBar({ state, zoom }: { state: EditorState; zoom: number | null }) {
  const p = plan(state);
  const hint = toolHint(state.tool, state.wallAnchor !== null, state.stairPoints.length);
  return (
    <div className="pe-status" aria-live="polite">
      {state.message ? (
        <strong className="pe-message">{state.message}</strong>
      ) : (
        <span>{hint}</span>
      )}
      <span className="pe-status-right">
        {p.walls.length} walls · {p.rooms.length} rooms · {zoom ? `${Math.round(zoom)} px/m` : ''}
      </span>
    </div>
  );
}

function toolHint(tool: Tool, drawing: boolean, stairPts: number): string {
  switch (tool) {
    case 'select':
      return 'Click to select, drag junctions, doors and stairs. Drag empty space to pan, wheel to zoom.';
    case 'wall':
      return drawing
        ? 'Click to add a corner. Enter, Esc or double-click ends the chain. Alt: no snapping.'
        : 'Click to start a wall. Snaps to 15 degree steps, corners and walls.';
    case 'door':
    case 'window':
      return 'Click on a wall to place it, then drag it along the wall in Select.';
    case 'stair':
      return stairPts ? 'Click the opposite corner.' : 'Click one corner of the stair.';
    case 'stairPoly':
      return stairPts >= 3
        ? 'Click the first point or press Enter to close.'
        : 'Click the corners of the stair outline.';
    case 'scale':
      return 'Click two points with a known distance, then type it in the panel.';
    case 'align':
      return 'Drag the faded floor below into place. Arrow keys nudge.';
  }
}
