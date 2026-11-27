---
diff_hash: f72af0a067f97c0cee372ba56ae25855e8478ad0f030301f4190c381ec11a64d
reviewed_at: 2026-11-27T14:50:25Z
---

## Summary

M1 app slice. API (NestJS): a `projects` module with project CRUD, add/delete/reorder floors, floor PATCH with optimistic `version` (409 returns the server copy in `current`), and raw-body PNG/JPEG upload to MinIO via a new `ImageStore` (type checked by magic bytes, new key per upload, old object deleted after commit). Writes that touch several floors lock the project row first; `index`/`elevationM` are derived and renumbered, helped by a new migration that adds `version` columns, makes `image_key` nullable and makes the `(project_id, index)` unique constraint `DEFERRABLE INITIALLY DEFERRED`. Bodies are validated with zod through a new `ZodPipe`, using schemas in `packages/plan-schema/src/api.ts` (the old `index.ts` moved to `model.ts` unchanged apart from `ScaleSchema`, nullable `imageKey` and two optional roof fields). Web (React): hash routing, project list, project workspace, a debounced per-floor `FloorSaver`, PDF page 1 to PNG in the browser via pdf.js, and stub editor/viewer components. nginx gets a 21 MB body limit and an `.mjs` MIME type. E2E tests use Testcontainers Postgres.

Stack: monorepo with no root marker, so both `nestjs.md` (apps/api) and `react.md` (apps/web) were applied. The previous `brainx-review.md` belonged to the already committed spike change (`preview3d.ts`), so this was handled as a fresh review and that file was replaced. Not raised on purpose: no auth or ownership checks (docs/plan.md: single user, no login, local Docker only); zod instead of class-validator (consistent project choice); hash routing instead of React Router. Cross-app contract checked: the web client and API share types from `plan-schema`, and route paths, 409 body and 204 on project delete match.

## Findings

### Critical (0)

### High (1)
- **apps/web/src/projects/useProject.ts:171** — `updateProject` sends `project.version` from the last render, and that version is only updated when the response arrives. A second project edit sent before the first one returns (for example, changing roof type with the arrow keys, or committing pitch and overhang quickly) uses the old version, gets a 409 from its own earlier write, and the handler then calls `reload()`, which runs `saver.reset()` and silently throws away any pending floor autosave edits. The user also sees "changed in another tab" when no other tab exists. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Serialise project PATCHes (queue them or keep the latest version in a ref that is updated as soon as a response arrives, and send the next patch only after the previous one returns), or merge patches the way `FloorSaver` does. At minimum, `flush()` the floor saver before the automatic `reload()` on a project 409 so floor edits are not lost.

### Medium (1)
- **apps/web/src/api/client.ts:45** — Uploads send `Content-Type: <Blob.type>`. `uploadKind` (prepareUpload.ts:9) accepts a PNG/JPEG by extension alone when the browser reports an empty `file.type` (covered by the `a.JPEG` / `type: ''` test case). That file is sent with an empty Content-Type, the API's raw parser only handles `image/png` and `image/jpeg`, so the body is never parsed and the API returns 400 "Send the image as the raw body". The client accepts the file and the server then rejects it. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: In `prepareUpload`, re-wrap images with an explicit type derived from the extension (`new Blob([file], { type: 'image/jpeg' })`), or have the API also parse `application/octet-stream` and rely on `sniffImageType`, which already decides the real type.

### Low (4)
- **packages/plan-schema/src/api.ts:66** — The `FloorDto.version` comment says it is bumped on image changes, but `ProjectsService.setImage` deliberately does not bump it ("no version bump"). *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Drop "image" from the comment so the shared contract matches the server.
- **apps/api/src/database/entities.ts:43** — The entity declares `@Unique('floor_project_index_uq', ...)` without `deferrable`, while the migration makes the constraint `DEFERRABLE INITIALLY DEFERRED`, and `renumber()` depends on that. A future `typeorm migration:generate` would see a difference and could emit a migration that recreates the constraint as non-deferrable, which breaks floor reorders. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Add `{ deferrable: 'INITIALLY DEFERRED' }` to the `@Unique` options so the entity metadata matches the schema.
- **apps/api/src/projects/floors.controller.ts:58** — If the row has an `imageKey` but the object is missing in MinIO (for example, a manual bucket cleanup or a failed put racing a delete), `GetObjectCommand` throws `NoSuchKey`, which surfaces as a 500 instead of a 404. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: In `ImageStore.get`, catch `NoSuchKey` and throw `NotFoundException('Image not found')`.
- **apps/api/src/projects/projects.service.ts:73** — `GET /projects` returns every project with no limit. The stack criteria rate unbounded list endpoints High, but this is a single-user local app where the project count stays small, so the real risk is low. *(performance)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Add a `LIMIT` (or simple paging) when the app is opened to more than one user; acceptable for M1 if consciously deferred.

## Reviewed files
- README.md
- apps/api/package.json
- apps/api/src/app.module.ts
- apps/api/src/app.setup.ts
- apps/api/src/common/zod.pipe.ts
- apps/api/src/database/database.module.ts
- apps/api/src/database/entities.ts
- apps/api/src/database/migrations/1764300000000-versions.ts
- apps/api/src/main.ts
- apps/api/src/projects/floors.controller.ts
- apps/api/src/projects/images.ts
- apps/api/src/projects/projects.controller.ts
- apps/api/src/projects/projects.module.ts
- apps/api/src/projects/projects.service.ts
- apps/api/src/storage/image-store.ts
- apps/api/src/storage/storage.module.ts
- apps/api/test/health.e2e.test.ts (skimmed)
- apps/api/test/projects.e2e.test.ts (skimmed)
- apps/web/nginx.conf
- apps/web/package.json
- apps/web/src/App.tsx
- apps/web/src/api/client.ts
- apps/web/src/api/floorSaver.test.ts
- apps/web/src/api/floorSaver.ts
- apps/web/src/editor/PlanEditorStub.tsx
- apps/web/src/editor/index.ts
- apps/web/src/projects/ProjectList.tsx
- apps/web/src/projects/ProjectWorkspace.tsx
- apps/web/src/projects/useProject.ts
- apps/web/src/styles.css (skimmed)
- apps/web/src/upload/pdfToPng.ts
- apps/web/src/upload/prepareUpload.test.ts
- apps/web/src/upload/prepareUpload.ts
- apps/web/src/useHashRoute.test.ts
- apps/web/src/useHashRoute.ts
- apps/web/src/viewer/HouseViewerStub.tsx
- apps/web/src/viewer/index.ts
- packages/plan-schema/src/api.ts
- packages/plan-schema/src/index.ts
- packages/plan-schema/src/model.ts (diffed against the old index.ts: a move plus small additions)
- packages/plan-schema/test/api.test.ts
- pnpm-lock.yaml (skipped: lockfile, new deps are testcontainers and pdfjs-dist)
- pnpm-workspace.yaml
