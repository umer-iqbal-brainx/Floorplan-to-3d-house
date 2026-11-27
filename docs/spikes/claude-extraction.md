# Spike C: Claude Floor Plan Extraction (Internal Draft)

2026-11-27 · Ticket M0-4 · Code: [`spikes/claude-extraction/`](../../spikes/claude-extraction/README.md)

**Status: done for M0, with two gaps.** 5 plans run end to end: 2 synthetic architect drawings with exact ground truth, and 3 floors of one real BrainX-owned house (architect drawings, imperial units, a slanted exterior wall). No real-estate listing image was tested, and cost per plan is not measured (see the bridge gaps below).

## Setup

- **How Claude was called:** through the user's local claude-bridge (`CLAUDE_BACKEND=bridge` in the gitignored `.env`), not the Anthropic API, because no API key was available. The bridge runs the user's signed-in Claude Code and counts against the user's Claude plan.
- **Request:** model alias `opus`, effort `high`, image as base64, the system prompt, user message and JSON schema read from [ai-extraction-prompt.md](../ai-extraction-prompt.md), timeout 30 minutes. The API path (`claude-opus-5-5`, structured outputs, `fallbacks: "default"`) is implemented in `extract.ts` but has **not been run**.
- **Image:** resized copy, long edge capped at 2576 px. All 5 plans are smaller, so they were sent at full size.
- **Post-processing:** the order from the prompt doc (rescale, merge endpoints, orthogonal snap, T-junction split, re-attach openings, metres + y-flip, polygon winding). 24 unit tests.
- **Scoring, synthetic plans:** walls split at T-junctions on both sides, then matched one-to-one with both endpoints within the tolerance (1% of the long edge, at least 8 px). Length recall/precision is the share of wall length within the tolerance of the other side. Openings are matched by midpoint. Kind counts as correct on an exact match or when both are door-family kinds (door, sliding, double, garage). For doors, the hinge end and swing side are checked.
- **Scoring, real floors:** no pixel ground truth was traced. Instead, the overlays were audited by eye, wall by wall and door by door, by Claude (the same model family that did the extraction, so this check is not independent). The right exterior wall was also measured from the image pixels at two heights.

### What the bridge cannot give us (gaps vs. the API)

| Needed by the spike | Bridge | Effect |
|---|---|---|
| Image input | Yes (`images`, base64) | |
| Structured output | `schema`, checked after the answer, not enforced while generating | A malformed answer comes back as a failed call, not a retry. Did not happen in 10 calls |
| Effort | Yes | |
| Refusal fallback | No (`fallbackModel` is a "model busy" fallback, and the bridge does not say which model answered) | Not used, so a busy Opus fails visibly instead of being scored as Opus |
| Exact model id, `stop_reason` | No (alias `opus`) | Recorded as `null` |
| Token usage | No | **Cost per plan cannot be measured.** Needs one API run with a key |
| Timeout | Up to 30 min | Client uses an undici agent so long runs are not cut at 300 s |

## Results

### Synthetic plans (exact ground truth)

| Plan | Pass | GT segs | Pred segs | Seg recall | Seg precision | Len recall | Len precision | Mean endpoint err px | Latency s |
|---|---|---|---|---|---|---|---|---|---|
| synth-a | 1 | 10 | 10 | 100% | 100% | 100% | 100% | 0.0 | 26 |
| synth-a | 1+2 | 10 | 10 | 100% | 100% | 100% | 100% | 0.0 | 47 |
| synth-b | 1 | 18 | 18 | 100% | 100% | 100% | 100% | 0.3 | 40 |
| synth-b | 1+2 | 18 | 18 | 100% | 100% | 100% | 100% | 0.3 | 75 |

| Plan | Openings found | Kind correct | Door hinge correct | Door swing correct |
|---|---|---|---|---|
| synth-a | 6/6 | 6/6 | 3/3 | 3/3 |
| synth-b | 11/11 | 11/11 | 4/5 | 5/5 |

Tolerance: 8 px (synth-a) and 10 px (synth-b). Pass 2 returned the pass-1 JSON unchanged on both, so the 1+2 rows match pass 1.

| synth-a | synth-b |
|---|---|
| ![synth-a overlay](img/synth-a-overlay.png) | ![synth-b overlay](img/synth-b-overlay.png) |

Red: walls (dots are endpoints). Blue: openings. Magenta: door leaf and swing arc recomputed from the final plan in metres and projected back. Green: rooms. The only error is the Bedroom 2 door on synth-b: the hinge is at the wrong end, but the swing side is correct.

### Real house, 3 floors (visual audit)

| Floor | Size px | Walls | Openings | Rooms | Stairs | Scale m/px (from hints) | Latency s, pass 1 / pass 2 |
|---|---|---|---|---|---|---|---|
| Floor 1 | 898 x 1610 | 27 | 10 (6 doors, 1 double, 3 windows) | 6 | 1 | 0.008376 | 89 / 71 |
| Floor 2 | 816 x 1558 | 23 | 9 (4 doors, 3 windows, 2 openings) | 8 | 1 | 0.008369 | 74 / 61 |
| Floor 3 | 788 x 1528 | 21 | 9 (4 doors, 4 windows, 1 opening) | 6 | 2 | 0.008385 | 70 / 54 |

