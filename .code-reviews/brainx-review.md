---
diff_hash: 6725def3addb0892fcb58a02de1058fb5efbaea19842ac7e4a67a085cb7ef3ab
reviewed_at: 2026-11-27T12:39:34Z
---

## Summary

Text-only changes. `docs/spikes/ha-push.md` replaces the open item about entity bindings with a note that the card contract is verified in Spike A (commit `a61bf01` on `claude/m0-ha-card-cd54b9`) and adds a note that HA in Docker is now bound to `127.0.0.1:8123`. `spikes/ha-push/src/main.ts` updates a comment from "Draft keys" to "Keys verified in Spike A ... commit a61bf01". No code behavior changes.

Stack: no marker matched at the repo root (monorepo with `ha/` Python integration and `spikes/ha-push` Vite + TypeScript page, no React/NestJS/Express). Generic review applied.

Checked the claims against the repo: commit `a61bf01` exists on `claude/m0-ha-card-cd54b9` and its `docs/spikes/floor3d-card.md` covers v.1.5.3, identity node transforms, one material per bound mesh, light `distance` in metres, and the door `side` / `direction` rules. `upsertFloor3dCard` in `lovelace.ts` passes the template's `entities` through on add/replace. The Vite server and CORS note use `localhost`. No em dashes, secrets, or client data.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (1)
- **docs/spikes/ha-push.md:104** — "since about 12:40 UTC" gives a time with no date, so the note loses meaning once the doc is read on another day. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Add the date in the internal format, for example "since 2026-11-27 about 12:40 UTC", or drop the time if it does not matter.

## Reviewed files
- docs/spikes/ha-push.md
- spikes/ha-push/src/main.ts
- .code-reviews/brainx-review.md (previous review file removal, not reviewed)
