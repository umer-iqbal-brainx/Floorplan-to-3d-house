import type {
  CreateFloorBody,
  CreateProjectBody,
  ExportInfo,
  FloorDto,
  ProjectDto,
  ProjectSummary,
  UpdateFloorBody,
  UpdateProjectBody,
} from '@floorplan/plan-schema';

const BASE = '/api/v1';

/** Non-2xx response. `body` is the parsed JSON error (409 carries `current`). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    const message =
      typeof body === 'object' && body !== null && 'message' in body
        ? String((body as { message: unknown }).message)
        : `Request failed (${status})`;
    super(message);
    this.name = 'ApiError';
  }

  get isConflict(): boolean {
    return this.status === 409;
  }
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  init: { contentType?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const raw = body instanceof Blob;
  const res = await fetch(`${BASE}${path}`, {
    method,
    signal: init.signal,
    headers:
      body === undefined
        ? undefined
        : { 'Content-Type': init.contentType ?? (raw ? body.type : 'application/json') },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = text;
  }
  if (!res.ok) throw new ApiError(res.status, parsed);
  return parsed as T;
}

export const api = {
  listProjects: () => request<ProjectSummary[]>('GET', '/projects'),
  createProject: (body: CreateProjectBody) => request<ProjectDto>('POST', '/projects', body),
  getProject: (id: string, signal?: AbortSignal) =>
    request<ProjectDto>('GET', `/projects/${id}`, undefined, { signal }),
  updateProject: (id: string, body: UpdateProjectBody) =>
    request<ProjectDto>('PATCH', `/projects/${id}`, body),
  deleteProject: (id: string) => request<void>('DELETE', `/projects/${id}`),
  addFloor: (projectId: string, body: CreateFloorBody = {}) =>
    request<ProjectDto>('POST', `/projects/${projectId}/floors`, body),
  reorderFloors: (projectId: string, floorIds: string[]) =>
    request<ProjectDto>('PUT', `/projects/${projectId}/floors/order`, { floorIds }),
  updateFloor: (floorId: string, body: UpdateFloorBody) =>
    request<FloorDto>('PATCH', `/floors/${floorId}`, body),
  deleteFloor: (floorId: string) => request<ProjectDto>('DELETE', `/floors/${floorId}`),
  /** `image` must be a PNG or JPEG blob (PDFs are rasterised first, see upload/). */
  uploadFloorImage: (floorId: string, image: Blob) =>
    request<FloorDto>('PUT', `/floors/${floorId}/image`, image),
  /** Stores `glb` as the project's latest export (MinIO `exports/<projectId>/home.glb`). */
  uploadExport: (projectId: string, glb: Blob) =>
    request<ExportInfo>('PUT', `/projects/${projectId}/export.glb`, glb, {
      contentType: 'model/gltf-binary',
    }),
};

export type Api = typeof api;
