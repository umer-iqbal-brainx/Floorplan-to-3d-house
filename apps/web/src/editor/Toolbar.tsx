import type React from 'react';
/** Tool buttons, undo/redo/fit, and the status line under the canvas. */
import { FitIcon, RedoIcon, ToolIcon, UndoIcon } from './icons';
import { TOOLS } from './keys';
import { canRedo, canUndo, doc, plan, type Action, type EditorState, type Tool } from './model';

/** Mouse clicks do not move focus to toolbar buttons (keyboard focus via Tab still does), so
 * Enter / Space keep working as editor shortcuts after picking a tool with the mouse. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

/** Tools grouped by what they are for; the groups are separated, not labelled. */
const GROUPS: Tool[][] = [
  ['select'],
  ['wall', 'door', 'window', 'stair', 'stairPoly', 'area'],
  ['device'],
  ['scale', 'align'],
];

export function Toolbar(props: { state: EditorState; dispatch(a: Action): void; fit(): void }) {
  const { state, dispatch, fit } = props;
  return (
    <div className="pe-toolbar" role="toolbar" aria-label="Plan editor tools">
      {GROUPS.map((group, gi) => (
        <div className="pe-group" key={gi}>
          {group.map((tool) => {
            const t = TOOLS.find((x) => x.tool === tool)!;
            const active = state.tool === tool;
            return (
              <button
                key={tool}
                type="button"
                onMouseDown={keepFocus}
                className="pe-tool"
                aria-pressed={active}
                title={`${t.label} (${t.key})`}
                onClick={() => dispatch({ type: 'setTool', tool })}
              >
                <ToolIcon tool={tool} />
                <span>{t.label}</span>
                <kbd aria-hidden="true">{t.key}</kbd>
              </button>
            );
          })}
        </div>
      ))}
      <div className="pe-group pe-group-end">
        <button
          type="button"
          className="pe-tool pe-icon-only"
          onMouseDown={keepFocus}
          onClick={() => dispatch({ type: 'undo' })}
          disabled={!canUndo(state.history)}
          title="Undo (Ctrl/Cmd+Z)"
          aria-label="Undo"
        >
          <UndoIcon />
        </button>
        <button
          type="button"
          className="pe-tool pe-icon-only"
          onMouseDown={keepFocus}
          onClick={() => dispatch({ type: 'redo' })}
          disabled={!canRedo(state.history)}
          title="Redo (Shift+Ctrl/Cmd+Z)"
          aria-label="Redo"
        >
          <RedoIcon />
        </button>
        <button
          type="button"
          className="pe-tool pe-icon-only"
          onMouseDown={keepFocus}
          onClick={fit}
          title="Fit plan to view (0)"
          aria-label="Fit plan to view"
        >
          <FitIcon />
        </button>
      </div>
    </div>
  );
}

export function StatusBar({ state, zoom }: { state: EditorState; zoom: number | null }) {
  const p = plan(state);
  const hint = toolHint(
    state.tool,
    state.wallAnchor !== null,
    state.tool === 'area' ? state.areaPoints.length : state.stairPoints.length,
  );
  return (
    <div className="pe-status" aria-live="polite">
      {state.message ? (
        <span className="pe-message">{state.message}</span>
      ) : (
        <span className="pe-hint-line">{hint}</span>
      )}
      <span className="pe-status-meta">
        <span>{p.walls.length} walls</span>
        <span>{p.rooms.filter((r) => !r.openKind).length} rooms</span>
        {p.rooms.some((r) => r.openKind) && (
          <span>{p.rooms.filter((r) => r.openKind).length} open areas</span>
        )}
        <span>{doc(state).mPerPx.toPrecision(3)} m/px</span>
        {zoom ? <span>{Math.round(zoom)} px/m</span> : null}
      </span>
    </div>
  );
}

function toolHint(tool: Tool, drawing: boolean, stairPts: number): string {
  switch (tool) {
    case 'select':
      return 'Click to select. Drag corners, doors and stairs. Drag empty space to pan, scroll to zoom.';
    case 'wall':
      return drawing
        ? 'Click to add a corner. Enter, Esc or double-click ends the wall. Hold Alt to place freely.'
        : 'Click to start a wall. It snaps to corners, walls and 15° steps.';
    case 'door':
    case 'window':
      return 'Click on a wall to place it. Drag it along the wall with Select.';
    case 'stair':
      return stairPts ? 'Click the opposite corner.' : 'Click one corner of the stair.';
    case 'stairPoly':
      return stairPts >= 3
        ? 'Click the first point or press Enter to close the outline.'
        : 'Click each corner of the stair outline.';
    case 'area':
      return stairPts >= 3
        ? 'Click the first corner, press Enter or double-click to finish the area.'
        : 'Click each corner of the garden, open space or porch. No walls are built.';
    case 'device':
      return 'Click inside a room, or on a wall for wall-mounted devices. Door sensors go on a door.';
    case 'scale':
      return 'Click both ends of a length you know, such as a dimension line.';
    case 'align':
      return 'Drag the floor below into place. Arrow keys nudge it.';
  }
}
