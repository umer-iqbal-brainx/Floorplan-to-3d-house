---
diff_hash: bbd7813f8c5cada310fa5ca28f039287f2f1bd084204c364b1451a3c26dccfe1
reviewed_at: 2026-11-27T12:39:42Z
---

## Summary

M0 app scaffold: NestJS 12 API (`apps/api`: zod-validated env config, TypeORM + Postgres with an init migration for `project` and `floor`, an S3 SDK client for MinIO, and a Terminus health check at `/api/health` covering both), React 19 + Vite web app (`apps/web`: placeholder react-konva 2D and react-three-fiber 3D views of a sample plan, plus an API health badge), Dockerfiles, nginx proxy, `infra/docker-compose.yml` (postgres, minio, minio-init, api, web), CI workflow and README.

Fresh review. The previous `brainx-review.md` belonged to commit 62c6860, which is already finalized in `.code-reviews/records/`, and the staged diff deletes it, so its findings were not carried over.

Stack: monorepo with no root marker. Per app: `apps/api` is NestJS (`@nestjs/core`), reviewed with `nestjs.md`; `apps/web` is React (`react`), reviewed with `react.md`. Both are in one repo, so the frontend/backend contract was checked directly: the web app only calls `GET /api/health` and only reads the HTTP status, which matches the Terminus controller (200 up, 503 down).

Local checks: `pnpm typecheck`, `pnpm lint` (eslint + prettier) and `pnpm test` all pass (plan-schema 25, api 9, web 1). The Dockerfile's `pnpm --filter @floorplan/api deploy --prod` step was trial-run outside Docker and succeeds, with `@floorplan/plan-schema` linked in. Docker images were not built.

No secrets beyond clearly marked local-only defaults; ports bind to 127.0.0.1; migrations instead of `synchronize`; env validation never echoes values. Findings are mostly robustness gaps in placeholder code.

`diff_hash` is the SHA-256 of `git diff --cached` excluding `.code-reviews/`. There were no unstaged changes (scope option b).

## Findings

### Critical (0)

### High (0)

### Medium (2)
- **apps/web/src/samplePlan.ts:54** — `planBounds` returns `Infinity`/`-Infinity` for a plan with no walls (`Math.min(...[])`). `PlanCanvas2D` then computes a `NaN`/negative scale and `HouseCanvas3D` sets the group position to `NaN`. An empty plan is a normal state: `PlanDocSchema` allows `walls: []` and plan-schema's own empty-plan helper (`packages/plan-schema/src/index.ts:260`) returns exactly that, so the first new or cleared plan in M1 will break both views. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Return a fallback box (for example 0..1 on both axes) or `null` when there are no walls, and guard zero-width or zero-height extents before dividing in `PlanCanvas2D`. Also, `planBounds` is plan geometry used by both canvases, so it belongs in `packages/geometry` (or a `utils/` module), not in the sample-data file. Add a test for the empty case next to the existing bounds test.

- **apps/api/src/main.ts:8** — The API sets only the global prefix `api`; URI versioning is never enabled. The health route is fine unversioned, but every feature controller added in M1 will land at `/api/<controller>` rather than the required `/api/v1/<controller>`. Fixing it now is a single line; fixing it after the web app and HA integration call the routes means changing every client path. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Call `app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' })` and mark `HealthController` with `@Controller({ path: 'health', version: VERSION_NEUTRAL })` so `/api/health` (used by the Dockerfile HEALTHCHECK, nginx and the web badge) keeps working. Mirror the same setup in `test/health.e2e.test.ts`, which re-creates the prefix by hand.

### Low (4)
- **apps/web/src/useApiHealth.ts:12** — `fetch('/api/health')` has no timeout or abort. If the API hangs, requests pile up every 10 seconds, the badge stays on its last value indefinitely, and a slow earlier response can overwrite a newer one. On unmount the `cancelled` flag stops state updates but the in-flight requests keep running. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Pass `signal: AbortSignal.timeout(5000)` (treat a timeout as `'error'`) and abort outstanding requests in the effect cleanup, or skip a tick while one is still in flight.

- **apps/api/test/health.e2e.test.ts:18** — `Object.assign(process.env, {...})` writes `DATABASE_URL`, `MINIO_*` into the shared process env and never restores it. Today vitest isolates files, but if isolation is turned off or another test in the same worker relies on a missing env var, it will silently see these values. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Use `vi.stubEnv(...)` in `beforeAll` and `vi.unstubAllEnvs()` in `afterAll`, or override the `APP_CONFIG` provider with `loadConfig({...})` like `storage.health.test.ts` does, which avoids touching `process.env` at all.

- **apps/web/vite.config.ts:4** — `API_URL` (dev proxy target) is read from the environment but is not documented in the README or any `.env.example`. Someone who moved the API off port 3000 (which the README encourages for port clashes) gets a silent proxy failure and an "API: unreachable" badge. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Add one line to the README's "Develop locally" section (next to the note about changed ports) or an `apps/web/.env.example` with `API_URL=http://localhost:3000`.

- **apps/web/src/styles.css:1** — Colors are hardcoded hex values throughout `styles.css` (for example `#d9e2ec` repeated four times, `#1f2933` also used in `PlanCanvas2D.tsx`) instead of CSS variables defined once on `:root`. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Define tokens such as `--color-border`, `--color-text`, `--color-surface` on `:root` and reference them. Canvas colors in `PlanCanvas2D`/`HouseCanvas3D` can stay as constants in a shared module since Konva and Three.js do not read CSS variables.

## Reviewed files
- .code-reviews/brainx-review.md (deleted; previous review, already finalized)
- .github/workflows/ci.yml
- README.md
- apps/api/.env.example
- apps/api/Dockerfile
- apps/api/package.json
- apps/api/src/app.module.ts
- apps/api/src/config.module.ts
- apps/api/src/config.ts
- apps/api/src/database/database.module.ts
- apps/api/src/database/entities.ts
- apps/api/src/database/migrations/1764240000000-init.ts
- apps/api/src/health/health.controller.ts
- apps/api/src/health/health.module.ts
- apps/api/src/health/storage.health.ts
- apps/api/src/main.ts
- apps/api/src/storage/storage.constants.ts
- apps/api/src/storage/storage.module.ts
- apps/api/test/config.test.ts
- apps/api/test/health.e2e.test.ts
- apps/api/test/storage.health.test.ts
- apps/api/tsconfig.build.json
- apps/api/tsconfig.json
- apps/web/Dockerfile
- apps/web/index.html
- apps/web/nginx.conf
- apps/web/package.json
- apps/web/src/App.tsx
- apps/web/src/HouseCanvas3D.tsx
- apps/web/src/PlanCanvas2D.tsx
- apps/web/src/main.tsx
- apps/web/src/samplePlan.test.ts
- apps/web/src/samplePlan.ts
- apps/web/src/styles.css
- apps/web/src/useApiHealth.ts
- apps/web/tsconfig.json
- apps/web/vite.config.ts
- infra/.env.example
- infra/docker-compose.yml
- pnpm-lock.yaml (skimmed for dependency changes only; `pnpm audit` is enforced in CI)
