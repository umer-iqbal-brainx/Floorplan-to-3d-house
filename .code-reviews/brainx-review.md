---
diff_hash: 5af453747f03b042336ea0dd825feca8da3b2da8fd6ab91752dd084a47212c08
reviewed_at: 2026-12-10T11:15:36Z
---

## Summary

Stack: React (`apps/web/package.json`). The entity picker's Refresh button gets an icon that spins while loading and briefly reads "Updated" after a successful refresh. Entities linked to another device now sort to the bottom of each group, and their "Linked to ..." tag moves to its own line with a link icon. The "already linked" prompt now shows the entity's friendly name instead of its id. The previous review file is removed from the index as part of the new cycle. Scope: all changes (staged with `git add -A`).

## Findings

### Critical (0)

### High (0)

### Medium (2)
- **apps/web/src/ha/EntityPicker.tsx:97** — "Updated" can stay on the Refresh button indefinitely after a failed refresh *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `refreshed` is only cleared by the 2s timer. If a new load starts within those 2s (for example the automatic `refreshEntities()` that `client.ts` runs on the connection's `ready` event after a reconnect), the effect cleanup clears the timer. If that load then fails, the effect returns early on `entities.error` without resetting `refreshed`, so the button keeps saying "Updated" after a refresh that failed, until another refresh succeeds. Fix: call `setRefreshed(false)` in the `entities.loading` branch (or before the `entities.error` early return).
- **apps/web/src/ha/EntityPicker.tsx:94** — "Updated" also flashes after refreshes the user did not ask for *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The effect watches `entities.loading`, which is shared client state. `client.ts` also refreshes entities on connect (line 324) and on every reconnect `ready` (line 305), so every mounted picker shows "Updated" after those, and a picker that mounts during the initial load shows it too. The comment says it confirms "a refresh that worked", which reads as the user's click. If the intent is click feedback only, set `refreshing.current = true` in the button's `onClick` instead of on any `loading` transition.

### Low (0)

## Reviewed files
- .code-reviews/brainx-review.md (deleted, previous review cycle; not reviewed)
- apps/web/src/ha/EntityPicker.tsx
- apps/web/src/ha/ha.css
