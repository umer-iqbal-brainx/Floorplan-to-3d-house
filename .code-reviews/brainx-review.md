---
diff_hash: 279681bd37c0304d1f3457614e7f8e6d201c6673e1d067e5f3b9d34609a0bbd3
reviewed_at: 2026-11-30T10:43:20Z
---

## Summary

M2 export. `packages/geometry` gains `src/export/`: `buildExportScene` (buildHouse output with lights/cameras dropped, transforms baked, vertices welded), `exportGlb` / `sceneToGlb` via three's `GLTFExporter` (with a Node `FileReader` stand-in), `exportObj` / `sceneToObj` with a generated MTL, and `glbStats` / `readGlbJson` / `formatBytes` with a 5 MB budget warning. Tests run the Khronos glTF validator (new dev dependency `gltf-validator@2.0.0-dev.3.10`) and round-trip through GLTFLoader and OBJLoader + MTLLoader. A fixture script writes sample files. `apps/api` adds an `ExportsModule`: `PUT/GET /projects/:id/export.glb`, `GET/DELETE /projects/:id/export`, stored in MinIO at `exports/<projectId>/home.glb`, a raw body parser for `model/gltf-binary` capped at 20 MB, GLB header validation, and project deletion now removes the export too. `apps/web` adds an Export sidebar section (roof/ceilings options, debounced size meter, GLB and OBJ + MTL downloads; GLB is also uploaded as the project's latest export) and an `uploadExport` client call. `docs/export.md` documents it all.

Stack: monorepo with no root marker, so each app was reviewed against its own stack: NestJS (`apps/api`) and React (`apps/web`); `packages/geometry` got the general review. Cross-app contract: the web client sends `Content-Type: model/gltf-binary` explicitly, matching the API parser and controller; the response shape matches `ExportInfo` on both sides; the 20 MB cap sits under nginx's `client_max_body_size 21m`. No auth guards on the new endpoints, which is consistent with every existing controller in this POC (no auth layer exists yet); worth revisiting before any multi-user deployment. Downloads are served as `attachment` with `nosniff` and `no-store`; IDs go through `ParseUUIDPipe`; the MTL file name is whitelisted; `fileBaseName` strips path characters. No secrets in the diff.

Checks run: geometry `tsc --noEmit` clean and `vitest run` 129/129 pass; web `tsc --noEmit` and eslint clean, `src/export` tests pass; api `tsc --noEmit` and eslint clean, `exports.e2e.test.ts` 4/4 pass (Testcontainers Postgres). The doc's fixture figures were verified by running `export:fixture`: 87.2 KB, 1,052 triangles, 45 meshes. No Critical, High or Medium issues found; three Low findings below. `diff_hash` is the staged diff excluding `.code-reviews/`, matching the previous reviews' convention. The old `brainx-review.md` belonged to the already-committed M1 merge and is replaced by this fresh review.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (3)
- **apps/web/src/export/ExportPanel.tsx:128** — The whole size box is an `aria-live="polite"` region, and its contents change after every plan edit and again after each autosave (the `version`/`updatedAt` bump gives a new `project` object). Screen reader users hear "... of 5.0 MB target, Measuring the model" and then the new size and counts repeatedly while they edit. *(accessibility)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Live updates are useful only for the over-budget warning and the download status, which already have `role="status"`. Drop `aria-live` from `.export-size` (the meter's `aria-valuenow`/`aria-valuetext` is still readable on demand), or limit the announcement to crossing the budget.

- **apps/web/src/export/ExportPanel.tsx:35** — The stats effect depends on the whole `project` object, so it also reruns a full `buildHouse` + weld + GLTF export after autosave responses that only change `version` and `updatedAt` (`useProject.ts:192`), which is about double the work per edit on the main thread. *(efficiency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Cheap for the fixture size today (87 KB), so low impact. If larger plans make the sidebar sluggish, key the effect on the geometry-relevant parts (`floors`, `roof`) rather than the whole object, or move the export to a worker.

- **apps/web/src/api/client.ts:85** — `ExportInfo` is declared by hand in the web client and again in `apps/api/src/exports/exports.service.ts:18`, while every other request/response type in this client comes from `@floorplan/plan-schema` (`ProjectDto`, `FloorDto`, ...). *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The two copies match today, but they can drift silently. Move `ExportInfo` into `@floorplan/plan-schema` and import it in both apps, as the other DTOs do.

## Reviewed files
- .code-reviews/brainx-review.md (replaced by this file)
- apps/api/src/app.module.ts
- apps/api/src/app.setup.ts
- apps/api/src/exports/exports.controller.ts
- apps/api/src/exports/exports.module.ts
- apps/api/src/exports/exports.service.ts
- apps/api/src/exports/glb.ts
- apps/api/src/projects/projects.service.ts
- apps/api/test/exports.e2e.test.ts (run: pass)
- apps/web/src/api/client.ts
- apps/web/src/export/ExportPanel.tsx
- apps/web/src/export/export.css
- apps/web/src/export/files.ts
- apps/web/src/export/files.test.ts (run: pass)
- apps/web/src/projects/ProjectWorkspace.tsx
- docs/export.md (fixture figures verified)
- packages/geometry/.gitignore
- packages/geometry/package.json
- packages/geometry/scripts/export-fixture.mjs (run: works after `build`)
- packages/geometry/src/export/fileReader.ts
- packages/geometry/src/export/glb.ts
- packages/geometry/src/export/index.ts
- packages/geometry/src/export/obj.ts
- packages/geometry/src/export/scene.ts
- packages/geometry/src/export/stats.ts
- packages/geometry/src/index.ts
- packages/geometry/test/export.test.ts (run: pass)
- packages/geometry/test/gltf-validator.d.ts
- pnpm-lock.yaml (skimmed: adds `gltf-validator@2.0.0-dev.3.10` as a geometry dev dependency only)
