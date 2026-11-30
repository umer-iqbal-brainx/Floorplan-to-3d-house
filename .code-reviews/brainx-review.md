---
diff_hash: 27000a0f3fe543263d1532a46a8a1c32f1e47afbf38a9f520898096885ce469b
reviewed_at: 2026-11-30T09:02:22Z
---

## Summary

Web UI redesign (light theme). New design tokens in `styles/tokens.css` imported by a reworked `styles.css`; Archivo loaded from Google Fonts in `index.html`. App header gets a brand mark, an "All projects" link and a `role="status"` health label. Project list gets a heading, empty state, `Intl.DateTimeFormat` dates and accessible delete labels. The workspace sidebar is split into sections: the floor switcher becomes a `SectionStack` (building-section style slabs with level marks, helpers in `sectionLevels.ts` with unit tests), the plan upload becomes a drag-and-drop zone sharing one `uploadFile` path with the file input, and the 3D toolbar uses a segmented control. The roof type change now sends a partial `roof` patch, which `useProject.updateProject` merges with the latest roof before sending, so the API still receives a full `RoofSchema`.

Stack: monorepo with no root marker; only `apps/web` changed, so `react.md` was applied. The previous `brainx-review.md` belonged to the already committed M1-A change (c8fed40) and is staged for deletion, so this was handled as a fresh review. No API changes in this diff, so no cross-app contract risk. Not raised on purpose: hash routing and no Redux (existing project choices); the `!important` in the reduced-motion block (standard, justified).

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (3)
- **apps/web/src/projects/ProjectWorkspace.tsx:240** — `onDragLeave` clears `dragOver` whenever the pointer moves over a child of the drop zone (the thumbnail `img`, the `span`s), because `dragleave` fires on the label as the pointer enters a child. The highlight flickers off while a file is still being dragged over the zone. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Ignore leaves into descendants, e.g. `onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false); }}`. Cosmetic only; drop still works.
- **apps/web/index.html:12** — The UI font is fetched from `fonts.googleapis.com` / `fonts.gstatic.com`. The app is meant to run locally in Docker; every page load sends the user's IP to Google, and offline or firewalled setups fall back to the system font. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Self-host Archivo (e.g. `@fontsource-variable/archivo` or a woff2 in `public/`) and drop the external links. Fallback stack is already in `--fp-font-sans`, so nothing breaks today.
- **apps/web/src/styles.css:107** — `.btn-accent:hover` uses a hardcoded `#a3360a`, and `#fff` is hardcoded for on-primary/on-accent text (lines 93, 103, 667), while every other color in the file comes from `tokens.css` (which already has `--fp-color-primary-hover` for the primary button). *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Add `--fp-color-accent-hover` and an `--fp-color-on-primary` (white) token in `tokens.css` and use them here.

## Reviewed files
- .code-reviews/brainx-review.md (deletion of previous review; not reviewed)
- apps/web/index.html
- apps/web/src/App.tsx
- apps/web/src/projects/ProjectList.tsx
- apps/web/src/projects/ProjectWorkspace.tsx
- apps/web/src/projects/SectionStack.tsx
- apps/web/src/projects/sectionLevels.test.ts
- apps/web/src/projects/sectionLevels.ts
- apps/web/src/styles.css
- apps/web/src/styles/tokens.css
