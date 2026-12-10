import type { PlanDoc, Project, Roof, Scale, Vec2 } from '@floorplan/plan-schema';
import { type CSSProperties, type DragEvent, useCallback, useMemo, useRef, useState } from 'react';
import { AiReadPanel } from '../ai/AiReadPanel';
import { PlanEditor, type PlanCommand } from '../editor';
import { ExportPanel } from '../export/ExportPanel';
import { PushPanel } from '../ha';
import { prepareUpload } from '../upload/prepareUpload';
import {
  clampSize,
  clampSplit,
  SIDEBAR,
  SPLIT,
  splitBounds,
  toggleMain,
} from '../layout/layoutState';
import { useLayout } from '../layout/layoutStore';
import { FoldButton, Rail, Splitter } from '../layout/Splitter';
import { HouseViewer } from '../viewer';
import { SectionStack } from './SectionStack';
import { useProject } from './useProject';

const SAVE_LABEL = {
  saved: 'All changes saved',
  pending: 'Unsaved changes',
  saving: 'Saving...',
  error: 'Not saved',
};

const ROOF_LABEL: Record<Roof['type'], string> = { flat: 'Flat', gable: 'Gable', hip: 'Hip' };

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

function TextField(props: {
  label: string;
  value: string;
  className?: string;
  hideLabel?: boolean;
  onCommit(v: string): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() && draft.trim() !== props.value) {
      props.onCommit(draft.trim());
    }
    setDraft(null);
  };
  return (
    <label className={`field ${props.className ?? ''}`}>
      {props.hideLabel ? null : <span>{props.label}</span>}
      <input
        aria-label={props.hideLabel ? props.label : undefined}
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
 * Project page: section stack (floor switcher) and settings on the left, 2D editor and 3D viewer
 * side by side. The viewer follows edits live, or shows the snapshot taken by "Generate 3D".
 */
export function ProjectWorkspace({ projectId }: { projectId: string }) {
  const p = useProject(projectId);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [snapshot, setSnapshot] = useState<Project | null>(null);
  const [viewAll, setViewAll] = useState(true);
  const [showRoof, setShowRoof] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  // AI draft (M4): plan replacements handed to the editor, and whether a draft is under review.
  const [planCommand, setPlanCommand] = useState<PlanCommand | null>(null);
  const [aiReview, setAiReview] = useState(false);
  const [upload, setUpload] = useState<{ busy: boolean; message: string | null; error?: boolean }>({
    busy: false,
    message: null,
  });

  const [layout, setLayout] = useLayout();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const panesRef = useRef<HTMLDivElement>(null);
  const planRef = useRef<HTMLElement>(null);
  const modelRef = useRef<HTMLElement>(null);

  const project = p.project;
  const floors = project?.floors ?? [];
  const active = floors.find((f) => f.id === activeId) ?? floors[0];
  const underlay = active ? floors.find((f) => f.index === active.index - 1) : undefined;
  const { changePlan } = p;
  const activeFloorId = active?.id;
  // Entities linked on the other floors -> that floor's name: suggestions on this floor leave
  // them out, and the entity picker marks them as linked.
  const linkedElsewhere = useMemo(
    () =>
      new Map(
        (project?.floors ?? [])
          .filter((f) => f.id !== activeFloorId)
          .flatMap((f) =>
            f.plan.devices.flatMap((d) => (d.entityId ? [[d.entityId, f.name] as const] : [])),
          ),
      ),
    [project?.floors, activeFloorId],
  );

  const onEditorChange = useCallback(
    (plan: PlanDoc, scale?: Scale, offset?: Vec2) => {
      if (activeFloorId) changePlan(activeFloorId, plan, scale, offset);
    },
    [activeFloorId, changePlan],
  );

  const loadPlan = useCallback(
    (plan: PlanDoc, mPerPx: number) => {
      if (!activeFloorId) return;
      setPlanCommand((c) => ({ seq: (c?.seq ?? 0) + 1, floorId: activeFloorId, plan, mPerPx }));
    },
    [activeFloorId],
  );

  if (p.loadError && !project) {
    return (
      <div className="banner banner-error" role="alert">
        Could not load the project: {p.loadError}
        <button type="button" className="btn" onClick={() => void p.reload()}>
          Try again
        </button>
        <a href="#/">Back to projects</a>
      </div>
    );
  }
  if (!project || !active) return <p className="loading">Loading project...</p>;

  const uploadFile = async (file: File | undefined) => {
    if (!file || upload.busy) return;
    const floorId = active.id;
    const isPdf = file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
    setUpload({ busy: true, message: isPdf ? 'Rendering page 1 of the PDF...' : 'Uploading...' });
    try {
      const blob = await prepareUpload(file);
      setUpload({ busy: true, message: 'Uploading...' });
      await p.uploadImage(floorId, blob);
      setUpload({ busy: false, message: null });
    } catch (err) {
      setUpload({ busy: false, message: `Upload failed: ${(err as Error).message}`, error: true });
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    void uploadFile(e.dataTransfer.files[0]);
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

  const sidebarFolded = layout.sidebarCollapsed;
  const toggleSidebar = () => setLayout((l) => ({ ...l, sidebarCollapsed: !l.sidebarCollapsed }));
  const folded = layout.mainCollapsed;
  const togglePlan = () => setLayout((l) => toggleMain(l, 'plan'));
  const toggleModel = () => setLayout((l) => toggleMain(l, 'model'));
  // Width the plan and 3D panes share (both panes, splitter excluded).
  const mainWidth = () =>
    (planRef.current?.offsetWidth ?? 0) + (modelRef.current?.offsetWidth ?? 0);
  const planShare = Math.round(layout.split * 100);

  return (
    <div
      className="workspace"
      ref={workspaceRef}
      style={{ '--ws-sidebar': `${layout.sidebar}px` } as CSSProperties}
    >
      {sidebarFolded ? (
        <Rail
          label="Project settings"
          point="right"
          controls="project-sidebar"
          onClick={toggleSidebar}
        />
      ) : null}
      <aside
        className="sidebar"
        id="project-sidebar"
        ref={sidebarRef}
        aria-label="Project settings"
        hidden={sidebarFolded}
      >
        <div className="sidebar-section sidebar-head">
          <FoldButton
            label="Hide project settings"
            point="left"
            expanded
            controls="project-sidebar"
            onClick={toggleSidebar}
          />
          <TextField
            className="project-title"
            label="Project name"
            hideLabel
            value={project.name}
            onCommit={(name) => void p.updateProject({ name })}
          />
          <span className="save-status" data-status={p.saveStatus} role="status">
            {SAVE_LABEL[p.saveStatus]}
          </span>
        </div>

        <section className="sidebar-section" aria-labelledby="floors-heading">
          <div className="section-head">
            <h2 id="floors-heading">Floors</h2>
            <button
              type="button"
              className="btn btn-quiet"
              disabled={p.busy}
              onClick={() => void onAdd()}
            >
              Add floor
            </button>
          </div>
          <SectionStack floors={floors} activeId={active.id} onSelect={setActiveId} />
          <div className="floor-actions">
            <button
              type="button"
              className="btn"
              disabled={p.busy || active.index === floors.length - 1}
              onClick={() => void p.moveFloor(active.id, 1)}
            >
              Move up
            </button>
            <button
              type="button"
              className="btn"
              disabled={p.busy || active.index === 0}
              onClick={() => void p.moveFloor(active.id, -1)}
            >
              Move down
            </button>
          </div>
        </section>

        <section className="sidebar-section" aria-labelledby="floor-heading">
          <h2 id="floor-heading">{active.name}</h2>
          <TextField
            key={`name-${active.id}`}
            label="Name"
            value={active.name}
            onCommit={(name) => p.editFloor(active.id, { name }, true)}
          />
          <div className="field-row">
            <NumberField
              key={`h-${active.id}`}
              label="Storey height (m)"
              value={active.heightM}
              min={1}
              max={20}
              step={0.1}
              onCommit={(heightM) => p.editFloor(active.id, { heightM }, true)}
            />
            <label className="field">
              <span>Floor level (m)</span>
              <input value={active.elevationM.toFixed(2)} readOnly aria-readonly="true" />
            </label>
          </div>
          <label
            className="dropzone"
            data-over={dragOver}
            aria-disabled={upload.busy}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={(e) => {
              // Moving onto the thumbnail or text inside the zone is not leaving it.
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
            }}
            onDrop={onDrop}
          >
            <input
              type="file"
              accept="image/png,image/jpeg,application/pdf,.pdf"
              disabled={upload.busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void uploadFile(file);
              }}
            />
            {active.imageUrl ? (
              <img className="thumb" src={active.imageUrl} alt={`Plan of ${active.name}`} />
            ) : null}
            <span>
              <strong>{active.imageUrl ? 'Replace the plan' : 'Choose a plan'}</strong> or drop it
              here
            </span>
            <span className="muted">PNG, JPG or PDF (first page), up to 20 MB</span>
          </label>
          {upload.message ? (
            <p className="upload-message" data-error={upload.error === true} role="status">
              {upload.message}
            </p>
          ) : null}
          <AiReadPanel
            key={active.id}
            floor={active}
            onLoadPlan={loadPlan}
            onReviewChange={setAiReview}
          />
          <button
            type="button"
            className="btn btn-danger"
            disabled={p.busy || floors.length === 1}
            title={floors.length === 1 ? 'A project needs at least one floor' : undefined}
            onClick={() => void onDelete()}
          >
            Delete this floor
          </button>
        </section>

        <section className="sidebar-section" aria-labelledby="roof-heading">
          <h2 id="roof-heading">Roof</h2>
          <label className="field">
            <span>Shape</span>
            <select
              value={project.roof.type}
              onChange={(e) =>
                void p.updateProject({ roof: { type: e.target.value as Roof['type'] } })
              }
            >
              {(Object.keys(ROOF_LABEL) as Roof['type'][]).map((t) => (
                <option key={t} value={t}>
                  {ROOF_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          <div className="field-row">
            <NumberField
              label="Pitch (degrees)"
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
          </div>
        </section>

        <ExportPanel project={project} flushSaves={p.flushSaves} />
        <PushPanel project={project} />
      </aside>
      <Splitter
        label="Resize project settings"
        controls="project-sidebar"
        grows="right"
        value={layout.sidebar}
        min={SIDEBAR.min}
        max={SIDEBAR.max}
        valueText={`Project settings ${layout.sidebar} pixels wide`}
        collapsed={sidebarFolded}
        step={SIDEBAR.step}
        measure={() => ({
          size: sidebarRef.current?.offsetWidth ?? layout.sidebar,
          min: SIDEBAR.min,
          max: SIDEBAR.max,
        })}
        onPreview={(px) => workspaceRef.current?.style.setProperty('--ws-sidebar', `${px}px`)}
        onCommit={(px) => setLayout((l) => ({ ...l, sidebar: clampSize(SIDEBAR, px) }))}
        onToggle={toggleSidebar}
        onReset={() =>
          setLayout((l) => ({ ...l, sidebar: SIDEBAR.initial, sidebarCollapsed: false }))
        }
      />

      <div className="main">
        {p.saveProblem ? (
          <div className="banner banner-error" role="alert">
            {p.saveProblem.conflict
              ? 'This floor was changed in another tab or window, so your latest edits were not saved.'
              : `Autosave failed: ${p.saveProblem.message}`}
            {p.saveProblem.conflict ? null : (
              <button type="button" className="btn" onClick={() => void p.retrySave()}>
                Try again
              </button>
            )}
            <button type="button" className="btn" onClick={() => void p.reload()}>
              Load the saved copy (drops unsaved edits)
            </button>
          </div>
        ) : null}
        {p.opError ? (
          <div className="banner banner-error" role="alert">
            {p.opError}
          </div>
        ) : null}

        <div
          className="panes"
          ref={panesRef}
          data-folded={folded}
          style={{ '--plan-share': layout.split } as CSSProperties}
        >
          {folded === 'plan' ? (
            <Rail
              label={`Plan: ${active.name}`}
              point="right"
              controls="plan-pane"
              onClick={togglePlan}
            />
          ) : null}
          <section
            className="pane pane-plan"
            id="plan-pane"
            ref={planRef}
            aria-labelledby="plan-heading"
            hidden={folded === 'plan'}
          >
            <div className="pane-toolbar">
              <FoldButton
                label="Hide the plan"
                point="left"
                expanded
                controls="plan-pane"
                onClick={togglePlan}
              />
              <h2 id="plan-heading">Plan: {active.name}</h2>
              {underlay ? <span className="muted">{underlay.name} shown faded below</span> : null}
            </div>
            <div className="pane-body">
              <PlanEditor
                key={`${active.id}-${p.generation}`}
                floor={active}
                underlay={underlay}
                imageUrl={active.imageUrl ?? undefined}
                floors={floors.map((f) => ({ id: f.id, name: f.name, index: f.index }))}
                linkedElsewhere={linkedElsewhere}
                onChange={onEditorChange}
                hidden={folded === 'plan'}
                command={planCommand}
                highlightAi={aiReview}
              />
            </div>
          </section>
          <Splitter
            label="Resize the plan and the 3D model"
            controls="plan-pane"
            grows="right"
            value={folded === 'plan' ? 0 : folded === 'model' ? 100 : planShare}
            min={0}
            max={100}
            valueText={
              folded === 'none'
                ? `Plan ${planShare} percent, 3D model ${100 - planShare} percent`
                : folded === 'plan'
                  ? 'Plan hidden'
                  : '3D model hidden'
            }
            collapsed={folded !== 'none'}
            step={() => SPLIT.step * mainWidth()}
            measure={() => {
              const w = mainWidth();
              const b = splitBounds(w);
              return { size: planRef.current?.offsetWidth ?? 0, min: b.min * w, max: b.max * w };
            }}
            onPreview={(px) => {
              const w = mainWidth();
              if (w > 0) panesRef.current?.style.setProperty('--plan-share', String(px / w));
            }}
            onCommit={(px) => {
              const w = mainWidth();
              if (w > 0) setLayout((l) => ({ ...l, split: clampSplit(px / w, w) }));
            }}
            onToggle={() =>
              setLayout((l) =>
                l.mainCollapsed === 'none'
                  ? toggleMain(l, 'plan')
                  : { ...l, mainCollapsed: 'none' },
              )
            }
            onReset={() =>
              setLayout((l) => ({ ...l, split: SPLIT.initial, mainCollapsed: 'none' }))
            }
          />
          {folded === 'model' ? (
            <Rail label="3D model" point="left" controls="model-pane" onClick={toggleModel} />
          ) : null}
          <section
            className="pane pane-model"
            id="model-pane"
            ref={modelRef}
            aria-labelledby="model-heading"
            hidden={folded === 'model'}
          >
            <div className="pane-toolbar">
              <h2 id="model-heading">3D model</h2>
              <div className="segmented" role="group" aria-label="Floors shown">
                <button type="button" aria-pressed={!viewAll} onClick={() => setViewAll(false)}>
                  This floor
                </button>
                <button type="button" aria-pressed={viewAll} onClick={() => setViewAll(true)}>
                  All floors
                </button>
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={showRoof}
                  onChange={(e) => setShowRoof(e.target.checked)}
                />
                Roof
              </label>
              <label className="check">
                <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} />
                Live preview
              </label>
              {live ? null : (
                <button
                  type="button"
                  className="btn btn-accent"
                  onClick={() => setSnapshot(structuredClone(project))}
                >
                  Generate 3D
                </button>
              )}
              <FoldButton
                label="Hide the 3D model"
                point="right"
                expanded
                controls="model-pane"
                onClick={toggleModel}
              />
            </div>
            <div className="pane-body">
              {folded === 'model' ? null : viewerProject ? (
                <HouseViewer
                  project={viewerProject}
                  mode={viewAll ? 'all' : { floorId: active.id }}
                  showRoof={showRoof}
                />
              ) : (
                <p className="pane-empty">
                  Live preview is off. Select Generate 3D to build the model from the current plan.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
