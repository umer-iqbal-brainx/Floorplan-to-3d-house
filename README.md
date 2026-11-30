# Floor Plan to 3D House POC

BrainX internal POC: turn a 2D floor plan image into a 3D house in the browser and push it to
Home Assistant (floor3d-card). See [docs/plan.md](docs/plan.md) for the plan and decisions.

Local Docker only, single user, no login.

## Layout

```
apps/web              React + Vite + TS (react-konva 2D editor, react-three-fiber 3D viewer)
apps/api              NestJS (Postgres via TypeORM, MinIO via the S3 SDK)
packages/plan-schema  Plan JSON types + zod validation (shared by web and api)
packages/geometry     Plan JSON -> Three.js scene (M1)
infra/                docker-compose.yml (postgres, minio, api, web)
```

## Run everything in Docker

Needs Docker with Compose v2. From the repo root:

```bash
docker compose -f infra/docker-compose.yml up --build
```

- Web: http://localhost:8080
- API health: http://localhost:3000/api/health
- MinIO console: http://localhost:9001 (user `floorplan`, password `change-me-local-only`)

If a host port is already in use, copy `infra/.env.example` to `infra/.env` and change the
`*_HOST_PORT` values. Home Assistant runs from `infra/docker-compose.ha.yml` (see the commented
`include:` in `infra/docker-compose.yml`).

## Develop locally

Needs Node 24 and pnpm 12 (`npm install -g pnpm@12`).

```bash
pnpm install
```

```bash
docker compose -f infra/docker-compose.yml up -d postgres minio minio-init
```

```bash
cp apps/api/.env.example apps/api/.env
```

```bash
pnpm dev
```

`pnpm dev` builds the packages, then runs them in watch mode with the API on port 3000 and Vite on
http://localhost:5173 (it proxies `/api` to the API). If you changed the Postgres or MinIO host
ports, update `apps/api/.env` to match. If the API runs on a port other than 3000, start with
`API_URL=http://localhost:<port> pnpm dev` so the Vite proxy finds it.

API routes are versioned: features live under `/api/v1/...`; only `/api/health` is unversioned.

## API (M1)

| Route                            | What it does                                                      |
| -------------------------------- | ----------------------------------------------------------------- |
| `GET/POST /projects`             | List, create (starts with one ground floor)                       |
| `GET/PATCH/DELETE /projects/:id` | Read, rename or change roof (needs `version`), delete with images |
| `POST /projects/:id/floors`      | Add a floor on top                                                |
| `PUT /projects/:id/floors/order` | Reorder: `{ floorIds }`, bottom first, every floor once           |
| `PATCH/DELETE /floors/:id`       | Edit name, height, scale, offset, plan (needs `version`); delete  |
| `PUT/GET /floors/:id/image`      | Upload raw PNG/JPEG body (max 20 MB); serve it back               |

- Request and response shapes live in `packages/plan-schema/src/api.ts`. Plans are validated with
  `PlanDocSchema` on save; stairs must join two floors of the project, one of them this floor.
- Optimistic concurrency: a PATCH whose `version` is not the server's gets 409 with the server copy
  in `current`. Floor index and elevation are derived (elevation = sum of heights below) and do
  not bump `version`.
- PDFs are rendered to PNG in the browser (pdf.js, page 1 only) before upload.
- The web app autosaves plan edits per floor, 800 ms after the last change.
- API tests start Postgres with Testcontainers, so `pnpm test` needs Docker running.

## Checks

```bash
pnpm typecheck
```

```bash
pnpm lint
```

```bash
pnpm test
```

```bash
pnpm audit --audit-level=high
```

CI (`.github/workflows/ci.yml`) runs the same four on every push to `main` and every pull request.

## Notes

- **TypeORM over Prisma:** Nest 12 is ESM-only, and TypeORM plugs into it with no code generation
  step in the Docker build. Plans are stored as JSONB typed with `@floorplan/plan-schema`.
  Migrations live in `apps/api/src/database/migrations` and run when the API starts.
- **MinIO image:** MinIO no longer publishes free images to Docker Hub or quay.io, so Compose uses
  Chainguard's source-built MinIO, pinned by digest.
- **TypeScript 6:** typescript-eslint does not support TypeScript 7 yet.
- All AI-generated code needs human review and testing before any demo deploy.
