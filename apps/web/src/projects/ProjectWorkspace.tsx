import type { PlanDoc, Project, Roof, Scale, Vec2 } from '@floorplan/plan-schema';
import { type ChangeEvent, useCallback, useState } from 'react';
import { PlanEditor } from '../editor';
import { prepareUpload } from '../upload/prepareUpload';
import { HouseViewer } from '../viewer';
import { useProject } from './useProject';

const SAVE_LABEL = {
  saved: 'All changes saved',
  pending: 'Unsaved changes',
  saving: 'Saving...',
  error: 'Not saved',
};

const ROOF_TYPES: Roof['type'][] = ['flat', 'gable', 'hip'];

/** Commits a number field on blur or Enter, only if it parses and is in range. */
function NumberField(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit(v: number): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft);
    if (draft.trim() !== '' && Number.isFinite(v) && v >= props.min && v <= props.max) {
      if (v !== props.value) props.onCommit(v);
    }
    setDraft(null);
  };
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        type="number"
        min={props.min}
        max={props.max}
        step={props.step}
        value={draft ?? String(props.value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </label>
  );
}

function TextField(props: { label: string; value: string; onCommit(v: string): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() && draft.trim() !== props.value)
      props.onCommit(draft.trim());
    setDraft(null);
  };
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        value={draft ?? props.value}
        maxLength={200}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </label>
  );
}

/**
 * Project page: floor switcher and settings on the left, 2D editor and 3D viewer side by side.
 * The viewer follows edits live, or shows the snapshot taken by "Generate 3D" when live is off.
 */
