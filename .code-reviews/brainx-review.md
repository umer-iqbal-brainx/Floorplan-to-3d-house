---
diff_hash: e51605bb63c5c29a41da84c4ad317c846046dc368862c9d2caa02543c7ea0edc
reviewed_at: 2026-12-10T15:49:35Z
---

## Summary

Stack: React (apps/web; the repo root package.json has no stack marker, so the stack was taken from apps/web/package.json).

Visual redesign of the Projects list and Home Assistant Connect screens. A shared `.page` / `.page-head` layout replaces the per-screen `.project-list` and `.ha-page-head` rules. Project rows are now stretched-link cards with a floor "section glyph", and the create form gets a visible label and 44px controls. The HA link figure stays horizontal on mobile, the state tag becomes a pill, setup steps get numbered counters, and the sign-in method becomes a two-column segmented control. New tokens: `--fp-text-3xl`, `--fp-space-8`, `--fp-control-height-lg`, `--fp-header-height`, `--fp-page-width(-wide)`. On narrow phones the header now hides the health text and brand name visually but keeps them for screen readers.

The staged app changes are identical to commit 99f645a (branch `ui/projects-ha-redesign`, already merged into `dev`). That commit's ledger line and record file are staged too. Committing this to `security/ha-token-review` would put a UI redesign on a security branch and add a ledger entry for a SHA that is not in this branch's history. That is not a code defect, but check it is intended (a merge or cherry-pick of 99f645a would keep history accurate).

I checked that every referenced token exists in tokens.css, that the removed `.ha-page-head` / `.project-list` rules have no other users, and that `aria-current`, `data-done`, `.segmented` and `.field` hooks are present in the TSX. Focus visibility is preserved: the row gets an inset ring through `:has(.project-name:focus-visible)`, and Delete sits above the stretched link. No correctness or security problems found.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (2)
- **apps/web/src/styles.css:221** — `.brand` (line 221) and `.projects .project-delete` (line 476) hardcode `min-height: 44px` even though this same diff adds `--fp-control-height-lg: 44px` for touch-sized controls and uses it elsewhere (`.create-project .input`, `.ha-actions .btn`). *(consistency)*
  - status: skipped
  - dev_reasoning: Pre-existing on dev (6e58816, the redesign merge); this merge only brings it into the security branch. Left for the redesign owner as a follow-up.
  - ai_reasoning: Use `var(--fp-control-height-lg)` so the touch-target size lives in one token. Older `44px` literals elsewhere in styles.css were not part of this diff and are not flagged.
- **apps/web/src/projects/ProjectList.tsx:112** — The input now has a visible `<label htmlFor="new-project-name">New project</label>` but keeps `aria-label="New project name"`, which overrides the label as the accessible name. *(accessibility)*
  - status: skipped
  - dev_reasoning: Pre-existing on dev (6e58816, the redesign merge); this merge only brings it into the security branch. Left for the redesign owner as a follow-up.
  - ai_reasoning: Not broken: the name still contains the visible text, so WCAG 2.5.3 passes. But there are now two sources for the name, and they can drift apart. Drop the `aria-label` and let the visible label name the field.

## Reviewed files
- .code-reviews/ledger.jsonl (pipeline-owned; skimmed only, see summary)
- .code-reviews/records/99f645a5f41259f3f2b0f0579579358346badbc8.md (pipeline-owned; skimmed only)
- apps/web/src/App.tsx
- apps/web/src/ha/ConnectPage.tsx
- apps/web/src/ha/ha.css
- apps/web/src/projects/ProjectList.tsx
- apps/web/src/styles.css
- apps/web/src/styles/tokens.css
