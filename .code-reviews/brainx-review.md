---
diff_hash: c74ec4ac79c2ed78f28244851b651ec1401e963b26c72687cde8562c9b2a0b58
reviewed_at: 2026-11-30T09:07:15Z
---

## Summary

Stack: React (apps/web). Small token change in `apps/web/src/styles/tokens.css`: `--fp-plan-wall` and `--fp-plan-selection` switch from `var()` references to literal hex values (identical to `--fp-color-ink` #1a2733 and `--fp-color-primary` #0a6e8c, so no visual change), and a comment documents that runtime-read colours must stay plain hex/rgb. The staged deletion of the previous `.code-reviews/brainx-review.md` is pipeline housekeeping and replaced by this file. No correctness or security issues; one low-severity maintainability note.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (1)
- **apps/web/src/styles/tokens.css:12** — The new comment says the 3D viewer and 2D editor read these colours via `getComputedStyle`, but no code in `apps/web/src` calls `getComputedStyle`/`getPropertyValue` yet, and browsers do substitute `var()` references when computing a custom property's value, so the "never var() chains" rule is stricter than needed. The cost is that `--fp-plan-wall` and `--fp-plan-selection` now duplicate the ink/primary hex values and can silently drift if the palette changes. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The literal values match today, so nothing breaks. Fix by either rewording the comment to describe the intended (future) runtime readers and keeping the duplication on purpose, or by keeping `var()` for the two plan tokens and banning only `oklch()`/`color-mix()` (which stay unresolved in unregistered custom properties). If the duplication stays, the `/* = --fp-color-... */` notes are a reasonable guard.

## Reviewed files
- apps/web/src/styles/tokens.css
- .code-reviews/brainx-review.md (deleted; previous review file, skipped)
