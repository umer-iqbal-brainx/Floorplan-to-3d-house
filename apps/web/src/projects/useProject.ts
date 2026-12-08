import type { FloorDto, PlanDoc, ProjectDto, Roof, Scale, Vec2 } from '@floorplan/plan-schema';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, api } from '../api/client';
import { type FloorPatch, FloorSaver, type SaveStatus } from '../api/floorSaver';

export interface SaveProblem {
  floorId: string;
  conflict: boolean;
  message: string;
}

/**
 * Loads one project and keeps it in sync with the API.
 *
 * Plan, scale, offset, name and height edits apply locally at once (so the 3D preview is live)
 * and autosave per floor through {@link FloorSaver}. Structural changes (add, delete, reorder)
 * flush pending saves first, then take the server's project as the new state.
 *
 * Mount one instance per project (App keys the page by project id).
 */
export function useProject(projectId: string) {
  const [project, setProject] = useState<ProjectDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveProblem, setSaveProblem] = useState<SaveProblem | null>(null);
  const [opError, setOpError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Bumped when local state is replaced from the server, so the editor remounts. */
  const [generation, setGeneration] = useState(0);

  const [saver] = useState(
    () =>
      new FloorSaver({
        save: api.updateFloor,
        onSaved: (saved, patch) => {
          setProject((p) =>
            p
              ? {
                  ...p,
                  floors: p.floors.map((f) =>
                    f.id === saved.id ? { ...f, version: saved.version } : f,
                  ),
                }
              : p,
          );
          // Heights move the floors above: take the server's derived elevations.
          if (patch.heightM !== undefined) void refreshDerived(projectId, setProject);
        },
        onError: (floorId, err) =>
          setSaveProblem({
            floorId,
            conflict: err instanceof ApiError && err.isConflict,
            message: err instanceof Error ? err.message : String(err),
          }),
      }),
  );
  const saveStatus: SaveStatus = useSyncExternalStore(saver.subscribe, saver.getStatus);

  /** Latest name, roof and version, ahead of React state (see updateProject). */
  const metaRef = useRef<{ name: string; roof: Roof; version: number } | null>(null);
  const projectQueue = useRef<Promise<void>>(Promise.resolve());

  const adopt = useCallback(
    (dto: ProjectDto) => {
      for (const f of dto.floors) saver.track(f.id, f.version);
      metaRef.current = { name: dto.name, roof: dto.roof, version: dto.version };
      setProject(dto);
    },
    [saver],
  );

  const reload = useCallback(async () => {
    try {
      const dto = await api.getProject(projectId);
      saver.reset();
      setSaveProblem(null);
      setLoadError(null);
      adopt(dto);
      setGeneration((g) => g + 1);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  }, [projectId, saver, adopt]);

  useEffect(() => {
    let current = true;
    api.getProject(projectId).then(
      (dto) => current && adopt(dto),
      (err: Error) => current && setLoadError(err.message),
    );
    return () => {
      current = false;
      // Leaving the page: send what is pending, do not drop it.
      void saver.flush();
    };
  }, [projectId, saver, adopt]);

  // Warn before closing the tab with unsaved edits.
  useEffect(() => {
    if (saveStatus === 'saved') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      void saver.flush();
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveStatus, saver]);

  const editFloor = useCallback(
    (floorId: string, patch: FloorPatch, immediate = false) => {
      setProject((p) =>
        p ? { ...p, floors: p.floors.map((f) => (f.id === floorId ? { ...f, ...patch } : f)) } : p,
      );
      saver.queue(floorId, patch, { immediate });
    },
    [saver],
  );

  const changePlan = useCallback(
    (floorId: string, plan: PlanDoc, scale?: Scale, offset?: Vec2) => {
      const patch: FloorPatch = { plan };
      if (scale) patch.scale = scale;
      if (offset) patch.offset = offset;
      editFloor(floorId, patch);
    },
    [editFloor],
  );

  /** Runs a structural change after flushing autosave. Returns the new project, or null. */
  const structural = useCallback(
    async (op: (p: ProjectDto) => Promise<ProjectDto>): Promise<ProjectDto | null> => {
      if (!project) return null;
      setBusy(true);
      setOpError(null);
      try {
        if (!(await saver.flush())) {
          setOpError('Unsaved changes could not be saved. Resolve that first.');
          return null;
        }
        const dto = await op(project);
        adopt(dto);
        return dto;
      } catch (err) {
        setOpError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [project, saver, adopt],
  );

  const addFloor = useCallback(() => structural((p) => api.addFloor(p.id)), [structural]);
  const deleteFloor = useCallback(
    (floorId: string) => structural(() => api.deleteFloor(floorId)),
    [structural],
  );
  const moveFloor = useCallback(
    (floorId: string, delta: -1 | 1) =>
      structural((p) => {
        const ids = p.floors.map((f) => f.id);
        const i = ids.indexOf(floorId);
        const j = i + delta;
        if (i < 0 || j < 0 || j >= ids.length) return Promise.resolve(p);
        [ids[i], ids[j]] = [ids[j]!, ids[i]!];
        return api.reorderFloors(p.id, ids);
      }),
    [structural],
  );

  /**
   * Project name and roof edits. Sent one at a time, each with the version the previous one
   * returned, so quick successive edits never conflict with each other.
   */
  const updateProject = useCallback(
    (patch: { name?: string; roof?: Partial<Roof> }) => {
      const meta = metaRef.current;
      if (!meta) return Promise.resolve();
      const next = { name: patch.name ?? meta.name, roof: { ...meta.roof, ...patch.roof } };
      metaRef.current = { ...meta, ...next };
      setOpError(null);
      setProject((p) => (p ? { ...p, ...next } : p));
      const send = async () => {
        const current = metaRef.current;
        if (!current) return;
        try {
          const dto = await api.updateProject(projectId, {
            version: current.version,
            name: next.name,
            roof: next.roof,
          });
          metaRef.current = { ...metaRef.current!, version: dto.version };
          setProject((p) => (p ? { ...p, version: dto.version, updatedAt: dto.updatedAt } : p));
        } catch (err) {
          if (err instanceof ApiError && err.isConflict) {
            setOpError('Project settings were changed in another tab. Reloaded the latest copy.');
            // Save pending floor edits before the reload replaces local state.
            await saver.flush();
            await reload();
          } else {
            setOpError(err instanceof Error ? err.message : String(err));
          }
        }
      };
      projectQueue.current = projectQueue.current.then(send);
      return projectQueue.current;
    },
    [projectId, saver, reload],
  );

  const uploadImage = useCallback(async (floorId: string, image: Blob) => {
    const saved = await api.uploadFloorImage(floorId, image);
    setProject((p) =>
      p
        ? {
            ...p,
            floors: p.floors.map((f) =>
              f.id === floorId ? { ...f, imageKey: saved.imageKey, imageUrl: saved.imageUrl } : f,
            ),
          }
        : p,
    );
  }, []);

  const retrySave = useCallback(async () => {
    if (!saveProblem) return;
    setSaveProblem(null);
    await saver.retry(saveProblem.floorId);
  }, [saveProblem, saver]);

  /** Saves pending plan edits now. False if a floor could not be saved. */
  const flushSaves = useCallback(() => saver.flush(), [saver]);

  return {
    project,
    flushSaves,
    loadError,
    saveStatus,
    saveProblem,
    opError,
    busy,
    generation,
    reload,
    retrySave,
    editFloor,
    changePlan,
    addFloor,
    deleteFloor,
    moveFloor,
    updateProject,
    uploadImage,
  };
}

async function refreshDerived(
  projectId: string,
  setProject: (fn: (p: ProjectDto | null) => ProjectDto | null) => void,
) {
  try {
    const dto = await api.getProject(projectId);
    const derived = new Map<string, Pick<FloorDto, 'index' | 'elevationM'>>(
      dto.floors.map((f) => [f.id, { index: f.index, elevationM: f.elevationM }]),
    );
    setProject((p) =>
      p && p.id === projectId
        ? { ...p, floors: p.floors.map((f) => ({ ...f, ...derived.get(f.id) })) }
        : p,
    );
  } catch {
    // Elevations refresh on the next load; the edit itself is saved.
  }
}
