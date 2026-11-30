/** Small form fields that commit on Enter / blur, so typing makes one undo step, not many. */
import { useState, type ReactNode } from 'react';

interface NumberFieldProps {
  label: string;
  value: number;
  step?: number;
  min?: number;
  max?: number;
  integer?: boolean;
  unit?: string;
  onCommit(value: number): void;
}

/** Remount with `key={value}` from the parent to pick up outside changes. */
export function NumberField({
  label,
  value,
  step = 0.01,
  min,
  max,
  integer,
  unit,
  onCommit,
}: NumberFieldProps) {
  const [text, setText] = useState(String(value));
  const commit = () => {
    const v = Number(text);
    const ok =
      text.trim() !== '' &&
      Number.isFinite(v) &&
      (min === undefined || v >= min) &&
      (max === undefined || v <= max) &&
      (!integer || Number.isInteger(v));
    if (ok && v !== value) onCommit(v);
    else setText(String(value));
  };
  return (
    <label className="pe-field">
      <span>{label}</span>
      <span className="pe-input-wrap">
        <input
          type="number"
          value={text}
          step={step === 1 ? 1 : 'any'}
          min={min}
          max={max}
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setText(String(value));
          }}
        />
        {unit && <span className="pe-unit">{unit}</span>}
      </span>
    </label>
  );
}

export function TextField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit(v: string): void;
}) {
  const [text, setText] = useState(value);
  const commit = () => {
    const next = text.trim();
    if (next !== value) onCommit(next);
    setText(next);
  };
  return (
    <label className="pe-field">
      <span>{label}</span>
      <input
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setText(value);
        }}
      />
    </label>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pe-field">
      <span>{label}</span>
      <span>{children}</span>
    </div>
  );
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="pe-panel">
      <h3>{title}</h3>
      {children}
    </aside>
  );
}

export function DeleteButton({ onClick, label = 'Delete' }: { onClick(): void; label?: string }) {
  return (
    <button type="button" className="pe-btn pe-btn-danger" onClick={onClick} title="Delete (Del)">
      {label}
    </button>
  );
}
