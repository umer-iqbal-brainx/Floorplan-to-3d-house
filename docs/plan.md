# Floor Plan to 3D House POC: Implementation Plan (Internal Draft)

2026-11-27 · Based on the scope "Floor Plan to 3D House POC: Scope (Internal Draft)"

No durations here. Estimates need approval (Junaid / Soban) before they go anywhere.

## Decisions (2026-11-27)

| Topic | Decision |
|---|---|
| Hosting | Local Docker only |
| Test Home Assistant | HA in Docker, demo/template entities, no hardware |
| App login | None. Single user, no auth |
| Roofs | Flat, gable and hip on **any** outline (straight skeleton) |
| AI detection | Claude vision (`claude-opus-5-5`) reads the plan image and returns structured geometry. Prompt in [ai-extraction-prompt.md](ai-extraction-prompt.md) |
| Walls | Never split or duplicated per room. Walls are split only at real junctions (T/L) in the wall graph so corners join cleanly. Clean house model first, HA grouping second |
| Door entity | `binary_sensor` with `device_class: door` |

Change from scope: "projects saved per user" becomes "projects saved locally for a single user".

---

## 1. Architecture

```
Browser (React + TS)
 ├─ 2D editor (react-konva)          ─┐
 ├─ 3D viewer (react-three-fiber)     ├─ shared geometry package builds the scene once
 ├─ GLB/OBJ export (GLTFExporter)    ─┘
 ├─ HA client (WebSocket + push)  ──────────►  Home Assistant (Docker, localhost:8123)
 │                                              └─ companion integration: file upload endpoint
 └─ REST ─► NestJS API ─► PostgreSQL, MinIO
                 └─► Claude API (floor plan extraction)
```

- **3D is built in the browser.** One geometry module turns plan JSON into a Three.js scene. Viewer and exporter use the same scene. The browser uploads the GLB, the API builds the zip.
- **Browser talks to Home Assistant directly** (both on localhost). HA's `http.cors_allowed_origins` lists the web app's origin.
- **Claude is called only from the API.** The API key stays server-side in `.env`.
- **Plan data is one JSON document per floor** (Postgres JSONB). Images and exports in MinIO.

## 2. Repo layout

pnpm workspace monorepo, one `docker compose up` for everything.

```
apps/web              React + Vite + TS (editor, viewer, HA client)
apps/api              NestJS (projects, files, Claude extraction, export zip, HA token store)
packages/plan-schema  Plan JSON types + zod validation (shared web/api)
packages/geometry     Plan JSON -> Three.js scene (walls, openings, stairs, roof, naming)
ha/floorplan3d_push   Home Assistant custom integration (HACS repo layout)
infra/                docker-compose: postgres, minio, api, web, homeassistant (pinned, HACS + floor3d-card)
infra/ha-config       HA config: template lights, input_booleans, door binary_sensors, CORS
docs/                 plan, prompt, known limits
```

The Python FastAPI detector from the scope is dropped. Claude replaces it.

## 3. Plan data model

```ts
Project   { id, name, roof: { type: 'flat'|'gable'|'hip', pitchDeg, overhangM }, floors[] }
Floor     { id, index, name, elevationM, heightM (default 2.8), imageKey, scale: { mPerPx },
            offset: { x, y } /* alignment to floor 0 */, plan: PlanDoc }
PlanDoc   { version, walls[], openings[], stairs[], rooms[], devices[] }
Wall      { id, a: {x,y}, b: {x,y}, thicknessM, exterior, source: 'ai'|'user' }
Opening   { id, wallId, kind: 'door'|'window'|..., t /*0..1 along wall*/, widthM, heightM, sillM,
            hinge: 'start'|'end', swing: 'left'|'right' }
Stair     { id, polygon, treads, direction, fromFloorId, toFloorId }
Room      { id, label, polygon[], openKind?, covered? }   // from the wall graph, labels from AI or
          // user; with openKind ('garden'|'open_space'|'porch') an open area drawn without walls
          // (docs/open-areas.md)
Device    { id, kind: 'light'|'fan'|'ac'|'tv'|'switch'|'sensor'|'cover'|'door', position, roomId, entityId,
            openingId?, mount?: 'ceiling'|'wall'|'floor', wallId?, variant?: 'bulb'|'tube' }
```

