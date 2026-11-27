---
diff_hash: 07d95255b625ab2320c7d1113de01fd0fc3ada6db2bc059acefdc499973daea0
reviewed_at: 2026-11-27T13:53:00Z
---

## Summary

Spike C write-up and opening scoring. Adds `scoreOpenings` to `score.ts`, which matches GT and predicted openings by midpoint and checks kind, door hinge end and swing side. It also prints a second markdown table and stores the opening scores in `scores.json`. Two unit tests are added, plus the internal spike report `docs/spikes/claude-extraction.md` with two overlay images, and `*.log` in the spike's `.gitignore`. The previous review file is removed (staged deletion).

Stack: no NestJS/React/Express/Rails/Laravel/Flutter/iOS/Android marker matched (TypeScript/Node spike with vitest), so the generic criteria were applied. `vitest run`: 22/22 pass. `tsc --noEmit`: clean. The numbers in the doc match each other: 7/8 hinges, 8/8 swings, pass-2 deltas of 21 and 35 s, 22 tests, and commit 62c6860 exists. The doc is labelled "Internal Draft", quotes no prices or commitments, and the "provisional go" is clearly qualified.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (3)
- **spikes/claude-extraction/src/score.ts:121** — A GT door with `hinge` but no `swing` is silently scored as swinging "right" *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `const s = o.swing === "left" ? 1 : -1` treats a missing `swing` as "right", but `gtDoors`/`doorsMatched` count every GT opening with a `hinge`. When GT is hand-traced for the listing images, a door with a hinge but no swing would make `swingCorrect` depend on an assumed value. Both current GT files set `swing` on every hinged door, so today's numbers are unaffected. Fix: count only doors with a defined `swing` in the swing denominator, or skip the swing check when `g.o.swing` is undefined.
- **spikes/claude-extraction/src/score.ts:151** — "Kind correct" rule is lenient and asymmetric, and neither the doc comment nor the report says so *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: A GT `door` matched to a predicted `sliding_door`, `double_door` or `garage_door` counts as correct, but a GT `sliding_door` matched to a predicted `door` does not. The JSDoc and the "Kind correct" column in `docs/spikes/claude-extraction.md` both read as an exact match. No effect on the synthetic plans, because GT uses only `door`/`window`. Fix: document the rule in the JSDoc and the report, or make it symmetric (for example, any door-family kind matches any door-family kind).
- **spikes/claude-extraction/test/score.test.ts:77** — No negative test for swing scoring *(test-coverage)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The tests flip a hinge but never a swing. A swing comparison that always returned true would still pass both tests. This is the y-flip-sensitive part that the report says was wrong before ("The earlier rule put every door on the wrong side"). Fix: add a case that flips `swing_side` on one door and expects `swingCorrect === gtDoors - 1` with `hingeCorrect === gtDoors`.

## Reviewed files
- .code-reviews/brainx-review.md (deleted; previous review)
- docs/spikes/claude-extraction.md
- docs/spikes/img/synth-a-overlay.png (binary, skipped)
- docs/spikes/img/synth-b-overlay.png (binary, skipped)
- spikes/claude-extraction/.gitignore
- spikes/claude-extraction/src/score.ts
- spikes/claude-extraction/test/score.test.ts
