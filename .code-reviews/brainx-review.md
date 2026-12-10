---
diff_hash: ae05a3d04b5a54453f7c44b7db006279dce603db32333a06a16acd812a914643
reviewed_at: 2026-12-10T15:26:52Z
stack: React
---

## Summary

Stack: React (apps/web, `react` in dependencies; no NestJS marker in this package). Scope: all staged changes (no unstaged changes). Fresh review: the review file on `dev` belonged to e7c293b and was replaced.

Redesign of the Projects (home) and Home Assistant connect screens, light theme only, on shared tokens.
- Tokens: new `--fp-text-3xl`, `--fp-space-8`, `--fp-control-height-lg` (44 px), `--fp-header-height`, `--fp-page-width`, `--fp-page-width-wide`.
- Header (shared with the editor): quiet text nav with a blueline underline on the current page, server status as a pill (dot only under 560 px, text kept for screen readers), brand name visually hidden under 420 px only when "All projects" is shown. Header grows from 48 to 56 px.
- Projects: shared `.page` / `.page-head` layout; create form in a sheet with a visible label (aria-label "New project name" kept, so the accessible name still contains the visible label); readable neutral disabled state; list as one ruled sheet, each row a stretched link with a small building-section glyph (one slab per floor, max 4); Delete stays a separate button above the link, still calls `window.confirm` before deleting; empty state with the glyph.
- Home Assistant: same page layout; connection wire with a state tag (text plus colour), facts as ruled rows, 44 px inputs and sign-in method halves, numbered setup steps with a filled mark when done, copy block with the button under the code. Selectors raised to `.segmented.ha-method` because `styles.css` and `ha.css` have equal specificity and load order is not guaranteed.

Checked: labels and aria used by tests are unchanged; web tests 239 passed; typecheck clean; lint clean apart from the existing warning in `apps/web/src/editor/keys.ts`; prettier clean. In the browser (1280 and 375 wide): no horizontal scroll, keyboard focus ring visible on rows (via `:has(:focus-visible)`) and on Delete, hit-testing puts Delete above the row link, Delete still asks before deleting. The disconnected form was checked with a scratch Vite config that stubs the vault status (no change to Home Assistant). Note: the row focus ring relies on `:has()` (supported by current Chrome, Safari, Firefox).

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (0)

## Reviewed files
- apps/web/src/App.tsx
- apps/web/src/ha/ConnectPage.tsx
- apps/web/src/ha/ha.css
- apps/web/src/projects/ProjectList.tsx
- apps/web/src/styles.css
- apps/web/src/styles/tokens.css
