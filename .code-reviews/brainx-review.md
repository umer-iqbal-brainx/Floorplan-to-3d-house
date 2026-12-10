---
diff_hash: 9e4e5c2fadb008c9620e19081f036f6b049eb83927c630b7e76b621025220ad3
reviewed_at: 2026-12-10T14:17:10Z
---

## Summary

Stack: NestJS (apps/api, `@nestjs/core`) detection module, plus the prompt doc. Scope: all changes (staged with `git add -A`; the local `.claude/launch.json` change was set aside first so it is not part of this commit). Fresh review: no review file was present on `dev`.

The AI floor plan reading now also finds open areas: gardens, open spaces and porches.
- Prompt (`docs/ai-extraction-prompt.md`, mirrored in `prompt.ts`): a new "Open areas" section lists the labels for each kind, asks for the outline as drawn, says never to add walls for fences, railings or paving edges, and asks whether a porch is covered. Pass 2 is told to keep open areas and never add walls around them.
- Output schema: rooms get `kind` (`room`, `garden`, `open_space`, `porch`) and `covered` (boolean or null).
- Raw parse: both fields default (`room`, `null`), so answers from before this change still parse as walled rooms.
- Mapping: a non-`room` kind becomes `openKind`; `covered: true` is kept only for a porch (the plan schema allows a cover only on a porch), so the draft always passes `PlanDocSchema`.

Checks run: `pnpm test` (all packages; api 111 passed, including new open-area mapping and prompt tests and the doc-vs-code drift test), `pnpm typecheck` clean, `pnpm lint` clean apart from the existing warning in `apps/web/src/editor/keys.ts`.

Checked and found fine: the editor keeps open areas on wall edits (`withRooms` leaves rooms with `openKind` alone), so AI open areas are not dropped when the draft loads; devices in an open area still get a room through `roomAt`. Not verified: a real Claude run on a plan with a garden or porch (prompt quality is untested end to end).

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (0)

## Reviewed files
- apps/api/src/detection/postprocess.ts
- apps/api/src/detection/prompt.ts
- apps/api/src/detection/raw-schema.ts
- apps/api/src/detection/to-plan-doc.ts
- apps/api/src/detection/types.ts
- apps/api/test/detection.mapping.test.ts
- apps/api/test/detection.postprocess.test.ts
- docs/ai-extraction-prompt.md
