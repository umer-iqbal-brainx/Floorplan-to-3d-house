import {
  HA_VAULT_HEADER,
  HA_VAULT_HEADER_VALUE,
  type DetectBody,
  type DetectionInfo,
  type DetectionJob,
} from '@floorplan/plan-schema';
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
  init: { contentType?: string; signal?: AbortSignal; headers?: Record<string, string> } = {},
): Promise<T> {
  const raw = body instanceof Blob;
  const res = await fetch(`${BASE}${path}`, {
    method,
    signal: init.signal,
    headers: {
      ...init.headers,
      ...(body === undefined
        ? {}
        : { 'Content-Type': init.contentType ?? (raw ? body.type : 'application/json') }),
    },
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
  /**
   * Home Assistant zip built from the latest export (GET /projects/:id/ha-package).
   * 404: no export yet; 409: the export no longer matches the plan.
   */
  haPackage: async (projectId: string): Promise<{ blob: Blob; fileName: string | null }> => {
    const res = await fetch(`${BASE}/projects/${projectId}/ha-package`);
    if (!res.ok) {
      const text = await res.text();
      let parsed: unknown = text;
      try {
        parsed = text ? JSON.parse(text) : undefined;
      } catch {
        // Not JSON (for example a proxy error page): keep the text.
      }
      throw new ApiError(res.status, parsed);
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '');
    return { blob: await res.blob(), fileName: name?.[1] ?? null };
  },
  /** Whether the API has a Claude backend configured (AI plan reading, M4). */
  detectionInfo: () => request<DetectionInfo>('GET', '/detection'),
  /** Starts an AI read of the floor's stored image; poll `getDetection`. */
  startDetection: (floorId: string, body: DetectBody = {}) =>
    request<DetectionJob>('POST', `/floors/${floorId}/detect`, body, { headers: APP_HEADER }),
  getDetection: (floorId: string, signal?: AbortSignal) =>
    request<DetectionJob>('GET', `/floors/${floorId}/detect`, undefined, { signal }),
  cancelDetection: (floorId: string) =>
    request<DetectionJob>('DELETE', `/floors/${floorId}/detect`, undefined, {
      headers: APP_HEADER,
    }),
};

/** Paid and secret routes only answer the app's own page (see the API's SameOriginGuard). */
const APP_HEADER = { [HA_VAULT_HEADER]: HA_VAULT_HEADER_VALUE };

export type Api = typeof api;
