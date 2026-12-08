---
diff_hash: 919846590a35b47982c4c394ac663749ed53dc8a0a78eecc0f83089b9b129a02
reviewed_at: 2026-12-08T11:26:01Z
---

## Summary

M3-B Home Assistant connect and one-click push. The API gets an `ha` module: a single-row `ha_connection` vault (migration + entity), AES-256-GCM encryption with the HA URL as AAD (`vault.crypto.ts`), `HA_TOKEN_KEY` / `HA_VAULT_HOSTS` config, and a `SameOriginGuard` (allowed Host/Origin hostnames, `X-Floorplan-Client` header, `Sec-Fetch-Site`). `plan-schema` adds the shared vault schemas (`HaUrlSchema`, `HaCredentialsSchema`). The web app adds `home-assistant-js-websocket` 9.8.1 (pinned), a shared `HaClient` (token or HA login with PKCE, reconnect, revoke on disconnect), the `#/ha` connect page, a real searchable `EntityPicker` replacing the stand-in, and a sidebar `PushPanel` that checks the integration, exports the GLB, uploads it and adds or replaces the floor3d-card (`lovelace.ts`, `push.ts`). Docs, env examples and docker-compose updated; unit and Testcontainers e2e tests cover the vault, the guard and the push flow.

Stack: no marker at the monorepo root; `apps/api` is NestJS (nestjs.md criteria), `apps/web` is React (react.md criteria), packages reviewed with the general criteria. Frontend and backend are in the same repo and the vault contract is shared through `plan-schema`, so web and API agree on it. Security looks careful: the credential never appears in logs, error bodies or the status route; the validation errors do not echo values; the guard holds up behind both the Vite proxy (keeps Host) and nginx (`proxy_set_header Host $host`). The app having no login while it hands out an admin HA token is a known, documented risk (docs/ha-connect.md, Security), not raised as a finding. The existing `brainx-review.md` belonged to the committed diff 35f295b, so this is a fresh review that replaces it.

## Findings

### Critical (0)

### High (1)
- **apps/web/src/ha/EntityPicker.tsx:110** — Pressing Enter in a picker that already has a linked entity silently relinks the device to the first entity in the list. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Focus opens the list (`onFocus` sets `open`), `active` starts at 0 and is never set to the current value, and `query` is null until the user types. So `choice && query === null` is true and `pick(flat[0])` runs. Example: a light linked to `light.porch`; the user tabs into the field and presses Enter, and the link changes to the alphabetically first light (`Kitchen light`). The only sign is the hint text. Fix: when `query === null`, keep the current value on Enter (just close the list), or start `active` at the index of `value` in `flat`.

### Medium (0)

### Low (2)
- **apps/web/src/ha/client.ts:86** — `connectWithToken` (and `finishLogin`) call `persist()` even when `open()` returned early because a newer connect, resume or disconnect superseded it, so a superseded credential can still be written to the vault. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `open()` returns without throwing on a generation mismatch, and `persist()` only checks the generation in its `catch`. A disconnect or new connect that lands while the old one is checking the integration can be followed by the old token being saved. The UI makes this race hard to hit (buttons are disabled while connecting), so Low. Fix: check `gen !== this.generation` before `this.store.save` in `persist`.
- **docs/ha-connect.md:66** — The "Link devices" table lists only light/door/cover/sensor and says light is `light.*`, but `DEVICE_KIND_DOMAINS` also covers fan, ac, tv, switch and maps light to `light`, `switch`, `input_boolean`. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Docs are out of step with `packages/plan-schema/src/model.ts:120`, which the picker uses. Generate the table from that map or add the missing rows.

## Reviewed files
- .claude/launch.json
- .code-reviews/ledger.jsonl (hook-owned, skipped)
- .code-reviews/records/fc7bf4e8d00392511c9eb6a8fe8a5a69eacd7ac5.md (hook-owned, skipped)
- apps/api/.env.example
- apps/api/src/app.module.ts
- apps/api/src/config.ts
- apps/api/src/database/database.module.ts
- apps/api/src/database/migrations/1765000000000-ha-connection.ts
- apps/api/src/ha/ha-connection.entity.ts
- apps/api/src/ha/ha.controller.ts
- apps/api/src/ha/ha.module.ts
- apps/api/src/ha/ha.service.ts
- apps/api/src/ha/same-origin.guard.ts
- apps/api/src/ha/vault.crypto.ts
- apps/api/test/ha-vault.crypto.test.ts
- apps/api/test/ha-vault.e2e.test.ts
- apps/web/package.json
- apps/web/src/App.tsx
- apps/web/src/ha/ConnectPage.tsx
- apps/web/src/ha/EntityPicker.tsx
- apps/web/src/ha/PushPanel.tsx
- apps/web/src/ha/client.ts
- apps/web/src/ha/entities.test.ts
- apps/web/src/ha/entities.ts
- apps/web/src/ha/errors.ts
- apps/web/src/ha/ha.css
- apps/web/src/ha/index.ts
- apps/web/src/ha/lovelace.test.ts
- apps/web/src/ha/lovelace.ts
- apps/web/src/ha/push.test.ts
- apps/web/src/ha/push.ts
- apps/web/src/ha/useHa.ts
- apps/web/src/ha/vault.ts
- apps/web/src/projects/ProjectWorkspace.tsx
- apps/web/src/useHashRoute.test.ts
- apps/web/src/useHashRoute.ts
- docs/ha-connect.md
- docs/ha-package.md
- infra/.env.example
- infra/docker-compose.yml
- packages/plan-schema/src/ha.ts
- packages/plan-schema/src/index.ts
- packages/plan-schema/test/ha.test.ts
- pnpm-lock.yaml (dependency change only: home-assistant-js-websocket 9.8.1, no transitive deps)
