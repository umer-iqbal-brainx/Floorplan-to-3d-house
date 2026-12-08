---
diff_hash: bd7aba7e83e3f2065fad2f85e1e2787d1c68852b4ab0a2496d8e6b7afd8cdcf3
reviewed_at: 2026-12-08T14:06:25Z
---

## Summary

Stack: React (apps/web, React 19 + TypeScript + Vitest).

Home Assistant connection hardening:
- `HaClient.boot` strips a stale `auth_callback` login code from the URL when no login is in progress.
- `connectWithToken` now returns a boolean, and `ConnectPage` keeps the pasted token when the connect fails.
- A new `mixedContent` guard reports `https-to-http` up front for both token connect and OAuth login, instead of a misleading "cannot reach".
- A vault warning now survives a reconnect, because `lastConnected` carries it too.
- `test()` no longer overwrites the status when a drop, reconnect or new connect happens while it awaits.
- `PushPanel` disables Push and shows a loading note until the dashboard list arrives (so it never silently falls back to Overview), and adds a "Try again" button for list errors.
- `upsertFloor3dCard` returns the view index as `viewPath` when the view has no `path`, which matches HA's URL for such views.

Tests were added for the client (stale callback cleanup, https-to-http) and for the lovelace index path. `npx vitest run src/ha`: 4 files, 23 tests passed.

The staged deletion of the previous `.code-reviews/brainx-review.md` was not reviewed as code.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (1)
- **apps/web/src/ha/PushPanel.tsx:177**: While the dashboard list is loading (`waitingForList`), the select still shows `effective`, which is "Overview (default)" because `selected` is undefined until the list arrives. A remembered non-default choice therefore briefly looks like it has fallen back to Overview, which is the very impression the new comment at line 95 says to avoid. Push is correctly disabled, so nothing is sent to the wrong dashboard. *(consistency / UX)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Purely visual; no wrong push can happen. A fix would be to keep `choice` as the select value while `waitingForList` (for example with a placeholder option for it), or to disable the select during loading. The "Loading your dashboards..." note partly covers this.

## Reviewed files
- apps/web/src/ha/ConnectPage.tsx
- apps/web/src/ha/PushPanel.tsx
- apps/web/src/ha/client.test.ts
- apps/web/src/ha/client.ts
- apps/web/src/ha/lovelace.test.ts
- apps/web/src/ha/lovelace.ts
- .code-reviews/brainx-review.md (staged deletion of the previous review; skipped)