export function ProjectWorkspace({ projectId }: { projectId: string }) {
  const p = useProject(projectId);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [snapshot, setSnapshot] = useState<Project | null>(null);
  const [viewAll, setViewAll] = useState(true);
  const [showRoof, setShowRoof] = useState(true);
  const [upload, setUpload] = useState<{ busy: boolean; message: string | null }>({
    busy: false,
    message: null,
  });

  const project = p.project;
  const floors = project?.floors ?? [];
  const active = floors.find((f) => f.id === activeId) ?? floors[0];
  const underlay = active ? floors.find((f) => f.index === active.index - 1) : undefined;
  const { changePlan } = p;
  const activeFloorId = active?.id;

  const onEditorChange = useCallback(
    (plan: PlanDoc, scale?: Scale, offset?: Vec2) => {
      if (activeFloorId) changePlan(activeFloorId, plan, scale, offset);
    },
    [activeFloorId, changePlan],
  );

  if (p.loadError && !project) {
    return (
      <div className="banner banner-error">
        Could not load the project: {p.loadError}{' '}
        <button type="button" onClick={() => void p.reload()}>
          Retry
        </button>{' '}
        <a href="#/">Back to projects</a>
      </div>
    );
  }
  if (!project || !active) return <p className="loading">Loading project...</p>;

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const floorId = active.id;
    setUpload({
      busy: true,
      message: file.name.toLowerCase().endsWith('.pdf')
        ? 'Rendering PDF page 1...'
        : 'Uploading...',
    });
    try {
      const blob = await prepareUpload(file);
      setUpload({ busy: true, message: 'Uploading...' });
      await p.uploadImage(floorId, blob);
      setUpload({ busy: false, message: null });
    } catch (err) {
      setUpload({ busy: false, message: `Upload failed: ${(err as Error).message}` });
    }
  };

  const onDelete = async () => {
    if (!window.confirm(`Delete "${active.name}" and its plan? This cannot be undone.`)) return;
    const dto = await p.deleteFloor(active.id);
    if (dto) setActiveId(dto.floors[Math.max(0, active.index - 1)]?.id ?? null);
  };

  const onAdd = async () => {
    const dto = await p.addFloor();
    if (dto) setActiveId(dto.floors.at(-1)?.id ?? null);
  };

  const viewerProject = live ? project : snapshot;
  // Top floor first, like a building section.
  const tabs = [...floors].reverse();

  return (
    <div className="workspace">
      <aside className="sidebar">
        <TextField
          label="Project"
          value={project.name}
          onCommit={(name) => void p.updateProject({ name })}
        />
        <div className="save-status" data-status={p.saveStatus} role="status">
          {SAVE_LABEL[p.saveStatus]}
        </div>

        <h2>Floors</h2>
        <ol className="floor-tabs" aria-label="Floors, top first">
          {tabs.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                className="floor-tab"
                aria-current={f.id === active.id ? 'true' : undefined}
                onClick={() => setActiveId(f.id)}
              >
                <span>{f.name}</span>
                <span className="muted">{f.elevationM.toFixed(2)} m</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="row">
          <button type="button" disabled={p.busy} onClick={() => void onAdd()}>
            Add floor
          </button>
          <button
            type="button"
            disabled={p.busy || active.index === floors.length - 1}
            onClick={() => void p.moveFloor(active.id, 1)}
            title="Move the selected floor up"
          >
            Up
          </button>
          <button
            type="button"
            disabled={p.busy || active.index === 0}
            onClick={() => void p.moveFloor(active.id, -1)}
            title="Move the selected floor down"
          >
            Down
          </button>
        </div>

        <h2>Selected floor</h2>
        <TextField
          key={`name-${active.id}`}
          label="Name"
          value={active.name}
          onCommit={(name) => p.editFloor(active.id, { name }, true)}
        />
        <NumberField
          key={`h-${active.id}`}
          label="Height (m)"
          value={active.heightM}
          min={1}
          max={20}
          step={0.1}
          onCommit={(heightM) => p.editFloor(active.id, { heightM }, true)}
        />
        <p className="muted">Elevation {active.elevationM.toFixed(2)} m (from floors below)</p>
        <label className="field">
          <span>Plan image (PNG, JPG or PDF)</span>
          <input
            type="file"
            accept="image/png,image/jpeg,application/pdf,.pdf"
            disabled={upload.busy}
            onChange={(e) => void onFile(e)}
          />
        </label>
        {upload.message ? <p className="muted">{upload.message}</p> : null}
        <button
          type="button"
          className="link-danger"
          disabled={p.busy || floors.length === 1}
          onClick={() => void onDelete()}
        >
          Delete floor
        </button>

        <h2>Roof</h2>
        <label className="field">
          <span>Type</span>
          <select
            value={project.roof.type}
            onChange={(e) =>
              void p.updateProject({
                roof: { ...project.roof, type: e.target.value as Roof['type'] },
              })
            }
          >
            {ROOF_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <NumberField
          label="Pitch (deg)"
          value={project.roof.pitchDeg}
          min={0}
          max={89}
          step={1}
          onCommit={(pitchDeg) => void p.updateProject({ roof: { pitchDeg } })}
        />
        <NumberField
          label="Overhang (m)"
          value={project.roof.overhangM}
          min={0}
          max={3}
          step={0.05}
          onCommit={(overhangM) => void p.updateProject({ roof: { overhangM } })}
        />
      </aside>

      <div className="main">
        {p.saveProblem ? (
          <div className="banner banner-error" role="alert">
            {p.saveProblem.conflict
              ? 'This floor was changed in another tab or window, so your latest edits were not saved.'
              : `Autosave failed: ${p.saveProblem.message}`}{' '}
            {p.saveProblem.conflict ? null : (
              <button type="button" onClick={() => void p.retrySave()}>
                Retry
              </button>
            )}{' '}
            <button type="button" onClick={() => void p.reload()}>
              Reload saved copy (drops unsaved edits)
            </button>
          </div>
        ) : null}
        {p.opError ? <div className="banner banner-error">{p.opError}</div> : null}

        <div className="panes">
          <section className="pane" aria-label="2D plan editor">
            <h2>2D plan: {active.name}</h2>
            <div className="pane-body">
              <PlanEditor
                key={`${active.id}-${p.generation}`}
                floor={active}
                underlay={underlay}
                imageUrl={active.imageUrl ?? undefined}
                floors={floors.map((f) => ({ id: f.id, name: f.name, index: f.index }))}
                onChange={onEditorChange}
              />
            </div>
          </section>
          <section className="pane" aria-label="3D viewer">
            <div className="pane-toolbar">
              <h2>3D</h2>
              <label>
                <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} />{' '}
                Live preview
              </label>
              {live ? null : (
                <button type="button" onClick={() => setSnapshot(structuredClone(project))}>
                  Generate 3D
                </button>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={viewAll}
                  onChange={(e) => setViewAll(e.target.checked)}
                />{' '}
                All floors
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={showRoof}
                  onChange={(e) => setShowRoof(e.target.checked)}
                />{' '}
                Roof
              </label>
            </div>
            <div className="pane-body">
              {viewerProject ? (
                <HouseViewer
                  project={viewerProject}
                  mode={viewAll ? 'all' : { floorId: active.id }}
                  showRoof={showRoof}
                />
              ) : (
                <p className="muted">Click Generate 3D to build the model.</p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
