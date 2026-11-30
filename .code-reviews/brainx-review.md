---
diff_hash: da7090f8485d67366c5797eb0193f2ce3f73b16815f4e5fefb5365e9c4fc9921
reviewed_at: 2026-11-30T09:13:47Z
---

## Summary

Aligns the editor's fallback tokens with m1-app: font family renamed to `'Archivo Variable'` (in `editor.css` and the `colors.ts` fallback), new `--fp-color-accent-hover` and `--fp-color-on-primary` tokens, primary button text now uses `--fp-color-on-primary`, a comment warns that runtime-read colours must stay hex/rgb for Konva and Three.js, and the Google Fonts `<link>` is removed from the dev sandbox page. The staged deletion of the previous `brainx-review.md` is replaced by this file.

Stack: React (`apps/web/package.json`, Vite, react-konva). No security-relevant changes; removing the Google Fonts request drops the only external request the sandbox made. Tests and typecheck were not run as part of this review. `diff_hash` is the staged diff excluding `.code-reviews/`, matching the previous review's convention.

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **apps/web/src/editor/editor.css:53** — `--fp-font-sans` now names `'Archivo Variable'`, but nothing on this branch loads that font: the Google Fonts link was removed from `dev/index.html`, and there is no `@fontsource-variable/archivo` dependency in `apps/web/package.json` or `@font-face`/import in `styles.css` or `dev/main.tsx`. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The editor sandbox (and the web app on this branch) silently falls back to `system-ui`, so the light-theme design is no longer rendered in its intended typeface, and Konva text measured via `colors.ts` `font` uses the fallback too. If m1-app provides the font via `@fontsource-variable/archivo`, either add that dependency and import it in `dev/main.tsx`, or keep a loader in the sandbox until the merge; otherwise state in a comment that the font is supplied by the host app.

### Low (1)
- **apps/web/src/editor/editor.css:34** — `--fp-color-accent-hover` is added but not used anywhere in `apps/`. *(maintainability)*
  - status: ignored
  - dev_reasoning: Kept on purpose: the :where(:root) block mirrors m1-app's tokens.css in full so the two stay easy to diff and no token is missing if the editor needs it later. The block now says so in its comment.
  - ai_reasoning: Harmless as a mirrored default of m1-app's `tokens.css`, but it is dead in this module. Either use it (e.g. for an accent button hover) or drop it until the editor needs it; if it is kept intentionally for parity with m1-app, a skip with that reason is reasonable.

## Reviewed files
- .code-reviews/brainx-review.md (deleted, replaced by this file)
- apps/web/src/editor/colors.ts
- apps/web/src/editor/dev/index.html
- apps/web/src/editor/editor.css
