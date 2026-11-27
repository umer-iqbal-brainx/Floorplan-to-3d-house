---
diff_hash: 4274337fa8cb29c97351a47438e7a78c2dacb3e5424b14debfb8a29b08a15bf9
reviewed_at: 2026-11-27T12:20:23Z
---

## Summary

M0 HA push. Two parts:

- `ha/floorplan3d_push/`: Home Assistant custom integration (YAML or config entry) that registers an admin-only `POST /api/floorplan3d_push/upload` endpoint. It validates `project_id` and the GLB header, then writes the file atomically to `/config/www/floorplan3d/<project_id>/home.glb`. It also adds an authenticated `GET .../info` endpoint. Includes pytest tests.
- `spikes/ha-push/`: Vite + TypeScript spike page. It connects to HA (long-lived token or login flow), lists areas and entities, uploads a GLB, and adds or replaces a `floor3d-card` in a Lovelace dashboard. Pure Lovelace helpers have node:test unit tests.

Stack: no marker matched (the spike's `package.json` has no React, NestJS or Express; the integration is Python). Generic review applied (correctness, security, consistency, maintainability) plus Home Assistant integration conventions.

Fresh review. The previous `brainx-review.md` belonged to commit 19bc762, which is already finalized in the ledger. Checks run: integration `pytest` 51 passed; spike `npm test` 8 passed; `tsc --noEmit` clean; `npm audit` 0 vulnerabilities. Path traversal, symlink escape, auth/admin gating, CORS scoping, body size limits and atomic writes all look sound, and tests cover them. `diff_hash` is the SHA-256 of `git diff --cached` excluding `.code-reviews/`.

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **ha/floorplan3d_push/custom_components/floorplan3d_push/__init__.py:54** — Removing or disabling the integration leaves the admin upload endpoint live and still writing to `/config/www` until HA restarts *(security)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `async_unload_entry` returns `True` and `hass.data[DOMAIN]` stays `True`. aiohttp routes cannot be removed, so `Floorplan3dUploadView.post` keeps accepting uploads after the user deletes the config entry. A user who removes the integration reasonably expects the write endpoint to be gone. Fix: track a "loaded" flag (set in `async_setup`/`async_setup_entry`, cleared in `async_unload_entry` when the entry was the source). Have both views return 404 or 503 while it is cleared, and keep the "registered" guard separate so views are not registered twice. Add a test: unload the entry, then POST and expect a non-200 with no file written.

### Low (4)
- **ha/floorplan3d_push/custom_components/floorplan3d_push/views.py:69** — An over-long multipart `project_id` returns 413 "GLB larger than 20971520 bytes" instead of 400 *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `_read_limited(part, MAX_PROJECT_ID_LEN + 1)` raises `PayloadTooLargeError` for a 66+ byte `project_id`. `post` maps that to a 413 that blames the GLB size. The raw-body path returns 400 for the same input. Return 400 with the `project_id` message instead (for example, read up to a small cap and let `resolve_project_dir` reject it).
- **ha/floorplan3d_push/custom_components/floorplan3d_push/views.py:65** — Multipart parsing has no total-body limit when `Content-Length` is absent *(security)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: With chunked transfer encoding, the early `content_length` check is skipped. Each `file` part may be up to 20 MB and replaces the previous one. Unknown parts are drained with `part.release()` and no limit. Memory is bounded at about two parts, but the request can stream indefinitely. Only admins can reach this, so impact is low. A running byte counter across all parts, or rejecting a second `file` part, would close it.
- **ha/floorplan3d_push/custom_components/floorplan3d_push/views.py:105** — `resolve_project_dir` runs `Path.resolve()` (lstat/readlink syscalls) on the event loop *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: HA's rule is no filesystem I/O in the event loop, and the write is already offloaded with `async_add_executor_job`. Resolution does symlink lookups on `/config/www`, which can be a mounted volume. The cost is small and HA's blocking-call detector did not flag it in tests. Moving the resolve into the same executor job as the write would be consistent and would also shrink the check-then-write window.
- **ha/floorplan3d_push/README.md:8** — The HACS install instruction will not work from this monorepo layout *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: HACS expects `custom_components/<domain>/` (and `hacs.json`) at the repository root. Here they sit under `ha/floorplan3d_push/` inside the POC repo, so adding the repo as a HACS custom repository will fail. Either say HACS needs a dedicated repo (or a split/subtree), or drop the HACS line until one exists and keep only the manual copy step.

## Reviewed files
- ha/floorplan3d_push/.gitignore
- ha/floorplan3d_push/README.md
- ha/floorplan3d_push/custom_components/__init__.py
- ha/floorplan3d_push/custom_components/floorplan3d_push/__init__.py
- ha/floorplan3d_push/custom_components/floorplan3d_push/config_flow.py
- ha/floorplan3d_push/custom_components/floorplan3d_push/const.py
- ha/floorplan3d_push/custom_components/floorplan3d_push/manifest.json
- ha/floorplan3d_push/custom_components/floorplan3d_push/storage.py
- ha/floorplan3d_push/custom_components/floorplan3d_push/strings.json
- ha/floorplan3d_push/custom_components/floorplan3d_push/translations/en.json
- ha/floorplan3d_push/custom_components/floorplan3d_push/views.py
- ha/floorplan3d_push/hacs.json
- ha/floorplan3d_push/pytest.ini
- ha/floorplan3d_push/requirements_test.txt
- ha/floorplan3d_push/tests/__init__.py
- ha/floorplan3d_push/tests/conftest.py
- ha/floorplan3d_push/tests/test_config_flow.py
- ha/floorplan3d_push/tests/test_storage.py
- ha/floorplan3d_push/tests/test_views.py
- spikes/ha-push/.gitignore
- spikes/ha-push/index.html
- spikes/ha-push/package.json
- spikes/ha-push/src/glb.ts
- spikes/ha-push/src/lovelace.test.ts
- spikes/ha-push/src/lovelace.ts
- spikes/ha-push/src/main.ts
- spikes/ha-push/tsconfig.json
- spikes/ha-push/vite.config.ts
- spikes/ha-push/package-lock.json (skimmed: lockfile, checked via `npm audit` only)
