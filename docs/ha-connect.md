# Home Assistant: connect and push (M3-B)

2026-12-07 · Internal. How the app connects to Home Assistant, lists entities for device links and pushes the 3D model plus a floor3d-card to a dashboard in one click.

Tested against Home Assistant 2026.11.3 and floor3d-card v.1.5.3 (see [spikes/ha-push.md](spikes/ha-push.md) and [spikes/floor3d-card.md](spikes/floor3d-card.md)).

## How it works

```
Browser (web app)
 ├─ GET/PUT/POST/DELETE /api/v1/ha/connection ─► API vault (Postgres, AES-256-GCM)
 ├─ WebSocket ─────────────► HA: states, areas, devices, entity registry, dashboards
 ├─ POST /api/floorplan3d_push/upload ─► companion integration: /config/www/floorplan3d/<id>/home.glb
 └─ lovelace/config + lovelace/config/save ─► add or replace the floor3d-card
```

- The browser talks to Home Assistant directly. The API never calls HA; it only keeps the credential.
- Access tokens live in the page's memory only. The vault keeps either the long-lived token or, for HA's login, the refresh token.

## Setup

### 1. Vault key for the API

The API encrypts the HA credential with AES-256-GCM. The key comes from `HA_TOKEN_KEY`: 32 random bytes as base64 (or 64 hex digits).

```bash
openssl rand -base64 32
```

Put the value in `infra/.env` (Docker) or `apps/api/.env` (`pnpm dev`) as `HA_TOKEN_KEY=...`. Both files are git-ignored. Never commit the key or paste it into a ticket. Without it the HA connection is disabled and the connect page says so. Changing the key makes the stored connection unreadable: the app shows that and you connect again.

### 2. Home Assistant config

In HA's `configuration.yaml`:

```yaml
http:
  cors_allowed_origins:
    - http://localhost:8080   # the web app's address, exactly as the browser shows it
floorplan3d_push:
```

- CORS: the origin must match the app's address (scheme, host and port). The connect page shows the exact lines with a copy button. The Docker test HA (`infra/ha-config`) already allows `5173`, `5180` and `HA_WEB_ORIGIN` (default `8080`).
- Companion integration: copy `ha/floorplan3d_push/custom_components/floorplan3d_push` into HA's `config/custom_components/`. The Docker test HA mounts it already. See [ha/floorplan3d_push/README.md](../ha/floorplan3d_push/README.md).
- floor3d-card v.1.5.3 must be loaded (`infra/ha-config/install-floor3d-card.sh`, loaded with `frontend.extra_module_url`).
- Restart Home Assistant after any of these changes.

### 3. Connect

Open the app, select **Home Assistant** in the header (`#/ha`), enter the HA address and pick one:

- **Log in**: opens HA's login page. After you sign in and allow access, HA sends you back to the app. HA shows the app's address as the client. The app stores the refresh token in the vault.
- **Paste a token**: create a long-lived access token in HA (your profile, Security tab, Long-lived access tokens), paste it, select Connect.

Use an administrator account: the upload, the entity registry and saving dashboards are admin-only in HA.

The page then shows the HA version, whether the push integration is installed, whether the account is an admin and how many entities it found. **Test connection** pings the WebSocket and the integration again.

### 4. Link devices

In the editor, each device's properties have an entity picker (`EntityPicker` from `apps/web/src/ha`). It lists entities that fit the device:

| Device | Entities listed |
|---|---|
| light | `light.*`, `switch.*`, `input_boolean.*` |
| fan | `fan.*`, `switch.*`, `input_boolean.*` |
| ac | `climate.*` |
| tv | `media_player.*`, `switch.*`, `input_boolean.*` |
| switch | `switch.*`, `light.*`, `input_boolean.*` |
| sensor | `binary_sensor.*` and `sensor.*` |
| cover | `cover.*` |
| door | `binary_sensor.*` with `device_class: door` |

The domains come from `DEVICE_KIND_DOMAINS` in `packages/plan-schema`. With the list open, Enter keeps the current link unless you highlighted another entity (arrow keys or mouse) or typed.

The app does not create entities in Home Assistant. Each device must link to an entity HA already has: a real device added through its integration (Hue, Tuya, Shelly...), or a helper (Settings > Devices & services > Helpers > Toggle) for testing. On the pushed card, clicking a linked light, fan, TV, AC or switch turns it on or off (`docs/ha-package.md`, Click to toggle).

