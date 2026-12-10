# Security review: Home Assistant credentials

Date: 2026-12-10. Base: local `dev` at `a2f92bd`. Internal, BrainX only.

Scope: the HA token from the connect page, through the API vault and Postgres, back to the page, and out to HA (push, rooms sync). Also infra, git history, dependencies and `docs/ha-connect.md`.

The review itself was read-only: no code was changed while reviewing, no real token was read or used, and the credentials route was not called. C1 and M2 were fixed afterwards (see their Status lines).

## Findings

### Critical

**C1. The dev API listens on every network interface, so anyone on the same Wi-Fi can read the HA token.**
- Where: `apps/api/src/main.ts:12` (`app.listen(config.port, '0.0.0.0')`), used by `pnpm dev` (`apps/api/package.json:8`) and the `app-api` launch config.
- Risk: the running `app-api` listens on `*:43000`. The macOS firewall on this machine is off. `SameOriginGuard` (`apps/api/src/ha/same-origin.guard.ts:47-65`) only checks headers, and a script can set all of them (`Host: localhost`, `X-Floorplan-Client: web`, no `Origin`, no `Sec-Fetch-Site`). Checked: a request to the machine's LAN address with those headers got `200` from `GET /api/v1/ha/connection` and showed a stored connection. `POST /api/v1/ha/connection/credentials` passes the same guard, so it would return the decrypted token. That token is full admin of the home.
- Docker is not affected: compose publishes the API on `127.0.0.1` only.
- Fix: listen on `127.0.0.1` by default (a `HOST` env value; set `HOST=0.0.0.0` only inside the Docker image, where the port is published on `127.0.0.1`). Optionally also refuse vault requests whose socket address is not loopback or the web container.
- Status: **fixed** on this branch (`HOST`, default `127.0.0.1`; Docker image sets `0.0.0.0`). Running dev APIs pick it up only after a restart. The M2 doc line is updated too. The API also logs a warning at boot when it listens on a non-loopback address outside a container.

### High

**H1. No login: anyone who can open the app controls the connected Home Assistant.**
- Where: whole app; `apps/api/src/ha/same-origin.guard.ts:31-41`, `apps/api/src/ha/ha.controller.ts:46-52`. Already stated in `docs/ha-connect.md:131`.
- Risk: the page can fetch the decrypted token at any time. Whoever uses the page (or sits at the laptop, or gets a screen-share remote control) has full HA admin. Fine on the presenter's own laptop over localhost; not fine on any shared or hosted setup.
- Fix: for a demo, run it only on the presenter's laptop, opened as `localhost`, against a test HA (not a client's real home). Before anyone else can reach it, add authentication and keep the token server-side (proxy HA calls through the API instead of handing the token to the page).

### Medium

**M1. No Content Security Policy or other security headers.**
- Where: `apps/web/nginx.conf:1-22` (no `add_header`), `apps/web/vite.config.ts`.
- Risk: the token lives in page memory, and the page can call the credentials route. Any script injection (a bad dependency, a future XSS bug) can take it. No unsafe sinks were found today (`dangerouslySetInnerHTML`, `innerHTML`, `eval`: none in `apps/web/src`), so this is defence in depth.
- Fix: add `Content-Security-Policy` (`default-src 'self'`; `connect-src 'self'` plus the HA origin over http and ws; `frame-ancestors 'none'`; `object-src 'none'`), `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`.

**M2. The docs understate who can reach the vault.**
- Where: `docs/ha-connect.md:131` ("meant for local Docker only") and `:133` ("Local programs on the same machine can still call it").
- Risk: with `pnpm dev` (how the app runs now) the whole local network can call it (C1). Readers will think the dev setup is safe.
- Fix: after C1, keep the sentence about local programs; until then, say that `pnpm dev` exposes the API to the network. The rest of the Security section matches the code.

### Low

**L1. The Host/Origin check ignores the port.**
- Where: `apps/api/src/ha/same-origin.guard.ts:17-29, 49-57`.
- Risk: a page from another local app (for example `http://localhost:5173`) passes the Origin check. It is still blocked by the CORS preflight and by `Sec-Fetch-Site: same-site`, so this is not exploitable from a browser today, only one layer weaker than it looks.
- Fix: compare the full origin (scheme, host, port) against an allowlist.

