---
diff_hash: e0898eb248d7c28c1f94e0cba56a82a9bace43e9cd0563afd9706d4a57f9ae1b
reviewed_at: 2026-12-08T10:32:00Z
---

## Summary

Stack: NestJS (apps/api) plus React (apps/web) in the same repo. Adds `GET /api/v1/projects/:id/ha-package`, which builds a Home Assistant zip (stored GLB, OBJ + MTL, floor3d-card YAML, README) from a project and its latest GLB export (404 missing project or export, 409 stale export). The web Export panel gets a "Download HA package" button that exports the GLB with `HA_GLB_OPTIONS`, uploads it as the latest export, then fetches and saves the zip. `docs/ha-package.md` documents the contract.

Re-review. Both earlier API findings are fixed: `glbJson` now copies the exact bytes (`new Uint8Array(glb).buffer`) with a pooled-`Buffer` unit test, and the README no longer claims the OBJ is the same model as the GLB. The web files, `docs/ha-package.md` and the web Dockerfile/package.json were not staged at the previous review, so they were reviewed now for the first time; the one finding below comes from that first pass, not from moving the goalposts on already-reviewed lines. Frontend/backend contract checked: the client's `filename="..."` regex matches the controller's `Content-Disposition`, and 404/409 bodies surface through `ApiError.message`. `diff_hash` is the staged diff excluding `.code-reviews/`, matching the previous reviews' convention. Tests were not re-run for this pass.

## Findings

### Critical (0)

### High (1)
- **apps/api/src/ha-package/package.ts:40** — `glb.slice().buffer` did not copy a pooled Node `Buffer`, so `readGlbJson` read the wrong bytes *(correctness)*
  - status: fixed
  - dev_reasoning: N/A
  - ai_reasoning: Fixed. `glbJson` now calls `readGlbJson(new Uint8Array(glb).buffer)`, which copies exactly `byteLength` bytes into a fresh ArrayBuffer, and both `glbNodeNames` and `hasCeilingsOrRoof` go through it. `test/ha-package.test.ts` adds "reads a GLB held in a pooled Node Buffer (non-zero byteOffset)", which asserts `byteOffset > 0` and that the build does not throw.

### Medium (2)
- **apps/web/src/export/haPackage.ts:28** — `downloadHaPackage` does not flush pending autosave before asking the server for the zip, so the GLB comes from the editor state while the card YAML comes from the last saved project *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `FloorSaver` debounces plan saves by 800 ms and stops saving a floor after a failure. If the user links a device and clicks "Download HA package" within that window (or while `saveProblem` is shown), the server builds the YAML from the old plan: the new entity is silently missing from `floor3d-card.yaml` and the README, with no error, because extra GLB nodes never trigger the 409. Unlinking or deleting a device just before downloading can give a 409 that tells the user to "export again" even though the button just did. The doc comment and `docs/ha-package.md:92` both promise "the zip always matches the plan as it is now". Fix: pass a `flush` dependency from `useProject` (the `FloorSaver.flush()` the structural changes already use), call it first, and stop with a clear message if it returns false; add a unit test for the order and for the failed-flush case.

- **apps/api/src/ha-package/package.ts:73** — The OBJ/MTL is generated from the current plan with `HA_GLB_OPTIONS`, while `home.glb` is the stored export, so the two files in the zip can describe different models *(correctness)*
  - status: fixed
  - dev_reasoning: N/A
  - ai_reasoning: Fixed by rewording. `readme.ts` now says the OBJ is "the current plan as OBJ ... built without ceilings and roof, so it can differ from home.glb if the plan changed", which no longer claims the files are identical. In addition, the web button now exports and uploads a fresh HA GLB right before building the package, so in the normal flow the two match (subject to the autosave finding above).

### Low (1)
- **apps/api/src/ha-package/ha-package.controller.ts:12** — Multi-word route segment `ha-package` uses a hyphen; the NestJS criteria call for underscores (`ha_package`) *(consistency)*
  - status: ignored
  - dev_reasoning: Route name `ha-package` is set by the M3-A ticket; user approved keeping it (2026-12-08).
  - ai_reasoning: No functional impact. Lines unchanged since the last review; status kept.

## Reviewed files
- .code-reviews/brainx-review.md (review file, not reviewed)
- apps/api/Dockerfile
- apps/api/package.json
- apps/api/src/app.module.ts
- apps/api/src/ha-package/ha-package.controller.ts
- apps/api/src/ha-package/ha-package.module.ts
- apps/api/src/ha-package/ha-package.service.ts
- apps/api/src/ha-package/package.ts
- apps/api/src/ha-package/readme.ts
- apps/api/src/projects/projects.module.ts
- apps/api/test/ha-package.e2e.test.ts
- apps/api/test/ha-package.test.ts
- apps/web/Dockerfile
- apps/web/package.json
- apps/web/src/api/client.ts
- apps/web/src/export/ExportPanel.tsx
- apps/web/src/export/export.css (skimmed: styles only)
- apps/web/src/export/haPackage.test.ts
- apps/web/src/export/haPackage.ts
- docs/ha-package.md
- pnpm-lock.yaml (skimmed: dependency additions only)
