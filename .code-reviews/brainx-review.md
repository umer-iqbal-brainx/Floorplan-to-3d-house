---
diff_hash: 5483b41602f305f3e020ab903f761584a69f821e015d115231aea7f2877ef1ef
reviewed_at: 2026-12-07T09:07:36Z
---

## Summary

M3-B Home Assistant connect and push. `apps/api` adds an `HaModule`: a single-row `ha_connection` table (new migration) holding the HA URL and an AES-256-GCM blob (`vault.crypto.ts`, key from the new optional `HA_TOKEN_KEY`, AAD bound to the HA URL), and `GET/PUT/DELETE /api/v1/ha/connection` plus `POST /api/v1/ha/connection/credentials`, all behind a `SameOriginGuard` (custom `X-Floorplan-Client` header plus `Sec-Fetch-Site` check). `packages/plan-schema` adds the shared zod schemas and types (`HaUrlSchema`, `HaCredentialsSchema`, vault DTOs). `apps/web` adds `src/ha/`: an `HaClient` store on `home-assistant-js-websocket@9.8.1` (long-lived token or HA's OAuth login with redirect handling), a `#/ha` connect page, an `EntityPicker` combobox (exported, not yet wired into the editor), and a sidebar `PushPanel` that checks the companion integration, exports the GLB, uploads it and upserts a floor3d-card through `lovelace/config/save` (`lovelace.ts`, `push.ts`). `cardConfig.ts` is a temporary stand-in for `@floorplan/ha-card`. Docs in `docs/ha-connect.md`; env examples and compose pass `HA_TOKEN_KEY`.

Stack: monorepo with no root marker, so `apps/api` was reviewed as NestJS, `apps/web` as React, `packages/plan-schema` with the general criteria. Cross-app contract: the web vault client and the API use the same `HA_VAULT_HEADER` constants and plan-schema types; the URL normalisation in `normaliseHaUrl` (web) and `HaUrlSchema` (API) agree (the API additionally rejects query, fragment and user info, which the web strips via `url.origin`). Good secret hygiene throughout: no secrets in code, `Cache-Control: no-store`, DB errors logged by name only, credential never in exception text, and tests assert on logs and response bodies.

Checks run: web `tsc --noEmit` and eslint clean, `src/ha` + `useHashRoute` tests 19/19 pass; api `tsc --noEmit` clean, `ha-vault.crypto.test.ts` 7/7 and `ha-vault.e2e.test.ts` 7/7 pass (Testcontainers Postgres); plan-schema `ha.test.ts` 4/4 pass. No Critical findings. One High (DNS rebinding bypasses the vault guard), three Medium, two Low. `diff_hash` is the staged diff excluding `.code-reviews/`, matching the previous reviews' convention. The old `brainx-review.md` belonged to the already-committed M2 change and is replaced by this fresh review.

## Findings

### Critical (0)

### High (1)
- **apps/api/src/ha/same-origin.guard.ts:16** — The guard does not check the `Host` header, so a DNS rebinding page can read the decrypted HA admin token from `POST /api/v1/ha/connection/credentials`. *(security)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: A page on `evil.example` rebinds its hostname to 127.0.0.1 and then fetches `http://evil.example:8080/api/v1/ha/connection/credentials`. The browser sees that as same-origin, so it sends `Sec-Fetch-Site: same-origin`, allows the custom header with no preflight, and lets the page read the response. `apps/web/nginx.conf` has no `server_name`, so it serves any Host and proxies to the API. That makes the guard's stated boundary ("a cross-origin page cannot send the request") false for this class of attack, and the payload is a token with full control of a home. Fix: in the guard (or as global middleware), allow only a configured set of Host values (for example `localhost`, `127.0.0.1` and the configured ports; make it configurable for Docker), and/or set `server_name localhost 127.0.0.1;` with a default server that returns 444 in nginx. Vite 6+ already blocks unknown hosts in dev, so the Docker path is the exposed one. Mention DNS rebinding in docs/ha-connect.md's Security section.

### Medium (3)
- **apps/web/src/ha/client.ts:305** — Disconnect / "Forget it" from the `error` state never revokes a login refresh token in HA, although the confirm dialog says "The login is revoked in Home Assistant". *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: When `resume()` fails (HA down, CORS, refresh error), `open()` throws before `this.auth` is set, so `this.auth` is null and `disconnect()` skips `auth.revoke()`. The vault row is deleted, but the refresh token stays valid in HA (90 days unused by default) and the user was told it was revoked. Fix: when there is no live `Auth` and the stored type is `login`, read the credential from the vault and try to revoke it (best effort) before `store.remove()`; if that fails, change the message to say the token could not be revoked and point to HA's profile, Security tab.

- **apps/web/src/ha/client.ts:117** — `resume()` opens a new WebSocket without closing the current one, so "Try again" and "Test connection" from a broken state leak the old connection and its reconnect loop. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: `connectWithToken()` calls `closeConnection()` first, but `resume()` does not, and `open()` then overwrites `this.conn`. After HA restarts or drops, the library keeps reconnecting the old `Connection` forever (it only stops on invalid auth); `test()` sets the status to `error` but keeps `this.conn`, and the next `resume()` adds a second connection. Each retry adds another live, authenticated socket whose `ready` listener keeps calling `refreshEntities()`. Fix: call `this.closeConnection()` at the start of `resume()` (after bumping the generation). Consider also listening for the `disconnected` event so the status does not keep saying "Connected" while HA is down.

- **apps/web/src/ha/cardConfig.ts:55** — The stand-in `buildCardConfig` always pushes `entities: []`, so every push (and re-push, which replaces the card) drops all device links, while the sidebar says "N of M devices linked to entities" and the docs say links are pushed. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The file header says it is a placeholder for `@floorplan/ha-card` to be removed on merge, which is fine as a plan, but as committed the feature silently produces a card with no live entities and overwrites any entities already on an existing card. Either land this together with the real package, or until then map `project.floors[].plan.devices` with an `entityId` into `Floor3dEntity` entries here, or hide the "linked" count and add a note in the panel and docs/ha-connect.md that links are not pushed yet.

### Low (2)
- **apps/web/src/ha/push.ts:74** — The dashboard config is read in the `check` step and saved after export and upload, so edits made in HA during those seconds are overwritten. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Small window, single user, so low risk. Moving the `lovelace/config` read (keep the YAML/strategy checks in `check`) to just before `upsertFloor3dCard` at line 89 shrinks the window to one round trip.

- **apps/web/src/ha/ConnectPage.tsx:162** — When the API itself is unreachable, `resume()` sets `vaultReady: false` (`client.ts:124`) and the page shows "The app server has no HA_TOKEN_KEY", which is the wrong diagnosis. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The `vaultProblem` alert already explains the real cause, so the extra HA_TOKEN_KEY warning points the user at the wrong fix. Show it only when `GET /api/v1/ha/connection` succeeded with `vaultReady: false` (for example, keep `vaultReady` undefined or true on a fetch failure).

## Reviewed files
- .code-reviews/brainx-review.md (replaced by this file)
- .claude/launch.json (adds a local dev launch entry only)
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
- apps/api/test/ha-vault.crypto.test.ts (run: pass)
- apps/api/test/ha-vault.e2e.test.ts (run: pass)
- apps/web/package.json
- apps/web/src/App.tsx
- apps/web/src/ha/ConnectPage.tsx
- apps/web/src/ha/EntityPicker.tsx
- apps/web/src/ha/PushPanel.tsx
- apps/web/src/ha/cardConfig.ts
- apps/web/src/ha/client.ts
- apps/web/src/ha/entities.test.ts (run: pass)
- apps/web/src/ha/entities.ts
- apps/web/src/ha/errors.ts
- apps/web/src/ha/ha.css
- apps/web/src/ha/index.ts
- apps/web/src/ha/lovelace.test.ts (run: pass)
- apps/web/src/ha/lovelace.ts
- apps/web/src/ha/push.test.ts (run: pass)
- apps/web/src/ha/push.ts
- apps/web/src/ha/useHa.ts
- apps/web/src/ha/vault.ts
- apps/web/src/projects/ProjectWorkspace.tsx
- apps/web/src/useHashRoute.test.ts (run: pass)
- apps/web/src/useHashRoute.ts
- docs/ha-connect.md
- infra/.env.example
- infra/docker-compose.yml
- packages/plan-schema/src/ha.ts
- packages/plan-schema/src/index.ts
- packages/plan-schema/test/ha.test.ts (run: pass)
- pnpm-lock.yaml (skimmed: adds `home-assistant-js-websocket@9.8.1`, pinned, as a web dependency only)

Context used: apps/web/nginx.conf (no `server_name`, proxies `/api` to the API), apps/api/src/app.setup.ts (global `api` prefix, no CORS), packages/plan-schema/src/model.ts (`HA_ENTITY_ID`).
