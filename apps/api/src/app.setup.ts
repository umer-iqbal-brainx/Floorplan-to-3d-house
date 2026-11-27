import { type INestApplication, VersioningType } from '@nestjs/common';

/**
 * HTTP setup shared by main.ts and the e2e tests. Feature routes are `/api/v1/...`; health is
 * version-neutral at `/api/health` (Docker healthcheck, nginx, web badge).
 * The web app reaches the API through its own /api proxy (Vite in dev, nginx in Docker), so no CORS.
 */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
}
