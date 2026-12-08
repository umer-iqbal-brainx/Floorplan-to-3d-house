---
diff_hash: 83c9a73aca01436e6420cb899e6a7831a976e55d1c3b6829cac5045e116d5235
reviewed_at: 2026-12-08T17:18:38Z
---

## Summary

Adds M4 AI floor plan reading to the API: a `DetectionModule` (`/api/v1/detection`, `/api/v1/floors/:id/detect` POST/GET/DELETE) that runs an in-memory job per floor: resize the stored plan image with sharp, pass 1 extraction and an optional pass 2 review (with a red/blue overlay) through either the Anthropic API (`claude-opus-5-5`, streaming, structured outputs, adaptive thinking, refusal fallback) or a local claude-bridge, then zod shape check, geometry post-processing (endpoint merge, orthogonal snap, T-junction split, opening attach, scale from hints, y-flip) and mapping to `PlanDoc` with confidence/defaulted/dropped lists. New zod-validated env vars (`ANTHROPIC_API_KEY`, `CLAUDE_BRIDGE_URL`/`SECRET`, `AI_TIMEOUT_SECONDS`, `AI_REVIEW_PASS`) with `.env.example` entries, shared API types in `plan-schema`, unit tests for post-processing and mapping, and an e2e test with a fixture. Stack: NestJS (TypeORM, zod). The API key stays inside the client module and is not logged; errors shown to the user are mapped to safe messages; the draft is re-validated with `PlanDocSchema` before it is returned. `pnpm run typecheck` passes and the two detection unit test files pass (33 tests); the e2e test (testcontainers) was not run in this review. Two correctness gaps in the job runner, two low notes.

## Findings

### Critical (0)

### High (0)

### Medium (2)
- **apps/api/src/detection/detection.service.ts:98** — The "already running" check and `this.jobs.set` are separated by `await this.floorContext(floorId)` (two DB queries). Two POSTs that arrive close together (double click, a retry from the web proxy) both pass the check and both start a run; the second `jobs.set` replaces the first entry, so the first run keeps going with an `AbortController` nobody holds: DELETE cannot cancel it, shutdown does not abort it, and it bills a second set of Claude calls (each up to 64k output tokens at high effort). Fix: reserve the slot before the await (set the entry first, or keep a `starting` set), and drop it if `floorContext` throws. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: A real but narrow race in a single-user app. The visible draft is still correct (the last run wins), so no data corruption, but it causes uncancellable duplicate paid calls, hence Medium.
- **apps/api/src/detection/detection.service.ts:177** — The pass 2 overlay is always sent as PNG with no size check, while `prepareImage` only keeps pass 1 under the 5 MB per-image API limit by falling back to JPEG when the PNG is over 4.5 MB. For exactly those large or photo-like plans (listing images, scans) the overlay PNG (same pixels plus lines, default PNG compression) is over the limit, the API answers 400, and the review pass is silently reduced to a warning on every such read. Fix: apply the same size cap in `drawReviewOverlay` (`image.ts:53`): encode as PNG, fall back to JPEG over `MAX_SENT_BYTES`, and return the media type with the buffer. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The failure is caught and the pass 1 draft is still returned with a warning, so nothing breaks, but the review pass (on by default, which Spike C found useful) never runs for the plans that need the JPEG path.

### Low (2)
- **apps/api/src/detection/detection.controller.ts:31** — `POST floors/:id/detect` spends money on the configured Anthropic key and has no guard, while the HA vault routes in this app already refuse unknown Host/Origin headers (`HA_VAULT_HOSTS`, DNS rebinding). The API listens on `0.0.0.0`, so any LAN host or a rebinding web page that learns a floor id (from `GET /api/v1/projects`) can trigger paid reads in a loop. Consider reusing the same host check on the detection routes, or documenting why it is not needed. *(security)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Consistent with the rest of the unauthenticated, single-user local API, so Low; the cost exposure is the reason to note it.
- **apps/api/src/detection/detection.controller.ts:19** — `@Controller()` with no path puts a `detection` route and `floors/:id/detect` routes in one controller, unlike every other controller here, which is named for its resource (`floors`, `projects`, `ha/connection`). Consider `@Controller('floors')` for the job routes and a small separate controller (or the existing health/info pattern) for `GET detection`. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Routing works as intended; this is structure only.

## Reviewed files
- apps/api/.env.example
- apps/api/package.json
- apps/api/src/app.module.ts
- apps/api/src/config.ts
- apps/api/src/detection/claude.client.ts
- apps/api/src/detection/cost.ts
- apps/api/src/detection/detection.controller.ts
- apps/api/src/detection/detection.module.ts
- apps/api/src/detection/detection.service.ts
- apps/api/src/detection/image.ts
- apps/api/src/detection/postprocess.ts
- apps/api/src/detection/prompt.ts (skimmed: prompt text)
- apps/api/src/detection/raw-schema.ts
- apps/api/src/detection/to-plan-doc.ts
- apps/api/src/detection/types.ts (skimmed: type declarations)
- apps/api/test/detection.e2e.test.ts (skimmed)
- apps/api/test/detection.mapping.test.ts (skimmed)
- apps/api/test/detection.postprocess.test.ts (skimmed)
- apps/api/test/fixtures/claude-two-rooms.json (skipped: fixture data)
- packages/plan-schema/src/api.ts
- pnpm-lock.yaml (skimmed: adds @anthropic-ai/sdk and sharp)