Counts are after pass 2.

Audit of the pass-2 overlays:

- **Walls:** every hatched wall inside the building is traced and placed on the hatching. Nothing was invented. Missed: the low balcony and porch side walls outside the main outline, on floors 2 and 3. These are short parapets that Claude chose not to model.
- **Doors:** the recomputed swing arc matches the drawn arc on all 14 hinged doors. The no-inversion swing rule holds on real drawings too.
- **Scale:** all 3 floors agree within 0.2% (0.008369 to 0.008385 m/px). The hints come from the printed feet-and-inches dimensions, converted correctly; for example "20'-10¼"" became 6.356 m.
- **Rooms:** all printed rooms found and labelled ("PWD" became "Powder Room", "KITCHENET" became "Kitchenette").
- **Shared schema:** 0 issues on all 6 outputs.
- **Slanted exterior wall:** Claude split it into 3 segments, each 1.4 to 3.9° off vertical. Measured at the bottom of floor 1, the real wall centre is about 752 px. Pass 1 gave 742 px and pass 2 gave 763 px.
- **Claude's warnings were accurate:** for example, the stair on floor 2 has both UP and DN arrows, so direction was left null, and walls hidden behind the kitchenette counter have low confidence.

The real-floor overlays are local only (`spikes/claude-extraction/out/floor*/overlay*.png`), because the source plans are kept in the gitignored `samples/private/`.

## Post-processing fix found on the real plans

The orthogonal snap used an angle rule only (within 5°). On floor 1 it straightened the slanted exterior wall, which moved its bottom end by 25 px, worse than Claude's own answer. The snap now applies only when the correction moves an end by at most the merge tolerance (8 px here), and a unit test covers it. The synthetic scores are unchanged.

## Does pass 2 help?

**Yes, on real drawings.** On the clean synthetic plans pass 2 changed nothing. On the 3 real floors it:

- re-placed the slanted exterior wall on every floor: closer slope, though floor 1's bottom end now overshoots by about 11 px;
- added a missed kitchenette wall and window on floor 3, and a window on floor 1;
- split one balcony into the 2 drawn balconies on floor 2;
- introduced no errors that the audit found.

It costs 54 to 71 s more per floor. Recommendation: **keep pass 2 on by default**, as the prompt doc says. The overlay sent in pass 2 should also draw hinge points and swing arcs, so Claude can check doors too. Doors were the only error on the synthetic plans.

## Prompt and schema changes

All in [ai-extraction-prompt.md](../ai-extraction-prompt.md):

1. **Do not invert `swing_side` after the y-flip** (post-processing step 5). The earlier rule put every door on the wrong side. Claude reports the visual left, which stays "left" in the Y-up frame. Confirmed by unit tests and by the runs: swing correct on 8/8 synthetic doors and 14/14 real ones, with no inversion.
2. **`swing_side` is defined against the wall's direction**, not the order of the opening's own points. The old sentence used "start->end" for both, which could be read either way.
3. **Template placeholders fixed:** `{{plan_type: ...}}` instead of a bare quoted list, so the code can fill it.
4. **Pass-2 message repeats the image size**, because the review pass also needs the pixel frame.

No schema change. Gaps against `@floorplan/plan-schema` (required opening height and sill, hinge and swing on windows, stair floor ids, no confidence field) are listed in `src/toSharedPlan.ts` and were sent to the m0-scaffold session.

## Go / no-go for M4

**Go** for architect drawings. On 5 plans, Claude found every main wall, door, window, room and the scale. Synthetic endpoint error was under 1 px, and every door swing came out right. Latency is 26 to 90 s for pass 1 and about double with pass 2, so M4 needs a progress state in the UI, not a blocking request.

Before M4 is committed:

- **Listing images.** Not tested. Low-resolution JPEGs with furniture and watermarks are the main remaining risk; run 3 before building on them.
- **Cost per plan.** Unknown. One API run with a BrainX key is needed to cost M4.
- **API path.** `fallbacks: "default"`, structured outputs with this schema (nullable enums, nested arrays) and the exact `claude-opus-5-5` behaviour are implemented but unverified at runtime.
- **Editor controls.** "Flip hinge" (1 hinge wrong in 22 hinged doors) and wall-endpoint dragging (the slanted wall was 10 to 11 px off at one end) cover the errors seen.
- **Independent ground truth.** The real-floor audit was done by Claude. A human trace with `tools/trace.html` would make the numbers firmer.

## Data rule

Only BrainX-owned plans were sent: the 2 synthetic plans, and 3 floors the user confirmed as BrainX-owned. The real plans and their overlays are not committed (`samples/private/` is gitignored).