**L2. Rooms sync is on by default and changes the user's HA registries.**
- Where: `apps/web/src/ha/PushPanel.tsx:70` (`useState(true)`), `apps/web/src/ha/rooms.ts:249-310`.
- Risk: a push creates HA floors and areas, moves existing areas onto floors and gives unassigned entities an area. It only fills gaps, but on a client's real HA it changes their setup with no undo.
- Fix: default the checkbox to off, or show what will change and ask first.

**L3. Long-lived tokens are full admin and the app cannot revoke them.**
- Where: `apps/web/src/ha/client.ts:170-187`; documented in `docs/ha-connect.md:136`.
- Risk: a leaked long-lived token works until someone deletes it in HA.
- Fix: for demos use the HA login flow (revoked on Disconnect) or a dedicated HA test user.

**L4. The vault key sits next to the database credentials.**
- Where: `infra/docker-compose.yml:72-81`, `infra/.env.example:23`. Postgres defaults to `floorplan`/`floorplan` (bound to `127.0.0.1`).
- Risk: anyone who can read `infra/.env` (or `docker inspect`) and the database can decrypt the token. Acceptable for a laptop, not for a shared host.
- Fix: for any shared deploy, use Docker secrets or a secret store, and non-default DB passwords.

**L5. `pnpm audit`: 1 critical, 2 high (plus 4 moderate, 1 low).**
- All three are `cross-spawn` below 7.1.x, pulled in only by `eslint` (dev tooling), and only exploitable on Windows. Not in the API runtime or the web bundle.
- Fix: update `eslint` (or add a pnpm override for `cross-spawn >= 7.1.1`).

## Checked and fine

- Crypto (`apps/api/src/ha/vault.crypto.ts`): AES-256-GCM, fresh random 12-byte IV per write, 16-byte tag, version byte, AAD binds the blob to the HA URL. Decrypt errors are generic.
- Key loading (`apps/api/src/config.ts:24-38`): only 64 hex digits or 32 bytes base64 accepted; the value is never echoed. No key disables the feature cleanly (503).
- Service (`apps/api/src/ha/ha.service.ts`): status never selects the secret; DB errors logged by name only; decrypted value checked against the schema and auth type.
- Migration (`1765000000000-ha-connection.ts`): single row (`CHECK id = 1`), `auth_type` constrained, secret as `bytea`.
- Input schema (`packages/plan-schema/src/ha.ts`): HA URL must be a bare http(s) origin; secrets length and charset limited; strict objects.
- A malformed JSON body with a fake token is rejected with a message that does not echo the body.
- Web: no token in `localStorage`, URLs or logs (no `console.*` in `apps/web/src`). The OAuth code is removed from the address bar. `sessionStorage` holds only the HA address and return hash. Vault calls use `no-store`. Error messages are built from codes or HA's own text.
- Push and rooms sync use the in-memory connection; nothing sends the token to the API or anywhere but HA.
- `GET /api/v1/projects/:id/ha-package` never touches the credential.
- Infra: compose publishes postgres, minio, api, web and HA on `127.0.0.1`. nginx passes the real `Host` so the guard works. Vite listens on `[::1]` only, keeps `Host` (no `changeOrigin`) and checks allowed hosts. No CORS is enabled on the API.
- Secrets in git: `.env` files are ignored; `.env.example` files have empty keys. A history search for token- or key-shaped values found only lockfile integrity hashes.

## Verdict

**Not OK to demo outside BrainX yet.**

Must fix first:
1. **C1**: bind the API to `127.0.0.1` (or run the demo from the Docker stack, not `pnpm dev`), and turn on the macOS firewall on the demo laptop.
2. **H1 (process, not code)**: demo only on the presenter's laptop over `localhost`, with a test HA, never a client's real HA, and never let others reach the app.

Should fix before the demo (small): M1 (CSP headers), M2 (docs), L2 (rooms sync off by default).

The rest can wait until the app is hosted or gets a login.
