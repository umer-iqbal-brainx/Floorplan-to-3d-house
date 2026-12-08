---
diff_hash: 60d71bfaadaeabfd59c0e2c331cfc880b3af87bc11649786fa1ca514368e272a
reviewed_at: 2026-12-08T12:24:03Z
---

## Summary

Stack: React (apps/web). The HA push now drops card bindings to entity ids Home Assistant does not have (fetched with `get_states`) before saving the floor3d-card, because floor3d-card stops drawing the whole model when one bound entity has no state. `PushResult` gains `missingEntities` (deduped, sorted), `PushPanel` shows a warning note listing them, a test covers the case, and `docs/ha-connect.md` documents the behavior. `withoutMissingEntities` dedupes ids, so a double door (two rows, one entity) is reported once, and it returns the card unchanged when nothing is missing. The `ha-note[data-tone='warn']` style already exists in `ha.css`. `tsc --noEmit` passes and the `src/ha` tests pass (19/19). No correctness or security problems found; two Low items below.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (2)
- **apps/web/src/ha/push.ts:98** — `get_states` is called after the GLB upload, so if it fails the push stops with the new GLB already uploaded and no card update. The function's own design (comment at line 82) validates before uploading so a failed push leaves no upload. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Low impact: the upload lands in the project's own folder and is overwritten on the next push. Fetching the known entity ids in the `check` step (before `export`/`upload`) and passing them to `withoutMissingEntities` later would keep the "no upload on a failed check" guarantee. The trade-off is a slightly older entity snapshot, which is fine for this purpose.
- **apps/web/src/ha/PushPanel.tsx:273** — The warning repeats `run.result.missingEntities.length === 1` four times inline in JSX. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Pull `const missing = run.result.missingEntities` and `const one = missing.length === 1` into a small variable or sub-component, so the pluralized sentence is easier to read and edit. No functional impact.

## Reviewed files
- apps/web/src/ha/PushPanel.tsx
- apps/web/src/ha/push.test.ts
- apps/web/src/ha/push.ts
- docs/ha-connect.md
