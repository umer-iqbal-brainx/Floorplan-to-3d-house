/**
 * 2D plan editor (M1-B). Holds the working copy and undo history of one floor and reports every
 * committed change through `onChange`. Mounted by the app shell; remount (React `key`) to reload.
 */
import type { Floor, PlanDoc, Point } from '@floorplan/plan-schema';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { PANEL, clampSize } from '../layout/layoutState';
import { useLayout } from '../layout/layoutStore';
import { FoldButton, Rail, Splitter } from '../layout/Splitter';
import { EditorCanvas } from './EditorCanvas';
import './editor.css';
import { useEditorKeys } from './keys';
import { doc, initState, reduce, type Action, type Ctx } from './model';
import { PropertiesPanel } from './PropertiesPanel';
import { StatusBar, Toolbar } from './Toolbar';
import type { FloorRef } from './stairs';
import { useImage } from './useImage';
import { fitView, type View } from './view';

export type Scale = Floor['scale'];
export type Vec2 = Point;

export interface PlanEditorProps {
  /** Floor being edited (plan in metres). */
  floor: Floor;
  /** Floor below, drawn faded for alignment. */
  underlay?: Floor;
  /** Plan image of `floor`. */
  imageUrl?: string;
  /** All floors of the project (stair targets). Falls back to `floor` and `underlay`. */
  floors?: readonly FloorRef[];
  /**
   * Entity ids linked to devices on the other floors -> floor name (left out of entity
   * suggestions, marked as linked in the entity picker).
   */
  linkedElsewhere?: ReadonlyMap<string, string>;
  /** Called after every committed edit with the full plan, current scale and offset. */
  onChange(plan: PlanDoc, scale?: Scale, offset?: Vec2): void;
  /** The editor is folded away: it stays mounted (undo history, view) but takes no shortcuts. */
  hidden?: boolean;
  /**
   * Replace the plan and scale from outside (AI draft), as one undo step. Applied once per `seq`;
   * ignored if it is for another floor.
   */
  command?: PlanCommand | null;
  /** Draw AI-detected walls in the AI colour (while an AI draft is under review). */
  highlightAi?: boolean;
}

export interface PlanCommand {
  seq: number;
  floorId: string;
  plan: PlanDoc;
  mPerPx: number;
}

/** Narrowest the drawing area gets when the properties panel widens. */
const MIN_CANVAS_PX = 160; // .pe-canvas min-width in editor.css