Metres everywhere after scaling. Pixels exist only in the image layer and the raw AI response.

## 4. Object naming and grouping (HA contract)

Built in `packages/geometry`, covered by snapshot tests.

```
House
 ├─ Floor_0
 │   ├─ Structure
 │   │   ├─ Wall_Ext_01, Wall_Ext_02 ...     (exterior walls, one mesh each)
 │   │   ├─ Wall_Int_01 ...                  (interior walls, one mesh each)
 │   │   ├─ Slab_0, Ceiling_0
 │   ├─ Room_Kitchen
 │   │   ├─ Floor_Kitchen                    (room floor surface, for highlighting)
 │   │   ├─ Window_Kitchen_01, Door_Kitchen_01 (door leaf, pivot at hinge)
 │   │   └─ Light_Kitchen_01
 │   └─ Stairs_0_1
 ├─ Floor_1 ...
 └─ Roof
```

- Walls stay whole and live under `Structure`. They are never cut or duplicated to fit rooms.
- Rooms hold a floor surface plus everything placed in them (openings, devices). Highlighting a room in the card lights up its floor surface.
- Openings belong to the room on the hinge/swing side (doors) or the interior side (windows).
- Names: unique, ASCII, no spaces, `_02` suffix for duplicates.
- Device meshes are small placeholders the card can bind to.
- Y-up, metres, origin at the bottom-left of floor 0's plan.

## 5. Milestones and tasks

### M0: Setup and spikes
- Monorepo, lint, CI (typecheck, unit tests, `pnpm audit`).
- Docker Compose: Postgres, MinIO, API, web, pinned Home Assistant with HACS and floor3d-card.
- HA test config: template lights backed by `input_boolean`, door `binary_sensor`s (device_class door) backed by `input_boolean`, so both can be toggled from the HA UI.
- **Spike A (floor3d-card):** hand-built GLB (one room, one light, one door) to confirm exact YAML keys and door animation (hinge, pivot) on the pinned card version.
- **Spike B (HA push):** minimal companion integration with an authenticated upload view, plus `lovelace/config/save` over WebSocket from the browser.
- **Spike C (Claude extraction):** run the prompt on 5 sample plans, check coordinate accuracy before building the editor integration. Early warning for M4.

### M1: Manual path
- Upload PNG/JPG; PDF first page rendered with pdf.js in the browser.
- Floors: add/remove/reorder, height, elevation (auto from floors below).
- Scale tool: two points + real length.
- 2D editor: walls (draw, move endpoints, split, delete, angle and endpoint snap), doors/windows on walls, stairs, room labels, floor alignment (floor below as faded underlay, drag offset).
- Rooms from the wall graph (planar faces), user renames.
- 3D: walls with mitred joins, openings cut (wall built as pieces around openings), slabs, ceilings, stairs as simple steps.
- **Roof on any outline:** straight skeleton of the top floor outline gives hip roofs; gable = skeleton with chosen end faces turned vertical; flat for any shape. Overhang by offsetting the outline. Sloped ceiling under the roof on the top floor. Library candidate to evaluate in M1: a JS straight-skeleton package; fall back to our own implementation if none is solid.
- Viewer: orbit, zoom (towards the cursor; a wall right under the cursor is walked through: you stand in the room behind at eye height, back to that wall, with a wider lens showing the whole room), top-down, one floor / all floors, roof toggle.
- Autosave to API.
- **Done when:** a traced two-floor plan renders with openings, stairs and a roof.

### M2: Export
- GLB via GLTFExporter (binary, flat colours, no baked lights). OBJ + MTL fallback.
- Size check, warn over 5 MB.
- **Done when:** the GLB opens cleanly in a standard glTF viewer and in Blender with the expected hierarchy.

