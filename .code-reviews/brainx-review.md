---
diff_hash: 168838ce4a52721848a74ab498223f3fd498860cc8df053cc4995ac7d019f4ea
reviewed_at: 2026-11-27T12:05:43Z
---

## Summary

Initial commit: `.gitignore` plus two planning docs (`docs/plan.md` implementation plan, `docs/ai-extraction-prompt.md` Claude extraction prompt and JSON schema). No application code yet.

Stack: no marker matched (no `package.json`, `Gemfile`, `composer.json`, `pubspec.yaml`, Xcode or Gradle project). Generic review applied: the docs were checked for internal contradictions, data-contract gaps and security gaps that would carry into the code built from them.

Re-review (2026-11-27T12:05:43Z): there is no prior commit to diff against, so every finding was re-checked against the current staged files. Five of six are fixed. The Low finding on unverified Claude API parameter names stays open: the doc now lists them as an M4 check, but they still have not been verified (the API reference could not be loaded in this run either). `diff_hash` is the SHA-256 of `git diff --cached` excluding `.code-reviews/`.

## Findings

### Critical (0)

### High (0)

### Medium (4)
- **docs/ai-extraction-prompt.md:10** — The doc said the API resizes the image before sending it, "so returned pixel coordinates map straight back to the stored image". That is only true if the resized copy is the one stored. *(correctness)*
  - status: fixed
  - dev_reasoning: N/A
  - ai_reasoning: Line 10 now says MinIO keeps the original and Claude sees a resized copy. Post-processing step 1 (line 15) rescales by `original / resized`, and `metres_per_pixel` is converted to resized-pixel units. `docs/plan.md:142-143` (M4) matches.

- **docs/ai-extraction-prompt.md:27** — AI output is image pixels (y down, top-left origin) while the model is Y-up, bottom-left origin, and post-processing did not mention flipping y, swing side or polygon winding. *(correctness)*
  - status: fixed
  - dev_reasoning: N/A
  - ai_reasoning: Post-processing steps 4 and 5 (lines 18-19) now state the y-flip formula, invert `swing_side`, reverse room/stair winding, note `hinge_side` is unaffected, and require a door-swing unit test in `packages/geometry`. `docs/plan.md:143` references it.

- **docs/plan.md:16** — "One continuous wall per segment, never split or duplicated" contradicted junction splitting in the prompt and post-processing; openings would also point at pre-split wall ids. *(consistency)*
  - status: fixed
  - dev_reasoning: N/A
  - ai_reasoning: `docs/plan.md:16` now says walls are never split per room but are split at real T/L junctions. `docs/ai-extraction-prompt.md:17` re-attaches openings after the split and treats Claude's `wall_id` as a hint, and line 20 explains the distinction.

- **.gitignore:1** — HA runtime state (`.storage/`, `secrets.yaml`, db, logs) under `infra/ha-config`, docker volume data and `coverage/` were not ignored. *(security)*
  - status: fixed
  - dev_reasoning: N/A
  - ai_reasoning: `.gitignore` now ignores `coverage/`, `infra/ha-config/.storage/`, `secrets.yaml`, `*.db*`, `*.log*`, `www/`, HACS, `.HA_VERSION`, `.cloud/` and `infra/data/`. Compose volumes must point at `infra/data/` for the last one to apply.

### Low (2)
- **docs/ai-extraction-prompt.md:9** — Possible hallucinated API references (flagged per org policy). `fallbacks: "default"`, the beta header `server-side-fallback-2026-07-01`, and `output_config.effort` / `output_config.format` have not been checked against the Claude API reference. If any name is wrong, M4 fails on its first call. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Line 217 now adds these to the M4 check list, which is the right mitigation, but the names are still unverified in the doc (the API reference could not be loaded in this re-review). Verify them now and link the doc pages, or set status: skipped with a reason pointing at the M4 check.

- **docs/plan.md:136** — The push path built from `<project>` had no sanitisation rule, and unauthenticated `/local/` exposure was not listed as a known limit. *(security)*
  - status: fixed
  - dev_reasoning: N/A
  - ai_reasoning: Line 136 uses `<project_id>`; line 137 validates it against `[a-z0-9_-]+` and rejects resolved paths outside `/config/www/floorplan3d/`; line 138 records the `/local/` exposure as a known limit.

## Reviewed files
- .gitignore
- docs/ai-extraction-prompt.md
- docs/plan.md
