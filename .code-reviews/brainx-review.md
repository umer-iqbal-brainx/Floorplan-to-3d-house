---
diff_hash: 272644f783eeea85630528d3a1bcac838c035b426f057863166d07f603dec145
reviewed_at: 2026-12-08T10:19:49Z
---

## Summary

Small docs/tooling change. `docs/ha-package.md` gets a record of the manual end-to-end check (HA 2026.11.3, light and door bindings) plus a note that the door tween froze in a hidden browser pane and was not re-checked in a visible tab. `.claude/launch.json` now starts the `m3-package-web` Vite server through `env` so `API_URL=http://127.0.0.1:43000` points the dev proxy at a non-default API port (`apps/web/vite.config.ts:4`). The previous review file deletion is part of the staged set (post-commit cleanup).

No stack marker matched at the repo root (pnpm monorepo, root `package.json` has no framework dependency) and no app source changed, so this was a generic review (correctness, security, consistency). No security concerns: the URL is loopback only and no secrets are added.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (1)
- **.claude/launch.json:22** — The web preview now hardcodes the API at `127.0.0.1:43000`, but no launch configuration starts the API on that port and nothing documents it. Anyone running `m3-package-web` without separately starting the API with `PORT=43000` gets the "API: unreachable" badge with no hint why. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Low impact since this is local dev tooling. Either add an `m3-package-api` launch entry that runs the API on port 43000, or note the expected API port next to this entry (e.g. in the README section that documents `API_URL`).

## Reviewed files
- .claude/launch.json
- docs/ha-package.md
- .code-reviews/brainx-review.md (deletion of the previous review file; not reviewed)
