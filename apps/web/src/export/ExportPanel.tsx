import {
  type ExportStats,
  GLB_SIZE_BUDGET_BYTES,
  exportGlb,
  exportObj,
  formatBytes,
  glbStats,
} from '@floorplan/geometry';
import type { Project } from '@floorplan/plan-schema';
import { useEffect, useId, useMemo, useState } from 'react';
import { api } from '../api/client';
import { budgetTicks, fileBaseName, geometryKey, saveBlob } from './files';
import { deviceLinks } from '../ha/push';
import { downloadHaPackage } from './haPackage';
import './export.css';

/** Stats follow edits, but not on every keystroke: building the GLB costs a full house build. */
const STATS_DEBOUNCE_MS = 600;
const TICKS = budgetTicks(GLB_SIZE_BUDGET_BYTES);
const count = new Intl.NumberFormat('en-US');

type Status = { tone: 'ok' | 'error'; text: string } | null;

/**
 * Sidebar "Export" section: options, a size meter against the 5 MB target, and downloads.
 * Download GLB also stores the file as the project's latest export for the Home Assistant step.
 */
export function ExportPanel({
  project,
  flushSaves,
}: {
  project: Project;
  /** Saves pending plan edits; the Home Assistant zip is built from the saved project. */
  flushSaves(): Promise<boolean>;
}) {
  const [roof, setRoof] = useState(true);
  const [ceilings, setCeilings] = useState(true);
  const [stats, setStats] = useState<ExportStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'glb' | 'obj' | 'ha' | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const hintId = useId();
  // Autosave bumps versions on every save; only real model changes should rebuild the stats.
  const modelKey = useMemo(() => geometryKey(project), [project]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      exportGlb(JSON.parse(modelKey) as Project, { roof, ceilings }).then(
        (glb) => {
          if (cancelled) return;
          setStats(glbStats(glb));
          setStatsError(null);
        },
        (err: unknown) => {
          if (!cancelled) setStatsError((err as Error).message);
        },
      );
    }, STATS_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [modelKey, roof, ceilings]);

  const base = fileBaseName(project.name);

  const downloadGlb = async () => {
    setBusy('glb');
    setStatus(null);
    try {
      const glb = await exportGlb(project, { roof, ceilings });
      setStats(glbStats(glb));
      const blob = new Blob([glb], { type: 'model/gltf-binary' });
      saveBlob(blob, `${base}.glb`);
      try {
        await api.uploadExport(project.id, blob);
        setStatus({ tone: 'ok', text: `Downloaded ${base}.glb and saved it with the project.` });
      } catch (err) {
        setStatus({
          tone: 'error',
          text: `Downloaded ${base}.glb, but saving it with the project failed: ${(err as Error).message}`,
        });
      }
    } catch (err) {
      setStatus({ tone: 'error', text: `Export failed: ${(err as Error).message}` });
    } finally {
      setBusy(null);
    }
  };

  const downloadObj = () => {
    setBusy('obj');
    setStatus(null);
    try {
      const { obj, mtl } = exportObj(project, { roof, ceilings, mtlFileName: `${base}.mtl` });
      saveBlob(new Blob([obj], { type: 'model/obj' }), `${base}.obj`);
      saveBlob(new Blob([mtl], { type: 'model/mtl' }), `${base}.mtl`);
      setStatus({
        tone: 'ok',
        text: `Downloaded ${base}.obj and ${base}.mtl. Keep them together.`,
      });
    } catch (err) {
      setStatus({ tone: 'error', text: `Export failed: ${(err as Error).message}` });
    } finally {
      setBusy(null);
    }
  };

  const downloadHa = async () => {
    setBusy('ha');
    setStatus(null);
    try {
      const name = await downloadHaPackage(project, { flush: flushSaves });
      setStatus({
        tone: 'ok',
        text: `Downloaded ${name}. Its README.txt has the install steps. The saved export is now the Home Assistant version (no roof or ceilings).`,
      });
    } catch (err) {
      setStatus({
        tone: 'error',
        text: `Could not build the Home Assistant package: ${(err as Error).message}`,
      });
    } finally {
      setBusy(null);
    }
  };

  const devices = deviceLinks(project);
  const ratio = stats ? Math.min(1, stats.byteSize / GLB_SIZE_BUDGET_BYTES) : 0;
  const over = stats ? stats.byteSize > GLB_SIZE_BUDGET_BYTES : false;

  return (
    <section className="sidebar-section export" aria-labelledby="export-heading">
      <h2 id="export-heading">Export</h2>

      <fieldset
        className="export-options"
        aria-label="Include in the export"
        aria-describedby={hintId}
      >
        <label className="check">
          <input type="checkbox" checked={roof} onChange={(e) => setRoof(e.target.checked)} />
          Roof
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={ceilings}
            onChange={(e) => setCeilings(e.target.checked)}
          />
          Ceilings
        </label>
      </fieldset>
      <p id={hintId} className="muted export-hint">
        Leave ceilings out for Home Assistant. They hide the rooms from the card&apos;s top view.
      </p>

      <div className="export-size" data-over={over}>
        <p className="export-figure">
          <strong>{stats ? formatBytes(stats.byteSize) : '...'}</strong>
          <span className="muted"> of {formatBytes(GLB_SIZE_BUDGET_BYTES)} target</span>
        </p>
        <div
          className="export-meter"
          role="meter"
          aria-label="GLB size against the 5 MB target"
          aria-valuemin={0}
          aria-valuemax={GLB_SIZE_BUDGET_BYTES}
          aria-valuenow={stats?.byteSize ?? 0}
          aria-valuetext={stats ? `${formatBytes(stats.byteSize)}` : 'Measuring'}
        >
          <span
            className="export-meter-fill"
            style={{ width: stats ? `max(3px, ${ratio * 100}%)` : 0 }}
          />
          {TICKS.map((t) => (
            <span key={t} className="export-meter-tick" style={{ left: `${t * 100}%` }} />
          ))}
        </div>
        <p className="muted export-counts">
          {stats
            ? `${count.format(stats.triangleCount)} triangles in ${count.format(stats.meshCount)} objects`
            : 'Measuring the model'}
        </p>
      </div>

      {statsError ? (
        <p className="export-note" data-tone="error" role="status">
          Could not build the model: {statsError}
        </p>
      ) : null}
      {stats?.warnings.map((w) => (
        <p key={w} className="export-note" data-tone="warn" role="status">
          {w}
        </p>
      ))}

      <div className="export-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy !== null}
          aria-busy={busy === 'glb'}
          onClick={() => void downloadGlb()}
        >
          {busy === 'glb' ? 'Exporting...' : 'Download GLB'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy !== null}
          aria-busy={busy === 'obj'}
          onClick={downloadObj}
        >
          Download OBJ + MTL
        </button>
      </div>

      <div className="export-ha" role="group" aria-labelledby="export-ha-heading">
        <h3 id="export-ha-heading">Home Assistant</h3>
        <p className="muted export-ha-text">
          One zip with the model, the floor3d-card YAML and install steps. Roof and ceilings are
          left out so the card can see into the rooms.
        </p>
        <p className="export-ha-devices" data-empty={devices.linked === 0}>
          {devices.total === 0
            ? 'No devices yet. Place lights and door sensors with the Device tool in the editor.'
            : `${devices.linked} of ${devices.total} ${devices.total === 1 ? 'device' : 'devices'} linked to an entity`}
        </p>
        <button
          type="button"
          className="btn"
          disabled={busy !== null}
          aria-busy={busy === 'ha'}
          onClick={() => void downloadHa()}
        >
          {busy === 'ha' ? 'Building package...' : 'Download HA package'}
        </button>
      </div>
      {status ? (
        <p className="export-note" data-tone={status.tone} role="status">
          {status.text}
        </p>
      ) : null}
    </section>
  );
}
