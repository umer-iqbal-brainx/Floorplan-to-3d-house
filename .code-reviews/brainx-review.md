---
diff_hash: d677fe64c4ea29931ff128c77e7c88a007602b94063c57664d8efc6d1d3c7a7a
reviewed_at: 2026-12-09T13:06:45Z
---

## Summary

Hardens the claude-bridge backend for long AI reads. `BridgeClaudeClient` now sends requests through the `undici` package's `fetch` with its own `Agent` (headers/body timeouts set to the call timeout plus 60 s, so Node's default 300 s headers timeout no longer cuts off high-effort reads), caps the timeout at the bridge's 30-minute limit (`BRIDGE_MAX_TIMEOUT_MS`), waits 30 s past that limit so the bridge's own 504 arrives first, and maps bridge error codes (401, 403, 504, others with a truncated detail) to clear `ExtractionError`s via `bridgeError`. Adds `undici` as an API dependency, a stand-in-server test suite for the bridge client, and env-example notes about the bridge's timeout and localhost-only access. Stack: NestJS (`apps/api`). Scope: all changes (staged with `git add -A`). `vitest run test/detection.bridge.test.ts` (5 tests) and `tsc --noEmit` pass. The secret is never echoed in error messages (covered by a test). `undici@8.13.1` was already in the lockfile; Node 24 (repo engines and Dockerfile) satisfies it.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (2)
- **apps/api/src/detection/claude.client.ts:193** — The JSDoc that describes `BridgeClaudeClient` ("Local claude-bridge (`POST /api/chat`)...") is now separated from the class by the new `BRIDGE_MAX_TIMEOUT_MS` and `bridgeError` declarations, leaving two back-to-back doc blocks above the constant; the class has no doc and editors show only the second block for the constant. *(maintainability)*
  - status: resolved
  - dev_reasoning: Fixed as suggested.
  - ai_reasoning: Move the class comment down so it sits directly above `export class BridgeClaudeClient`, and keep only the 30-minute note above the constant.
- **apps/api/src/detection/claude.client.ts:210** — The 403 message tells the user to "Call it at 127.0.0.1", but the Docker setup reaches the bridge at `host.docker.internal`, where that advice cannot work; `infra/.env.example` (added in this same diff) says the fix there is turning on "Share on network" and setting a secret. *(correctness)*
  - status: resolved
  - dev_reasoning: Fixed as suggested.
  - ai_reasoning: Mention both options in the message, for example "...(403). Call it at 127.0.0.1, or turn on Share on network in the bridge and set CLAUDE_BRIDGE_SECRET."

## Reviewed files
- .code-reviews/brainx-review.md (deleted previous review file; not reviewed)
- apps/api/.env.example
- apps/api/package.json
- apps/api/src/detection/claude.client.ts
- apps/api/test/detection.bridge.test.ts
- infra/.env.example
- pnpm-lock.yaml (dependency change only: adds `undici` 8.13.1 to the api importer)
