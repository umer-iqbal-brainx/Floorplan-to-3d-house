---
diff_hash: b076acda8f494d4c9f26d7b63763b04be61735ba8c869d32c2019d42fd522c8d
reviewed_at: 2026-12-10T10:39:05Z
---

## Summary

Stack: React (`apps/web/package.json`). The entity picker now shows where an entity is already linked ("Linked to Light in Kitchen" / "a device on Ground floor"), asks before reusing a linked entity, and offers "Move link" (new `moveDeviceEntity` action, one undo step) for links on the same floor. `linkedElsewhere` changes from a `Set` of entity ids to a `Map` of entity id -> floor name across the editor. The picker also gets a Refresh button and shows entity refresh errors. Three dev launch configs are added to `.claude/launch.json`. `tsc --noEmit` passes for `apps/web`; `devices.test.ts` and `src/ha` tests pass (67/67). The previous review file is removed from the index as part of the new cycle. Re-review (2026-12-10T10:39:05Z): the picker's link decision now lives in a pure, tested `linkStep()` (`src/ha/linking.ts`), the confirm prompt takes focus and closes on Escape, and the formatting nits are gone; the hard-coded paths in `.claude/launch.json` are unchanged.

## Findings

### Critical (0)

### High (0)

### Medium (2)
- **.claude/launch.json:89** — The new `app-api` and `app-web` configs hard-code `cd /Users/brainxtechnologies/testing_projects/FloorPlan_to_3D_House_POC`, a single developer's home path that also points at the main checkout rather than the current worktree. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Re-review: unchanged. Lines 89 and 99 still `cd` into the main checkout under one developer's home path. Every existing entry in this file runs relative to the repo (`pnpm --filter ...`). On any other machine these two configs fail, and from a worktree they silently start the main checkout's code instead of the branch under test. Use the same relative form as `levels-web`, or keep these configs out of the committed file.
- **apps/web/src/ha/EntityPicker.tsx:296** — The "already linked" prompt uses `role="alertdialog"` but focus stays in the input and the prompt is not in a live region, so keyboard and screen reader users get no announcement and must tab to find "Move link"; Escape does not cancel it. *(accessibility)*
  - status: fixed
  - dev_reasoning: N/A
  - ai_reasoning: Fixed. A `useEffect` on `confirm` now focuses the dialog's first button (`confirmRef` -> "Move link" or "Link here too") when the prompt opens, and the dialog's `onKeyDown` handles Escape as Cancel (with `stopPropagation` so the editor does not also react).

### Low (2)
- **apps/web/src/ha/EntityPicker.tsx:144** — The new confirm / "Move link" flow has no component test; only the reducer (`moveDeviceEntity`) is covered. *(test-coverage)*
  - status: fixed
  - dev_reasoning: N/A
  - ai_reasoning: Fixed. The branching moved into the pure `linkStep()` in `apps/web/src/ha/linking.ts`, which `choose()` now calls for both picked and typed ids. `linking.test.ts` covers same entity (none), free entity (link), same floor with move (ask, move), other floor and no `onMove` (ask, link here too). Only the thin button wiring stays untested, which is acceptable.
- **apps/web/src/ha/AutoLinkButton.tsx:26** — The new ternary is formatted unlike the rest of the file (`() => (list` with a hanging `? ... : ...`), and `.claude/launch.json` loses its trailing newline. *(style)*
  - status: fixed
  - dev_reasoning: N/A
  - ai_reasoning: Fixed. The memo is now a block body with an early `if (!list) return ...`, matching the file's style, and `.claude/launch.json` ends with a newline again.

## Reviewed files
- .claude/launch.json
- .code-reviews/brainx-review.md (deleted previous review, not reviewed)
- apps/web/src/editor/PlanEditor.tsx
- apps/web/src/editor/PropertiesPanel.tsx
- apps/web/src/editor/devices.test.ts
- apps/web/src/editor/devices.ts
- apps/web/src/editor/model.ts
- apps/web/src/editor/panelDevices.tsx
- apps/web/src/editor/panelTools.tsx
- apps/web/src/ha/AutoLinkButton.tsx
- apps/web/src/ha/EntityPicker.tsx
- apps/web/src/ha/ha.css
- apps/web/src/ha/index.ts
- apps/web/src/ha/linking.test.ts
- apps/web/src/ha/linking.ts
- apps/web/src/projects/ProjectWorkspace.tsx
