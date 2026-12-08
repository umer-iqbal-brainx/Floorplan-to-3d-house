/**
 * A vertical splitter between two columns (WAI-ARIA window splitter pattern). Drag with a mouse,
 * pen or finger; with focus, arrows resize, Home/End go to the limits and Enter folds or
 * restores the controlled pane. Double-click resets it.
 *
 * While dragging, sizes go straight to the DOM through `onPreview` (no React render per pointer
 * move); `onCommit` runs once on release.
 */
import { type KeyboardEvent, type PointerEvent, useRef } from 'react';
import { splitterKey } from './layoutState';
import './layout.css';

export interface SplitterProps {
  /** Accessible name, e.g. "Resize the project sidebar". */
  label: string;
  /** id of the pane this splitter sizes. */
  controls: string;
  /** Arrow that makes the controlled pane larger: 'right' for a pane left of the splitter. */
  grows: 'left' | 'right';
  /** Current value for assistive tech, with its limits (pixels or percent) and spoken text. */
  value: number;
  min: number;
  max: number;
  valueText: string;
  /** The controlled pane is folded: dragging and arrows are off, Enter restores it. */
  collapsed: boolean;
  /** Pixel size of the controlled pane and its limits, read when a drag or key press starts. */
  measure(): { size: number; min: number; max: number };
  /** Arrow key step in pixels, or a function that works it out when a key is pressed. */
  step: number | (() => number);
  onPreview(px: number): void;
  onCommit(px: number): void;
  onToggle(): void;
  onReset(): void;
}

export function Splitter(props: SplitterProps) {
  const drag = useRef<{ x: number; size: number; min: number; max: number; last: number } | null>(
    null,
  );
  const frame = useRef(0);
  const sign = props.grows === 'right' ? 1 : -1;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (props.collapsed || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    const m = props.measure();
    drag.current = { x: e.clientX, ...m, last: m.size };
    document.documentElement.dataset.resizing = 'col';
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const px = Math.round(Math.min(d.max, Math.max(d.min, d.size + sign * (e.clientX - d.x))));
    if (px === d.last) return;
    d.last = px;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => props.onPreview(px));
  };

  /** Release commits the size reached; a cancelled gesture puts the pane back where it was. */
  const finish = (e: PointerEvent<HTMLDivElement>, commit: boolean) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    cancelAnimationFrame(frame.current);
    delete document.documentElement.dataset.resizing;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const px = commit ? d.last : d.size;
    // Apply the final size now: a pending preview frame was just cancelled, and React leaves the
    // DOM alone when the committed value equals the one it rendered last.
    props.onPreview(px);
    if (commit && px !== d.size) props.onCommit(px);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const k = splitterKey(e, props.grows);
    if (!k) return;
    e.preventDefault();
    // Keep these keys away from the plan editor's window shortcuts (Enter finishes a wall).
    e.stopPropagation();
    if (k.type === 'toggle') return props.onToggle();
    if (props.collapsed) return;
    const m = props.measure();
    const stepPx = () => (typeof props.step === 'function' ? props.step() : props.step);
    const px =
      k.type === 'min'
        ? m.min
        : k.type === 'max'
          ? m.max
          : Math.round(Math.min(m.max, Math.max(m.min, m.size + k.steps * stepPx())));
    if (px !== m.size) props.onCommit(px);
  };

  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label={props.label}
      aria-controls={props.controls}
      aria-valuenow={Math.round(props.value)}
      aria-valuemin={Math.round(props.min)}
      aria-valuemax={Math.round(props.max)}
      aria-valuetext={props.valueText}
      data-collapsed={props.collapsed}
      tabIndex={0}
      title={props.collapsed ? undefined : 'Drag to resize. Double-click to reset.'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e, true)}
      onPointerCancel={(e) => finish(e, false)}
      onLostPointerCapture={(e) => finish(e, false)}
      onDoubleClick={props.onReset}
      onKeyDown={onKeyDown}
    />
  );
}

type Point = 'left' | 'right' | 'up' | 'down';

function Chevron({ point }: { point: Point }) {
  const rot = { right: 0, down: 90, left: 180, up: 270 }[point];
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path
        d="M6 3.5 10.5 8 6 12.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform={`rotate(${rot} 8 8)`}
      />
    </svg>
  );
}

/** Icon-only button that folds a pane away. */
export function FoldButton(props: {
  label: string;
  /** Direction the chevron points: the way the pane moves when pressed. */
  point: Point;
  expanded: boolean;
  controls: string;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      className="fold-btn"
      aria-label={props.label}
      title={props.label}
      aria-expanded={props.expanded}
      aria-controls={props.controls}
      onClick={props.onClick}
    >
      <Chevron point={props.point} />
    </button>
  );
}

/** What a folded pane leaves behind: a narrow strip with its name. Pressing it restores the pane. */
export function Rail(props: { label: string; point: Point; controls: string; onClick(): void }) {
  return (
    <button
      type="button"
      className="rail"
      aria-expanded={false}
      aria-controls={props.controls}
      title={`Show ${props.label.charAt(0).toLowerCase()}${props.label.slice(1)}`}
      onClick={props.onClick}
    >
      <span className="rail-icon">
        <Chevron point={props.point} />
      </span>
      <span className="rail-label">
        <span className="visually-hidden">Show </span>
        {props.label}
      </span>
    </button>
  );
}
