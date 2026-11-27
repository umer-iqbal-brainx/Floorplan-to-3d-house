# Spike B: Home Assistant push (M0-3)

2026-11-27 · Internal. Tested against Home Assistant 2026.11.3 in Docker (`infra/docker-compose.ha.yml`, owned by M0-2) and unit-tested against HA 2026.10.4 (`pytest-homeassistant-custom-component` 0.13.375).

## Result

From the spike page (`spikes/ha-push`, `http://localhost:5180`):

| Step | Result |
|---|---|
| Log in with HA's auth flow, `client_id = http://localhost:5180/` | Works |
| Long-lived token | Works (same code path, `createLongLivedTokenAuth`) |
| Areas, devices, entity registry, states over WebSocket | Works |
| Upload GLB through the companion integration | Works, file at `/config/www/floorplan3d/demo_house/home.glb`, served at `/local/...` as `model/gltf-binary` |
| Add floor3d-card on a UI dashboard | Works, new panel view `fp3d-<project_id>` |
| Re-push | Replaces the file (atomic) and the card in place. Still one view, one card, one file |
| Card renders the model in the HA frontend | Works (floor3d-card v.1.5.3). After a re-push, reloading the view shows the new model, no stale cache |

## Pieces

- `ha/floorplan3d_push/`: custom integration, HACS folder layout. See its README for install and API.
- `spikes/ha-push/`: standalone Vite + TS page. `npm install && npm run dev` (port 5180, fixed). `npm test` runs the Lovelace helper tests.
- Lovelace add-or-replace logic: `spikes/ha-push/src/lovelace.ts` (pure, unit-tested). Reusable for `apps/web` in M3.

## Companion integration

`POST /api/floorplan3d_push/upload`

- Auth: HA bearer token (`requires_auth`), then `user.is_admin` or 403.
- Input: raw body with `?project_id=<id>` (used by the spike) or multipart (`project_id`, `file`).
- `project_id` must match `[a-z0-9_-]{1,64}`. The final folder is resolved (symlinks followed) and must be a direct child of `<www>/floorplan3d`, which itself must be a direct child of `<www>`. Anything else is 400.
- Body must be a GLB: magic `glTF`, version 2, header length equals body length.
- Limit 20 MB. The body is streamed, so HA's own 16 MB `client_max_size` does not apply. Multipart has a shared budget across parts; a second `file` part or a large unknown field is rejected.
- Write: temp file in the target folder, `fsync`, `chmod 644`, `os.replace` to `home.glb`. Path checks and the write run in the executor, not the event loop.
- Response: `{project_id, path, url, version, size, sha256}`. `url` is `path?v=<first 12 hex of sha256>`.
- `GET /api/floorplan3d_push/info`: lets a client check the integration is installed and whether the user is admin.
- Setup: `floorplan3d_push:` in YAML or the UI config flow (single instance). Routes cannot be removed from aiohttp, so after unloading the entry the views answer 404 until restart.
- Tests: 55 (path validation, symlink escapes, GLB header, atomic write, auth, admin, size, multipart edge cases, CORS, unload).

### Findings from the HA source

- **`cors_allowed` on a `HomeAssistantView` means "any origin"** (`helpers/http.py` uses `KEY_ALLOW_ALL_CORS` when it is `True`). The default `False` uses `http.cors_allowed_origins`. The views keep the default. A test checks that an unlisted origin gets no `Access-Control-Allow-Origin`.
- **`/local/` is served with `Cache-Control: public, max-age=2678400` (31 days).** A re-push to the same file name would show the old model, so the card uses `objfile: home.glb?v=<version>`. floor3d-card v.1.5.3 strips the query before checking the extension (`objfile.split("?")[0]`), and `/local/` ignores the query.
- **`/local/` exists only if `/config/www` existed when HA started.** The integration creates the folder if missing and logs that a restart is needed.
- CORS allowed request headers are `Origin, Accept, X-Requested-With, Content-Type, Authorization`, enough for the upload.

## WebSocket messages used

All through `home-assistant-js-websocket` 9.8.1 (`conn.sendMessagePromise`). Admin-only ones are marked.

| Purpose | Message |
|---|---|
| Areas | `{"type": "config/area_registry/list"}` |
| Devices (area fallback for entities) | `{"type": "config/device_registry/list"}` |
| Entity registry (admin) | `{"type": "config/entity_registry/list"}` |
| States, names, `device_class` | `{"type": "get_states"}` |
| Dashboards | `{"type": "lovelace/dashboards/list"}` returns storage and YAML dashboards with `url_path`, `mode`. The default dashboard is not listed |
| Create our dashboard (admin) | `{"type": "lovelace/dashboards/create", "url_path": "floorplan-3d", "title": "Floor Plan 3D", "icon": "mdi:floor-plan", "show_in_sidebar": true, "require_admin": false, "mode": "storage"}` (`url_path` needs a hyphen) |
| Read config | `{"type": "lovelace/config", "url_path": "floorplan-3d" or null, "force": false}` |
| Save config (admin) | `{"type": "lovelace/config/save", "url_path": "floorplan-3d" or null, "config": {...}}` |

