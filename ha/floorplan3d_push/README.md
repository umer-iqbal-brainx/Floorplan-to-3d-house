# Floor Plan 3D Push (Home Assistant custom integration)

Internal BrainX POC. Receives a GLB from the Floor Plan to 3D web app and stores it in
`/config/www/floorplan3d/<project_id>/home.glb`, which HA serves at `/local/floorplan3d/<project_id>/home.glb`.

## Install

- Copy `custom_components/floorplan3d_push` into `/config/custom_components/` (or bind-mount it,
  as `infra/docker-compose.ha.yml` does).
- HACS: this folder already has the HACS layout (`custom_components/<domain>/` + `hacs.json`), but
  HACS needs that layout at a repository root. It works only once this folder is published as its
  own repository (for example with `git subtree split`). Not done for the POC.

Then either add `floorplan3d_push:` to `configuration.yaml`, or add the integration in
Settings > Devices & services. Restart Home Assistant.

`/config/www` must exist when Home Assistant starts, otherwise `/local/` is not served. The
integration creates the folder if it is missing and logs a warning asking for a restart.

## API

`POST /api/floorplan3d_push/upload` (HA access token, admin users only)

- Raw body: `?project_id=<id>`, body is the GLB (`Content-Type: model/gltf-binary`).
- Multipart: fields `project_id` and `file`.

`project_id` must match `[a-z0-9_-]{1,64}`. The body must be a binary glTF 2.0 file of at most
20 MB. The file is written atomically (temp file + rename). Response:

```json
{"project_id": "demo_house", "path": "/local/floorplan3d/demo_house/home.glb",
 "url": "/local/floorplan3d/demo_house/home.glb?v=3f2a9c1b7e44", "version": "3f2a9c1b7e44",
 "size": 12345, "sha256": "..."}
```

Use `url` (or `version`) in the card: HA serves `/local/` with `Cache-Control: max-age=2678400`.

`GET /api/floorplan3d_push/info` (any authenticated user): limits and whether the caller is admin.

CORS follows `http.cors_allowed_origins`.

## Security notes

- `/local/` has no authentication: anyone who can reach HA can download pushed models.
- Uploads need an admin token. Never log or commit HA tokens.
- `manifest.json` `documentation` is a placeholder URL until the repo has a public home.

## Tests

```bash
uv venv -p 3.14 .venv && uv pip install -p .venv -r requirements_test.txt
.venv/bin/python -m pytest
```
