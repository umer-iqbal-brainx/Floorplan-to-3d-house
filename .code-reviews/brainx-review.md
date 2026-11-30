---
diff_hash: 9e101221fa061d7e0dbeb74a73984f06f4b99f12478893d93c12c829f754a311
reviewed_at: 2026-11-30T09:22:31Z
---

## Summary

Test merge of `claude/m1-editor-b1a59d` into `m1-test`. It brings the real M1-B 2D plan editor (`apps/web/src/editor/`: reducer, undo history, wall/opening/stair/room/snap/scale helpers, Konva canvas, properties panel, toolbar, dev sandbox, tests) and replaces m1-app's `PlanEditorStub.tsx`. `index.ts` now exports the real `PlanEditor` plus the `Scale`, `Vec2` and `FloorRef` types. The merge also carries in the editor branch's review records and ledger lines under `.code-reviews/`.

Stack: React (`apps/web/package.json`, Vite, react-konva). The editor code itself was already reviewed commit by commit on its branch (records 06d7f66, 0b20d9e, 6199719, f42a56a), so this review focused on the merge: the contract with `ProjectWorkspace.tsx`, leftovers from the stub, and behaviour once the editor sits inside the full app. The `PlanEditorProps` contract matches the stub and the one call site (`floor`, `underlay`, `imageUrl`, `floors`, `onChange(plan, scale, offset)`). The previous review's open Medium (Archivo not loaded) no longer applies on this branch: `apps/web/src/main.tsx` imports `@fontsource-variable/archivo`, and `dev/main.tsx` states the sandbox uses the fallback. The editor's zero-specificity `:where(:root)` defaults lose to `tokens.css`, as intended. `tsc --noEmit` and `eslint src/editor` are clean, and `vitest run` passes (17 files, 98 tests). No security issues: no `dangerouslySetInnerHTML`, no secrets, no canvas export of the cross-origin plan image. The old `brainx-review.md` belonged to the already-committed f42a56a on the editor branch and is replaced by this fresh review. `diff_hash` is the staged diff excluding `.code-reviews/`, matching the previous reviews' convention.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (2)
- **apps/web/src/styles.css:679** — With `PlanEditorStub.tsx` deleted, the `.stub` and `.stub-image` rules (and their "until the real editor and viewer merge" comment) are no longer used anywhere in `apps/web/src`. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Both the editor and viewer stubs are now replaced on this branch, so the block is dead CSS with a stale comment. Remove lines 679 to 691 of `styles.css` as part of this merge.

- **apps/web/src/editor/keys.ts:117** — Editor shortcuts listen on `window`, so inside the full app they fire wherever focus is, not just in the plan pane. For example, after clicking a 3D-pane control such as the "All floors" button, pressing Backspace deletes the selected wall, and Ctrl+Z undoes plan edits. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: In the sandbox the editor was the only thing on the page; in `ProjectWorkspace` it shares the screen with the viewer, floor list and banners. Text inputs are already excluded (`isTextEntry`), and every edit can be undone, so the impact is low. Still, an edit made by accident is autosaved. Consider ignoring the event when `e.target` is a focusable element outside the editor root (for example, by passing the root ref and checking `root.contains(target) || target === document.body`).

## Reviewed files
- .code-reviews/brainx-review.md (replaced by this file)
- .code-reviews/ledger.jsonl (skimmed: merged-in ledger lines from the editor branch, owned by the post-commit hook)
- .code-reviews/records/06d7f66e07684c608fa89e9f6aa57f4bc805d176.md (skimmed: merged-in review record)
- .code-reviews/records/0b20d9e6eabc07a53c3a675f2e524356ee35fa53.md (skimmed: merged-in review record)
- .code-reviews/records/619971907800310d4735038dce2dffc579f64e8c.md (skimmed: merged-in review record)
- .code-reviews/records/f42a56a503ac61395c6abbc7c7d4300864467274.md (skimmed: merged-in review record)
- apps/web/src/editor/index.ts
- apps/web/src/editor/PlanEditorStub.tsx (deleted)
- apps/web/src/editor/PlanEditor.tsx
- apps/web/src/editor/keys.ts
- apps/web/src/editor/useImage.ts
- apps/web/src/editor/editor.css
- apps/web/src/editor/colors.ts
- apps/web/src/editor/dev/main.tsx
- apps/web/src/editor/dev/index.html
- apps/web/src/editor/EditorCanvas.tsx, PropertiesPanel.tsx, Toolbar.tsx, canvasDrafts.tsx, canvasShapes.tsx, fields.tsx, panelItems.tsx, panelLabels.ts, panelTools.tsx, icons.tsx, useCanvasPointer.ts, dev/SandboxApp.tsx (integration-checked; line-level review already done in the editor branch records)
- apps/web/src/editor/model.ts, history.ts, walls.ts, openings.ts, glyphs.ts, stairs.ts, rooms.ts, roomLabels.ts, snap.ts, scale.ts, view.ts, geom.ts (integration-checked; line-level review already done in the editor branch records)
- apps/web/src/editor/*.test.ts, testUtil.ts (run: all pass)