### M3: Home Assistant
- Device placement in the editor (type, position; door devices attach to an opening).
- HA connect: URL + HA login (auth flow with `http://localhost:<web port>` as client_id) or a long-lived token.
- Token stored in the API, AES-256-GCM, key from `.env`, never logged, revoke button.
- Entity list over WebSocket (entity registry, area registry, states), grouped by area and domain, filtered by device type.
- floor3d-card YAML generator, using keys confirmed in Spike A.
- Zip: `home.glb`, `home.obj` + `home.mtl`, `floor3d-card.yaml`, `README.txt`.
- One-click push: GLB to the companion integration (`/config/www/floorplan3d/<project_id>/home.glb`), then add or replace the card on a chosen UI dashboard. Re-push keeps device links.
- Companion integration: HACS layout, admin-only upload, size limit. Folder name is the project id validated against `[a-z0-9_-]+`; the integration resolves the final path and rejects anything outside `/config/www/floorplan3d/`.
- Known limit: HA serves `/config/www` at `/local/` without auth, so anyone who can reach HA can fetch the pushed model.
- **Done when:** zip and push both work on the Docker HA, and toggling the test light and door sensor moves the model.

### M4: AI detection (Claude)
- API `POST /floors/:id/detect`: resize a copy of the original image (original stays in MinIO), call Claude with the prompt in [ai-extraction-prompt.md](ai-extraction-prompt.md), optional review pass with overlay image.
- Post-process in code: rescale to original pixels, merge endpoints, snap to orthogonal, split at T-junctions, re-attach openings, convert to metres with y-flip (mirrors door swing and polygon winding). Full order in the prompt doc.
- Auto-scale: use the AI's scale hints (printed room sizes, dimension lines) to suggest a scale; the user confirms or uses the manual tool.
- Room labels and printed sizes come through from the AI.
- Editor shows AI items in a different colour with confidence; user accepts, edits or clears.
- Test set: 10 to 20 plans (architect drawings and listing images), hand-traced ground truth, script scoring wall recall/precision and cost per plan.
- **Done when:** on the test set most walls come out right and the rest are quick to fix.

### M5: Demo polish
- 3 sample projects (single floor, two floors, listing image).
- Walkthrough doc and short screen recording.
- Known limits list.
- Security pass on the HA token path before any demo outside BrainX.

## 6. Testing

- Unit: plan schema, geometry (wall joins, openings, roof on rectangle / L / U / irregular outlines), naming, YAML generator, AI post-processing.
- Golden files: plan JSON in, node names + bounding boxes out.
- Integration: API with Testcontainers (Postgres, MinIO); Claude calls mocked with recorded responses.
- E2E (Playwright): upload, scale, draw, generate, export.
- Manual HA check per M3 criteria on the pinned HA + card versions.
- All AI-generated code goes through human review, tests and a dependency check before any demo deploy.

## 7. Risks

- **Claude pixel accuracy.** Vision models read layout well but coordinates can be a few pixels off. Mitigations: review pass with overlay, snapping in code, tiling large plans, manual editor always available. Spike C measures this early.
- **Data sent to Anthropic.** Only sample, public or BrainX-owned plans until a client gives written approval.
- **Roofs on any outline.** Straight skeleton has edge cases (near-parallel edges, tiny segments). Plan: clean the outline first, fall back to flat with a notice if the skeleton fails.
- **floor3d-card door animation** needs the right door leaf pivot. Spike A settles it.
- **No login.** Fine for local Docker. Must add auth before the app is reachable by anyone else.
- **Lovelace API** only works on UI-managed dashboards; YAML-mode users use the zip.
- **Claude API cost.** Logged per call; Opus at high effort with two passes is the most expensive setting, tune after Spike C.

## 8. Still to confirm

- Anthropic API key for the POC (BrainX account and budget owner).
- Sample floor plans to use for the test set (need ones we are allowed to send to the API).
