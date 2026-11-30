import { IMAGE_CONTENT_TYPES, MAX_IMAGE_BYTES } from '@floorplan/plan-schema';
import { VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { GLB_CONTENT_TYPE, MAX_EXPORT_BYTES } from './exports/glb.js';

/** Create the app with `{ bodyParser: false }`; configureApp registers the parsers it needs. */
export const APP_OPTIONS = { bodyParser: false } as const;

/** Plan JSON can be large (hundreds of walls); the Nest default is 100 kB. */
const JSON_LIMIT = '5mb';

/**
 * HTTP setup shared by main.ts and the e2e tests. Feature routes are `/api/v1/...`; health is
 * version-neutral at `/api/health` (Docker healthcheck, nginx, web badge).
 * The web app reaches the API through its own /api proxy (Vite in dev, nginx in Docker), so no CORS.
 */
export function configureApp(app: NestExpressApplication): void {
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useBodyParser('json', { limit: JSON_LIMIT });
  // Image uploads arrive as the raw request body (PUT /api/v1/floors/:id/image).
  app.useBodyParser('raw', { type: [...IMAGE_CONTENT_TYPES], limit: MAX_IMAGE_BYTES });
  // GLB exports likewise (PUT /api/v1/projects/:id/export.glb).
  app.useBodyParser('raw', { type: GLB_CONTENT_TYPE, limit: MAX_EXPORT_BYTES });
}
