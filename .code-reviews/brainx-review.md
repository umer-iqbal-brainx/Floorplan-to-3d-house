---
diff_hash: a96608ab51effab6db9a4cf40850731908d8b28de5c9b5485564587e19c6663c
reviewed_at: 2026-11-27T14:25:11Z
---

## Summary

Merge of M0-3 (`claude/m0-ha-push-2a3100`, head `6ccfb56`) into `main`. It adds the Home Assistant companion integration `ha/floorplan3d_push/` (admin-only GLB upload endpoint, info endpoint, config flow, pytest tests), the Vite + TypeScript spike page `spikes/ha-push/`, the Spike B write-up `docs/spikes/ha-push.md`, and the branch's ledger entries and review records. The merge is clean: the staged tree matches `6ccfb56` for every non-review file the branch touched.

Fresh review. The previous `brainx-review.md` belonged to commit `840a01b`, which is already finalized in the ledger. Scope: all changes (option b, everything staged with `git add -A`). `diff_hash` is the SHA-256 of `git diff --cached` excluding `.code-reviews/`.

Stack: no marker matched at the repo root (root `package.json` has no React, NestJS or Express; the integration is Python, the spike is plain Vite + TS). Generic review applied, plus Home Assistant integration conventions.

Re-read the integration and spike code in full. Path validation (regex, resolved direct-child checks, symlink escape), admin gating, `cors_allowed = False`, the shared request byte budget, executor-side path checks and the atomic write all hold up, and nothing new turned up in them. Integration checks after the merge: `infra/docker-compose.ha.yml` mounts `ha/floorplan3d_push/custom_components/floorplan3d_push`, which now exists, so `floorplan3d_push:` in `configuration.yaml` resolves without the override. CORS already lists `http://localhost:5180`. Root ESLint and Prettier ignore `ha/` and `spikes/`, and `pnpm-workspace.yaml` only covers `apps/*` and `packages/*`, so CI (`typecheck`, `lint`, `test`, `audit`) is unaffected. Tests were not re-run here (no `.venv` or `node_modules` in this checkout). The files are byte-identical to the branch commit, where the earlier review recorded 55 pytest and 8 node tests passing. The only findings are pre-merge notes that the merge has made stale.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (2)
- **infra/docker-compose.ha.yml:16** — The comment says "Until that branch is merged, set FP3D_PUSH_COMPONENT_DIR to its folder in the m0-ha-push checkout". This merge brings `ha/` into `main`, so the instruction is now stale and points readers at a branch checkout they no longer need. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Reword to say the default mounts `ha/floorplan3d_push/...` from this repo and that `FP3D_PUSH_COMPONENT_DIR` is an optional override. Keep the variable; it does no harm.
- **docs/spikes/floor3d-card.md:160** — The Spike A doc still says the integration "lives in `ha/` on the m0-ha-push branch. Until that is merged, set `FP3D_PUSH_COMPONENT_DIR`...", and line 134 ties "no config errors" to that override. After this merge both are out of date. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Update both lines to say the integration is in `ha/floorplan3d_push/` on `main` and the default mount works with no extra setup. This is the contract doc M3 builds on, so it should describe the state of `main`.

## Reviewed files
- docs/spikes/ha-push.md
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
- ha/floorplan3d_push/tests/__init__.py (empty)
- ha/floorplan3d_push/tests/conftest.py (not re-read: byte-identical to the branch commit reviewed earlier)
- ha/floorplan3d_push/tests/test_config_flow.py (not re-read: byte-identical to the branch commit reviewed earlier)
- ha/floorplan3d_push/tests/test_storage.py (not re-read: byte-identical to the branch commit reviewed earlier)
- ha/floorplan3d_push/tests/test_views.py (not re-read: byte-identical to the branch commit reviewed earlier)
- spikes/ha-push/.gitignore
- spikes/ha-push/index.html (not re-read: byte-identical to the branch commit reviewed earlier)
- spikes/ha-push/package.json
- spikes/ha-push/src/glb.ts
- spikes/ha-push/src/lovelace.test.ts (not re-read: byte-identical to the branch commit reviewed earlier)
- spikes/ha-push/src/lovelace.ts
- spikes/ha-push/src/main.ts
- spikes/ha-push/tsconfig.json
- spikes/ha-push/vite.config.ts
- spikes/ha-push/package-lock.json (skipped: lockfile, no dependency changes since branch review)
- .code-reviews/ledger.jsonl, .code-reviews/records/*.md (skipped: pipeline-owned files from the merged branch)
- Context read, not in diff: infra/docker-compose.ha.yml, infra/ha-config/configuration.yaml, docs/spikes/floor3d-card.md, eslint.config.js, .prettierignore, pnpm-workspace.yaml, .github/workflows/ci.yml