Entity area = `entity.area_id`, else the device's `area_id`. Entities without a `unique_id` (for example YAML template entities) are not in the entity registry, so they have no area and show under "(no area)".

### Add or replace rules

1. A card is "ours" if `type == "custom:floor3d-card"` and `path` starts with `/local/floorplan3d/<project_id>/`.
2. Search every view's `cards`, every section's `cards`, and nested stack `cards`. Replace the first match in place. Remove further matches.
3. If the new card has no `entities` and the old one had some, keep the old ones (re-push keeps device links). Option in the spike.
4. If there is no match, use view `path: fp3d-<project_id>` (replace its cards), else append a `type: panel` view with that path.
5. A config with a top-level `strategy` is refused.

### `config_not_found`

`lovelace/config` returns error `config_not_found` when the dashboard has no stored config. That covers the default Overview while it is auto-generated, and also a dashboard just created with `lovelace/dashboards/create`. Saving would replace the auto-generated view, so the spike starts from `{"views": []}` only for a dashboard it created in the same page load, and refuses elsewhere. M3 should record ownership durably (for example the dashboard `id` returned by `lovelace/dashboards/create`, stored with the project) instead of trusting the `url_path`. YAML-mode dashboards (for example M0-2's `floor3d-spike`) cannot be saved; `lovelace/config/save` returns an error and the spike shows it.

## Auth flow

- `getAuth({hassUrl})` redirects to `/auth/authorize` with `client_id=http://localhost:5180/`, `redirect_uri=http://localhost:5180/?auth_callback=1`, PKCE (`code_challenge_method=S256`). HA accepts a loopback `client_id` with a port and shows "You're about to give http://localhost:5180/ access". No `redirect_uri` link tag is needed because the redirect has the same host and port as `client_id`.
- Token exchange and refresh go to `/auth/token` from the browser; that worked with the CORS config.
- Access tokens expire in 30 minutes; `auth.refreshAccessToken()` is called before each upload. The refresh token lives in `sessionStorage` in the spike only. M3 plan: store the refresh token in the API (AES-256-GCM), never in localStorage.
- "Disconnect" revokes the refresh token (`auth.revoke()`).
- For M3: the web app's `client_id` is its own origin, so the HA consent screen will show it. If the web app is served from a non-loopback host, HA requires an `http(s)` URL with a domain name; IP addresses other than `127.0.0.1` and `[::1]` are not allowed (from `homeassistant/components/auth/indieauth.py`, not tested live).

## CORS and mixed content

- HA `http.cors_allowed_origins` must list the page origin (M0-2 added `5173`, `5180`, `HA_WEB_ORIGIN`). Preflight from `5180` verified live.
- WebSocket connections are not subject to CORS. The WebSocket from `5180` worked; whether HA checks `Origin` on `/api/websocket` for unlisted origins was not tested.
- Mixed content: both are `http://localhost` here. If the web app is served over `https` and HA over `http` on another host, the browser blocks the fetch and the WebSocket. Unverified: browsers treat `http://localhost` as potentially trustworthy, so an `https` page talking to `http://localhost:8123` may be allowed; do not rely on it. Rule for M3: same scheme for app and HA, or proxy.

## Limits and risks

- `/local/` has no auth: anyone who can reach HA can fetch every pushed model.
- Upload needs an admin token, and so do `lovelace/config/save` and the entity registry. A non-admin HA user cannot push.
- UI-managed dashboards only. YAML-mode users use the zip.
- Auto-generated dashboards are refused (except our own, see above). Taking control of Overview is left to the user.
- The integration cannot be installed from HACS while it lives inside this monorepo: HACS needs `custom_components/` at a repo root. Needs its own repo (for example `git subtree split`).
- `manifest.json` `documentation` is a placeholder URL.
- Old model folders are never deleted. A delete endpoint is a candidate for M3.
- No token is logged by the page or the integration. The integration logs project id and size only.

## Open items

- Entity bindings were not pushed from this spike: the generated test box has no `Light_*` / `Door_*` nodes. The card contract for them is verified in Spike A (`docs/spikes/floor3d-card.md`, commit `a61bf01` on `claude/m0-ha-card-cd54b9`): identity node transforms, one material per bound mesh, light `distance` in metres, door `side` / `direction` rules. The M3 generator fills `entities`; the add-or-replace logic here already carries them.
- HA in Docker is bound to `127.0.0.1:8123` only (since 2026-11-27, about 12:40 UTC). The spike and CORS use `localhost`, so nothing changes here.
