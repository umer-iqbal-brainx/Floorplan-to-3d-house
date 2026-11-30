import type { Project } from '@floorplan/plan-schema';
import { useId } from 'react';
import type { ViewMode } from './viewMode';

interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

/** Single-choice switch drawn as joined buttons; arrow keys are not trapped (each is a button). */
function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: SegmentOption<T>[];
  value: T;
  onChange(value: T): void;
}) {
  return (
    <div className="hv-segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className="hv-segment"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Floors (all or one) and the roof switch. Shown when the parent passes change handlers. */
export function FloorControls({
  project,
  mode,
  showRoof,
  onModeChange,
  onShowRoofChange,
}: {
  project: Project;
  mode: ViewMode;
  showRoof: boolean;
  onModeChange?: (mode: ViewMode) => void;
  onShowRoofChange?: (show: boolean) => void;
}) {
  const roofId = useId();
  const floors = [...project.floors].sort((a, b) => a.index - b.index);
  const value = mode === 'all' ? 'all' : mode.floorId;
  return (
    <div className="hv-cluster">
      {onModeChange && floors.length > 1 && (
        <Segmented
          label="Floors"
          value={value}
          options={[
            { value: 'all', label: 'All floors' },
            ...floors.map((f) => ({
              value: f.id,
              label: f.name.trim() || (f.index === 0 ? 'Ground floor' : `Floor ${f.index}`),
            })),
          ]}
          onChange={(v) => onModeChange(v === 'all' ? 'all' : { floorId: v })}
        />
      )}
      {onShowRoofChange && (
        <label className="hv-switch" htmlFor={roofId}>
          <input
            id={roofId}
            type="checkbox"
            role="switch"
            checked={showRoof}
            onChange={(e) => onShowRoofChange(e.target.checked)}
          />
          <span className="hv-switch-track" aria-hidden="true" />
          Roof
        </label>
      )}
    </div>
  );
}

/** Perspective / plan camera and the reset button. */
export function CameraControls({
  topDown,
  onTopDownChange,
  onReset,
}: {
  topDown: boolean;
  onTopDownChange(topDown: boolean): void;
  onReset(): void;
}) {
  return (
    <div className="hv-cluster">
      <Segmented
        label="Camera"
        value={topDown ? 'plan' : '3d'}
        options={[
          { value: '3d', label: '3D' },
          { value: 'plan', label: 'Plan' },
        ]}
        onChange={(v) => onTopDownChange(v === 'plan')}
      />
      <button
        type="button"
        className="hv-icon-button"
        onClick={onReset}
        aria-label="Reset view"
        title="Reset view"
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </div>
  );
}

/** Roof builder fallbacks, worded for the person looking at the model. */
export function RoofNotice({ messages }: { messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <div className="hv-notice" role="status">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className="hv-notice-icon">
        <path
          d="M12 4 2.5 20h19L12 4Zm0 6v4.5m0 3v.01"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div>
        <p className="hv-notice-title">Roof shown in a simpler form</p>
        <ul>
          {messages.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
