---
diff_hash: 75088046f2a69f989486e88d5c1a9c296b4d449fe1f40da7432d7cccbf427f71
reviewed_at: 2026-12-08T17:11:54Z
---

## Summary

Adds the state layer for resizable, collapsible project-screen panes: `layoutState.ts` holds pure helpers (pane size limits, plan/3D split bounds by width, a fold toggle that never lets both main panes fold at once, WAI-ARIA splitter key mapping, and a parser that falls back to defaults for each field). `layoutStore.ts` adds a per-browser `useSyncExternalStore` store that saves to localStorage and keeps working when storage is missing or throws. Tests cover all of it. Stack: React (Vite, TypeScript). Nothing imports the new modules yet, so this diff changes no app behavior. The logic is correct: 14/14 tests pass and the layout files have no type errors. (Other `tsc` errors in `apps/web` come from workspace packages that haven't been built, not from this diff.) The two notes below are minor.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (2)
- **apps/web/src/layout/layoutStore.ts:38** — Every `set` runs `JSON.stringify` and a synchronous `localStorage.setItem`. A splitter drag that calls `set` on each pointermove would write to storage about 60 times a second. Consider keeping drag updates in memory and saving on pointerup, or throttling the save. *(efficiency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The payload is tiny, so the cost is small. It is still main-thread I/O on the hot drag path, and no caller exists yet, so it is cheap to settle the pattern now.
- **apps/web/src/layout/layoutStore.ts:59** — The shared store reads storage once and never listens for the `storage` event. With two tabs open, the tab with older in-memory state overwrites the other tab's saved layout on its next change, and neither tab picks up the other's changes until a reload. Subscribe to `window`'s `storage` event for `LAYOUT_STORAGE_KEY` and re-parse, or note that it is last write wins. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: This only affects remembered pane sizes across tabs. No data is at risk, so it is Low.

## Reviewed files
- apps/web/src/layout/layout.test.ts
- apps/web/src/layout/layoutState.ts
- apps/web/src/layout/layoutStore.ts
