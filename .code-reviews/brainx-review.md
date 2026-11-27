---
diff_hash: 038d1a3a3c69ae6263f6c1a9a61e1dcafd1d153be13a8ca13ecc4b22fa05eb5d
reviewed_at: 2026-11-27T13:48:27Z
---

## Summary

Adds a second backend to `extract.ts`. `CLAUDE_BACKEND=bridge` sends pass 1 and pass 2 to a local claude-bridge at `CLAUDE_BRIDGE_URL/api/chat` through `callBridge`. Without it, runs keep using the Anthropic API through `callClaude`. `CallRecord` gains a `backend` field, and `usage` can now be `null`, since the bridge reports no token usage. The console logs in `extract.ts` and the `CallFile` type in `score.ts` now handle the missing usage. `.env.example` documents the new variables.

No stack marker matched: this is a plain TypeScript + vitest spike with no React, Express or Nest, so this was a generic review. `npm run typecheck` and `npm test` (20/20) pass. No test covers `callBridge`. The staged deletion of the previous `.code-reviews/brainx-review.md` belongs to the review workflow.

## Findings

### Critical (0)

### High (1)
- **spikes/claude-extraction/src/extract.ts:138**: The bridge `fetch` uses Node's built-in undici client, which by default allows 300 s for response headers and 300 s for the body. The request asks the bridge for `timeoutMs: 1_800_000` (30 min), and the bridge sends no response until the run finishes. Any high-effort Opus pass that takes more than about 5 minutes (likely for pass 2 with two images) therefore fails on the client side with `TypeError: fetch failed` (`UND_ERR_HEADERS_TIMEOUT`). The error is not caught, so the process crashes, no `pass1.json`/`pass2.json` is written, and the bridge keeps spending plan quota on a result nobody receives. Fix: pass an undici `Agent` with `headersTimeout`/`bodyTimeout` set at or above the bridge timeout (via the `dispatcher` option), and catch network errors so they produce a `CallRecord` like HTTP errors do. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Node's default undici timeouts are lower than the 30-minute bridge timeout the request asks for, and a request/response bridge sends headers only once the run is done.

### Medium (1)
- **spikes/claude-extraction/src/extract.ts:140**: The request sets `fallbackModel: "sonnet"`, but the record always says `fallback_ran: false` and `model: "opus (bridge alias)"`. When the bridge falls back to Sonnet because Opus is busy, the result is saved and scored as Opus with no flag. `score.ts` reports a `fallback` column so that results served by another model can be spotted, so a silent swap skews the spike's accuracy numbers. Fix: drop `fallbackModel` so a busy Opus fails visibly, or read the serving model from the bridge response (if it returns one) and set `fallback_ran` from it. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The `body` type read from the bridge has no model field, so a fallback cannot be detected with the current code.

### Low (1)
- **spikes/claude-extraction/src/extract.ts:148**: For the bridge path, the code fills in `stop_reason: "end_turn"` (and `"no_json"`), although the doc comment above it says the bridge reports no stop_reason. Saved `pass*.json` files then look like a real API stop reason. On the `no_json` path, `parse_error` is `null`, so the record does not say why there is no extraction. Consider a value that cannot be mistaken for an API stop reason, such as `"bridge_ok"`, or `null`, and set `parse_error` when the response has no `json`. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: This mixes made-up values with real API values in the same field, but nothing reads `stop_reason` from the saved files today.

## Reviewed files
- spikes/claude-extraction/.env.example
- spikes/claude-extraction/src/extract.ts
- spikes/claude-extraction/src/score.ts
- .code-reviews/brainx-review.md (staged deletion of the previous review, review workflow file, not reviewed)