const NONE: ReadonlyMap<string, string> = new Map();
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().slice(0, 8)}`;

export function PlanEditor(props: PlanEditorProps) {
  return <PlanEditorInner key={props.floor.id} {...props} />;
}

function PlanEditorInner({
  floor,
  underlay,
  imageUrl,
  floors,
  linkedElsewhere = NONE,
  onChange,
  hidden = false,
  command,
  highlightAi = false,
}: PlanEditorProps) {
  const floorRefs = useMemo<readonly FloorRef[]>(() => {
    if (floors && floors.length > 0) return floors;
    const own = [{ id: floor.id, name: floor.name, index: floor.index }];
    return underlay
      ? [...own, { id: underlay.id, name: underlay.name, index: underlay.index }]
      : own;
  }, [floors, floor.id, floor.name, floor.index, underlay]);

  const ctx = useMemo<Ctx>(
    () => ({ newId, floorId: floor.id, floors: floorRefs }),
    [floor.id, floorRefs],
  );
  const ctxRef = useRef(ctx);
  useEffect(() => {
    ctxRef.current = ctx;
  }, [ctx]);

  const [state, setState] = useState(() =>
    initState({ plan: floor.plan, mPerPx: floor.scale.mPerPx, offset: floor.offset }, { newId }),
  );
  const dispatch = useCallback((a: Action) => setState((s) => reduce(s, a, ctxRef.current)), []);

  // Report committed changes (including undo/redo) to the app.
  const present = state.history.present;
  const lastSent = useRef(present);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  useEffect(() => {
    if (present === lastSent.current) return;
    lastSent.current = present;
    onChangeRef.current(present.plan, { mPerPx: present.mPerPx }, present.offset);
  }, [present]);

  // Outside replacement (AI draft): one undo step, once per command.
  const lastCommand = useRef(command?.seq);
  useEffect(() => {
    if (!command || command.seq === lastCommand.current || command.floorId !== floor.id) return;
    lastCommand.current = command.seq;
    dispatch({ type: 'loadPlan', plan: command.plan, mPerPx: command.mPerPx });
  }, [command, floor.id, dispatch]);

  // Canvas size.
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (!e) return;
      const next = {
        width: Math.floor(e.contentRect.width),
        height: Math.floor(e.contentRect.height),
      };
      // Resize the stage before the browser paints, so a dragged splitter never shows the stage
      // at its old size (Konva redraws synchronously when its size changes).
      flushSync(() =>
        setSize((s) => (s.width === next.width && s.height === next.height ? s : next)),
      );
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const img = useImage(imageUrl);
  const [view, setViewState] = useState<View | null>(null);

  const fit = useCallback(() => {
    if (size.width === 0 || size.height === 0) return;
    const d = doc(state);
    const pts = [
      ...d.plan.walls.flatMap((w) => [w.a, w.b]),
      ...d.plan.stairs.flatMap((s) => s.polygon),
    ];
    if (underlay) {
      const sx = underlay.offset.x - d.offset.x;
      const sy = underlay.offset.y - d.offset.y;
      for (const w of underlay.plan.walls) {
        pts.push({ x: w.a.x + sx, y: w.a.y + sy }, { x: w.b.x + sx, y: w.b.y + sy });
      }
    }
    if (img.image) {
      pts.push(
        { x: 0, y: 0 },
        { x: img.image.naturalWidth * d.mPerPx, y: img.image.naturalHeight * d.mPerPx },
      );
    }
    if (pts.length === 0) pts.push({ x: 0, y: 0 }, { x: 12, y: 10 });
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    setViewState(
      fitView(
        {
          minX: Math.min(...xs),
          maxX: Math.max(...xs),
          minY: Math.min(...ys),
          maxY: Math.max(...ys),
        },
        size.width,
        size.height,
      ),
    );
  }, [size.width, size.height, state, img.image, underlay]);

  // Fit once the canvas has a size and the image (if any) has settled.
  const fitted = useRef(false);
  const imageSettled = img.status !== 'loading';
  useEffect(() => {
    if (fitted.current || size.width === 0 || !imageSettled) return;
    fitted.current = true;
    fit();
  }, [fit, size.width, imageSettled]);

  // A scale change (or its undo) rescales the plan about the origin; rescale the view the same
  // way so the image and the traced items stay where they are on screen.
  const lastMPerPx = useRef(present.mPerPx);
  useEffect(() => {
    const k = present.mPerPx / lastMPerPx.current;
    lastMPerPx.current = present.mPerPx;
    if (k !== 1) setViewState((v) => (v ? { ...v, zoom: v.zoom / k } : v));
  }, [present.mPerPx]);

  const setView = useCallback(
    (update: (v: View) => View) => setViewState((v) => (v ? update(v) : v)),
    [],
  );

  const root = useRef<HTMLDivElement>(null);
  const panKey = useEditorKeys(state, dispatch, fit, root, !hidden);

  // Properties panel: width and folded state are part of the saved page layout.
  const [layout, setLayout] = useLayout();
  const bodyRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLDivElement>(null);
  const panelFolded = layout.panelCollapsed;
  const togglePanel = () => setLayout((l) => ({ ...l, panelCollapsed: !l.panelCollapsed }));
  const panelMax = () =>
    Math.max(PANEL.min, Math.min(PANEL.max, (bodyRef.current?.clientWidth ?? 0) - MIN_CANVAS_PX));

  return (
    <div className="pe-root" ref={root}>
      <Toolbar state={state} dispatch={dispatch} fit={fit} />
      <div
        className="pe-body"
        ref={bodyRef}
        style={{ '--pe-panel-w': `${layout.panel}px` } as CSSProperties}
      >
        <div className="pe-canvas" ref={box}>
          {view && size.width > 0 && (
            <EditorCanvas
              state={state}
              dispatch={dispatch}
              view={view}
              setView={setView}
              width={size.width}
              height={size.height}
              image={img.image}
              underlay={underlay}
              panKey={panKey}
              highlightAi={highlightAi}
            />
          )}
          {img.status === 'error' && (
            <div className="pe-banner">Could not load the plan image.</div>
          )}
        </div>
        <Splitter
          label="Resize the properties panel"
          controls="pe-side"
          grows="left"
          value={layout.panel}
          min={PANEL.min}
          max={PANEL.max}
          valueText={`Properties panel ${layout.panel} pixels wide`}
          collapsed={panelFolded}
          step={PANEL.step}
          measure={() => ({
            size: sideRef.current?.offsetWidth ?? layout.panel,
            min: PANEL.min,
            max: panelMax(),
          })}
          onPreview={(px) => bodyRef.current?.style.setProperty('--pe-panel-w', `${px}px`)}
          onCommit={(px) => setLayout((l) => ({ ...l, panel: clampSize(PANEL, px) }))}
          onToggle={togglePanel}
          onReset={() => setLayout((l) => ({ ...l, panel: PANEL.initial, panelCollapsed: false }))}
        />
        {panelFolded ? (
          <Rail label="Properties" point="left" controls="pe-side" onClick={togglePanel} />
        ) : null}
        <div className="pe-side" id="pe-side" ref={sideRef} hidden={panelFolded}>
          <div className="pe-side-fold">
            <FoldButton
              label="Hide the properties panel"
              point="right"
              expanded
              controls="pe-side"
              onClick={togglePanel}
            />
          </div>
          <PropertiesPanel
            state={state}
            dispatch={dispatch}
            floors={floorRefs}
            floorId={floor.id}
            hasUnderlay={!!underlay}
            linkedElsewhere={linkedElsewhere}
          />
        </div>
      </div>
      <StatusBar state={state} zoom={view?.zoom ?? null} />
    </div>
  );
}