Suggestions (`apps/web/src/ha/suggest.ts`). The app ranks entities for each device by its room name against the entity's area, name and id (spaces, case and `_` ignored, so "Living room" matches `light.light_livingroom`), then by the kind's own domain and kind words (fan, tv, plug, motion...). An entity named for another kind is never suggested (`input_boolean.door_kitchen` is not a TV), nor is one already linked to another device (on any floor). A device's own domain wins over such words (`fan.bedroom_ceiling` is a fan).

- Picker: before you type, entities that match the room are listed first under "Suggested for this room".
- Device panel: when the best match is strong (room match, and the kind's own domain or named for the kind), a "Suggested" box links it in one click.
- Floor panel (nothing selected): "Link N suggested entities" links every unlinked device that has a strong match, each entity once, in one undo step. Rooms with generic names ("Room 1") get no strong matches; name the rooms to use it.

The list is grouped by area, then domain, and searchable by name, id or area. Without a connection the picker is a plain text field that accepts any valid entity id. Links are saved in the project, not in HA.

Entities without a registry entry (for example YAML template entities without a `unique_id`) have no area and show under "No area". A non-admin account cannot read the registries, so every entity shows under "No area".

### 5. Push

In a project, the sidebar's **Home Assistant** section:

1. Pick a dashboard. **Create a Floor Plan 3D dashboard** makes `/floorplan-3d` (UI-managed). YAML dashboards are listed but cannot be picked.
2. Select **Push to Home Assistant**. The steps show as they run:
   1. Check: integration installed, admin account, dashboard writable.
   2. Build the model: `exportGlb(project, HA_GLB_OPTIONS)` (no roof, no ceilings, so the card's top view sees the rooms; each floor is a card level, so the card shows one floor at a time with a button per floor, opening on the lowest).
   3. Upload to `/config/www/floorplan3d/<project id>/home.glb` through the companion integration.
   4. Add or replace the floor3d-card (`buildCardConfig` from `@floorplan/ha-card`) with `objfile: home.glb?v=<content hash>`, then `lovelace/config/save`.
3. **Open the dashboard** goes to the view with the card.

### Floors and rooms

**Sync floors and rooms to Home Assistant** (on by default) runs after the card is saved (`apps/web/src/ha/rooms.ts`):

- Each floor becomes an HA floor (`level` = floor index), each named room an HA area on that floor. Open areas (garden, open space, porch) count as rooms; a new HA area for one gets an outdoor icon (`docs/open-areas.md`). An HA floor or area with the same name (case and extra spaces ignored) is reused, so a re-push creates nothing new.
- A room name used on more than one floor gets the floor name added, for example `Bedroom (First floor)`; a name repeated on one floor gets a number, `Bedroom 2`. HA area names are unique. Unnamed rooms are skipped.
- A reused area with no floor is put on ours; one already on another floor stays there.
- A linked entity is placed in its room only when neither the entity nor its HA device has an area. The area goes on the HA device when there is one (HA does not allow an area on an entity named after its device, and the device is what sits in the room), else on the entity. Nothing set in HA is moved or renamed, and nothing is deleted. If HA refuses one update, the others still run and the result names the entity.

HA's own area dashboards, voice commands ("turn off the lights upstairs") and automations then follow the house as drawn. If the sync fails, the card is still pushed and the result says why. Entities without a registry entry (YAML entities without a `unique_id`) cannot get an area.

Re-push replaces the file and the card in place (also if you moved the card to another view, section or stack); extra copies are removed. The `?v=` hash changes with the model, so HA's 31-day `/local` cache never shows an old model. Device links come from the project every time. A link to an entity Home Assistant does not have (renamed or deleted) is left off the card and named in the push result: floor3d-card stops drawing the whole model when one bound entity has no state.

If nothing in the dashboard matches, the card goes on a panel view `fp3d-<project id>`.

## Errors and what to do

| Message starts with | Cause | Fix |
|---|---|---|
| "Home Assistant at ... refused requests from ..." | CORS: the app's origin is not in `http.cors_allowed_origins` | Add it, restart HA |
| "Cannot reach Home Assistant ..." | HA is down, wrong URL, or CORS on the login token request | Check HA runs and the URL; then CORS |
| "Home Assistant rejected the credentials ..." | Login expired, refresh token revoked or long-lived token deleted | Connect again |
| "The Floor Plan 3D Push integration is not installed ..." | Integration missing or not loaded | Step 2, restart HA |
| "Pushing needs a Home Assistant administrator ..." | Non-admin account | Connect with an admin |
| "... is managed in YAML ..." | YAML-mode dashboard | Pick a UI dashboard or use the zip export |
| "... is generated automatically ..." | Overview without stored config, or a strategy dashboard | Create the Floor Plan 3D dashboard, or Take control in HA |
| "The model is too large ..." | Over the integration's 20 MB limit | Simplify the model |
| "This page is served over https and Home Assistant over http ..." | Mixed content | Same scheme for both |

## Security

- **The app has no login.** It is single user and meant for local Docker only. Anyone who can open the app can use the connected Home Assistant with full admin rights. **Add authentication to the app before any demo outside BrainX or any deployment others can reach.**
- HA tokens give full control of a home. At rest they are encrypted with AES-256-GCM, a fresh random IV per write, and bound to the HA URL (additional authenticated data), so a row whose URL was edited no longer decrypts. The key is only in the environment.
- The API returns the credential only from `POST /api/v1/ha/connection/credentials`, with `Cache-Control: no-store`. Every vault route requires the `X-Floorplan-Client: web` header, refuses browser requests whose `Sec-Fetch-Site` is not `same-origin`, and refuses any `Host` or `Origin` whose hostname is not in `HA_VAULT_HOSTS` (default `localhost,127.0.0.1,[::1]`). The Host check stops DNS rebinding: a website whose name resolves to 127.0.0.1 would otherwise count as same-origin. If you open the app by another name, add it to `HA_VAULT_HOSTS`. The custom header forces a CORS preflight, which the API never answers, so other websites cannot read it from a browser. Local programs on the same machine can still call it. The API listens on `127.0.0.1` only (`HOST`, default `127.0.0.1`; the Docker image uses `0.0.0.0` inside the container and compose publishes the port on `127.0.0.1`). Never set `HOST=0.0.0.0` outside Docker, and never publish the API container's port beyond loopback (use `-p 127.0.0.1:3000:3000`, as compose does): the header checks do not stop a script on another computer, so the network could read the token.
- Tokens are never logged or put in error messages (API, web app, companion integration). Database errors are logged by name only. Tests check the logs and error bodies for the token.
- The page keeps access tokens in memory. Nothing goes to `localStorage`. During the HA login redirect, `sessionStorage` holds only the HA address, the page to return to and the library's one-time PKCE state.
- **Disconnect** revokes a login's refresh token in HA (also when the connection is broken; if HA cannot be reached the page says to remove it in HA) and deletes the vault row. A long-lived token cannot be revoked from outside HA's UI: delete it under your HA profile, Security tab. The confirm dialog says so.
- HA serves `/local/` without auth: anyone who can reach HA can download pushed models.

## Limits

- The card comes from `buildCardConfig` (`@floorplan/ha-card`, see `docs/ha-package.md`): device links from the project replace the card's entities on every push, and `camera_target` is the model's centre, so the card orbits the house rather than the card's default origin.
- One HA connection for the app (single user).
- UI-managed dashboards only. The default Overview is only written after you take control of it in HA. A UI dashboard with no stored config yet (for example just created) starts from an empty config.
- Old model folders in HA are never deleted. Neither are HA floors or areas, even after a room is renamed or removed in the plan.
- The integration needs its own repository before HACS can install it.
- The entity list loads on connect and on Test connection; it does not follow live changes in HA.
- A login session ends when HA's refresh token is revoked or expires (HA default: 90 days unused). The app then asks you to connect again.

## API reference

| Route | Body / response |
|---|---|
| `GET /api/v1/ha/connection` | `{ vaultReady, connection: { haUrl, authType, updatedAt } \| null }` |
| `PUT /api/v1/ha/connection` | `{ haUrl, credentials: { type: 'token', token } \| { type: 'login', refreshToken, clientId } }` |
| `POST /api/v1/ha/connection/credentials` | `{ haUrl, authType, updatedAt, credentials }`; 404 none stored, 409 cannot decrypt, 503 no key |
| `DELETE /api/v1/ha/connection` | 204 |

All need `X-Floorplan-Client: web`. Types in `packages/plan-schema/src/ha.ts`.
