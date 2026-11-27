---
diff_hash: df8b1e59fb03a7159b2971c3ab8732050963b33b11485c9ac2abcc63caaf9154
reviewed_at: 2026-11-27T14:21:12Z
---

## Summary

Adds `spikes/claude-extraction/src/preview3d.ts`, a throwaway script that reads `plandoc.pass2.json` (or `plandoc.json`) from one or more `out/<name>` folders and writes a self-contained Three.js page, `out/preview3d.html`. The page stacks the floors, cuts openings out of walls (sill/head infill, glass for windows, a 70 degree leaf for doors) and draws room floor polygons. Also adds a one-line README entry and `.claude/launch.json`, which serves `out/` on 127.0.0.1:8765 with `python3 -m http.server`. The previous review file is removed (staged deletion).

Stack: no NestJS/React/Express/Rails/Laravel/Flutter/iOS/Android marker matched (TypeScript/Node spike), so the generic criteria were applied. `tsc --noEmit`: clean. The script runs on `out/floor1..3` and writes the page. The coordinate mapping checks out: plan (x, y) to three (x, elevation, -y), wall `rotation.y = atan2(dy, dx)` and room shapes rotated -90 degrees about X all agree. `heightM`/`sillM` are present on the plandoc openings (from `toSharedPlan.ts` defaults), though not on the local `PlanOpening` type. Inline JSON escapes `<`, the server binds to loopback only, and `out/` is git-ignored, so the generated HTML is not committed.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (3)
- **spikes/claude-extraction/src/preview3d.ts:68** — The door-leaf branch runs for every non-window, non-"opening" kind, but only `kind === "door"` draws anything. For `double_door`, `sliding_door` and `garage_door` the hinge/tip maths is computed and thrown away, and those openings render as empty holes without saying so. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Either limit the block to `door` (and comment that other door kinds are left as plain gaps on purpose), or draw something for them, e.g. two half leaves for `double_door`. floor1 has a `double_door` that currently shows as a bare gap.
- **spikes/claude-extraction/src/preview3d.ts:52** — `wallById` is built but never used. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Dead code. Remove it.
- **spikes/claude-extraction/src/preview3d.ts:86** — The floor toggle label is built with `innerHTML` plus `f.name` (the folder basename from argv). A folder name containing markup is injected into the page. The input is local and developer-supplied, so the risk is minimal, but `textContent` costs nothing and matches the `<` escaping already done for the JSON. *(security)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Create the checkbox with `document.createElement("input")` and append `document.createTextNode(" " + f.name)` instead of using `innerHTML`.

## Reviewed files
- .claude/launch.json
- .code-reviews/brainx-review.md (staged deletion of the previous review, not reviewed)
- spikes/claude-extraction/README.md
- spikes/claude-extraction/src/preview3d.ts
