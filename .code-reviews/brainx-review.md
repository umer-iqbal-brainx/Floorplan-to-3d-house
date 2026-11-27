---
diff_hash: e626974ee5faca4711639fb12221b5e2cd26415a92d5e03d786f22dd75764c15
reviewed_at: 2026-11-27T12:24:08Z
---

## Summary

Spike C (M0): standalone TypeScript package `spikes/claude-extraction` that sends a floor plan image to `claude-opus-5-5` with the prompt and schema read from `docs/ai-extraction-prompt.md`, post-processes the output (rescale, endpoint merge, ortho snap, T-junction split, opening re-attach, metres + y-flip, polygon winding), draws overlays, and scores walls against ground truth. Includes a synthetic plan generator, two synthetic samples, a browser tracing tool and unit tests. The doc change reverses the earlier "invert `swing_side`" rule and adds the image size to the pass-2 message.

Fresh review. The previous `brainx-review.md` covered commit 19bc762 (already finalized in the ledger) and none of these files, so its findings were not carried over.

Stack: no marker in the repo root. `spikes/claude-extraction/package.json` has none of the listed framework markers (Node CLI using `@anthropic-ai/sdk`, `sharp`, `dotenv`), so a generic review was applied. `npx tsc --noEmit` passes and `npx vitest run` passes (16 tests). The typecheck passing against `@anthropic-ai/sdk` 1.14 means `betas`, `fallbacks`, `thinking: adaptive`, `output_config.effort/format`, `usage.iterations` and `stop_details` exist in the SDK types; their runtime behaviour was not exercised here. Model prices in `src/cost.ts` are marked unverified in the code, which is correct per org policy.

`diff_hash` is the SHA-256 of `git diff --cached` excluding `.code-reviews/`. Scope: all changes (option b); everything was already staged and there were no unstaged changes.

## Findings

### Critical (0)

### High (0)

### Medium (4)
- **spikes/claude-extraction/src/extract.ts:44** — `resizeForClaude` applies `.rotate()` (EXIF auto-orient) to the copy Claude sees, but takes `original.width/height` from `metadata()`, which reports the pre-rotation size. For an EXIF-rotated input (orientation 5 to 8, typical for phone photos of listing plans) width and height are swapped, so `rescale` maps coordinates with the wrong factors, and `drawFinalOverlay` draws on the unrotated original file. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Use the oriented size (`meta.autoOrient` in current sharp, or swap width/height when `meta.orientation >= 5`), and either write an auto-oriented original to `out/<name>/` for overlays and scoring or reject rotated inputs with a clear error. The synthetic PNGs have no EXIF, so tests do not catch this.

- **spikes/claude-extraction/src/postprocess.ts:265** — The prompt (`docs/ai-extraction-prompt.md:56`) defines `swing_side` as left/right "of the wall direction start->end", in the same sentence where `start`/`end` mean the opening's own two points. The code instead treats it as relative to the `wall_id` wall's x1->x2 and flips only on that. If Claude reads it as relative to the opening's points and lists them against the wall direction, the door swings to the wrong side; the unit test with a right-to-left wall uses opening points in the same direction as the wall, so it cannot tell the two readings apart. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Make the prompt unambiguous. Defining swing relative to the opening's own start->end (the same frame as `hinge_side`) and flipping on `reversed` (line 261) removes the dependence on `wall_id`, which is only a hint after the split. Add a test where opening points run against the wall direction.

- **spikes/claude-extraction/src/extract.ts:92** — `JSON.parse(text)` is not guarded. If an `end_turn` response is not valid JSON (for example a fallback model that does not honour `output_config.format`), it throws before `pass1.json` is written, so the paid response, usage and cost are lost and the run exits with a stack trace. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Wrap the parse in try/catch, log the error, keep `raw_text` and return `extraction: null` so the record is still written and `process.exit(2)` handles it.

- **spikes/claude-extraction/src/reprocess.ts:23** — `extract.ts` uses `--mpp` but never saves it in `pass1.json` (line 148), and `reprocess` only uses a scale passed on its own command line. Running `reprocess out/<name>` as the README shows, after an extract with `--mpp`, silently switches to hint or default scale and overwrites `final.json` and the overlay with different metres. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Save `mpp_original` in `pass1.json` and use it in `reprocess` when `--mpp` is not given.

### Low (4)
- **spikes/claude-extraction/src/extract.ts:130** — Numeric CLI options are not validated. `--mpp abc` gives `NaN`, which is sent to Claude as "NaN m per px" and passed to `postprocess` as a defined `mPerPx`, so every coordinate becomes NaN. `--type` silently treats any value other than `listing` as `architect`. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Reject non-finite or non-positive `--mpp` / `--max-edge` and unknown `--type` values with the usage message.

- **spikes/claude-extraction/src/extract.ts:179** — The entry-point check `import.meta.url === \`file://${process.argv[1]}\`` fails when the path contains spaces or non-ASCII characters (the URL is percent-encoded), so `main()` silently never runs. Same pattern in `overlay.ts:87` and `score.ts:136`. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Compare against `pathToFileURL(process.argv[1]).href` from `node:url`.

- **spikes/claude-extraction/src/score.ts:123** — If either pass has `cost_usd: null` (fallback model not in the price table), the 1+2 cost becomes `NaN` and prints as "NaN" instead of "-". The `fallback` column for the pass-1 row also turns true when only pass 2 used the fallback. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Return null when either cost is null, and report fallback per pass.

- **spikes/claude-extraction/src/postprocess.ts:197** — When a node lies within `tol` of two host walls (for example close parallel walls), it is recorded as a split on both and then projected onto each in turn, so it ends on the last host only and the first host's split point is off that wall. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Keep only the nearest host per node (smallest `d`), or warn when a node has more than one host.

## Reviewed files
- docs/ai-extraction-prompt.md
- spikes/claude-extraction/.env.example
- spikes/claude-extraction/.gitignore
- spikes/claude-extraction/README.md
- spikes/claude-extraction/package.json
- spikes/claude-extraction/package-lock.json (skimmed: dependency set only)
- spikes/claude-extraction/samples/synth-a.gt.json
- spikes/claude-extraction/samples/synth-b.gt.json
- spikes/claude-extraction/samples/synth-a.png (skipped: binary)
- spikes/claude-extraction/samples/synth-b.png (skipped: binary)
- spikes/claude-extraction/src/cost.ts
- spikes/claude-extraction/src/extract.ts
- spikes/claude-extraction/src/overlay.ts
- spikes/claude-extraction/src/postprocess.ts
- spikes/claude-extraction/src/prompt.ts
- spikes/claude-extraction/src/reprocess.ts
- spikes/claude-extraction/src/score.ts
- spikes/claude-extraction/src/synth.ts
- spikes/claude-extraction/src/types.ts
- spikes/claude-extraction/test/postprocess.test.ts
- spikes/claude-extraction/test/score.test.ts
- spikes/claude-extraction/tools/trace.html
- spikes/claude-extraction/tsconfig.json
