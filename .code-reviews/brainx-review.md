---
diff_hash: 8db754383ca187f90d13ca4f65968986595fb049a18c9f8259543bc80530f158
reviewed_at: 2026-11-27T12:36:38Z
---

## Summary

Spike A (M0-2): Home Assistant test instance (`infra/docker-compose.ha.yml`, `infra/ha-config/*`), a pinned, checksum-verified manual install script for floor3d-card v.1.5.3, a Node generator for the test GLB (`spikes/floor3d-card/make-test-room.mjs`), the generated GLB, screenshots, and the contract doc `docs/spikes/floor3d-card.md` that M3 and `packages/geometry` will build on. `.gitignore` widens the HA runtime-state ignores.

Fresh review: the previous `brainx-review.md` belonged to the already-committed and ledgered 19bc762, so this staged diff was reviewed in full. Scope: all changes (option b, everything staged with `git add -A`). `diff_hash` is the SHA-256 of `git diff --cached` excluding `.code-reviews/`.

Stack: no marker matched (no root `package.json`; `spikes/floor3d-card/package.json` only depends on `three`). Generic review applied. The door-rule maths in the doc (hinge side, outer/inner sign, generator rule) was checked against the generator's geometry and the measured table, and is consistent. The install script's pinning and sha256 check are sound.

## Findings

### Critical (0)

### High (0)

### Medium (3)
- **docs/spikes/floor3d-card.md:124** — The camera-frame offset formula and its worked example disagree. The doc says the card shifts by `(-maxX/2, -minY, -maxZ/2)`, then gives `(-2, 0.1, -1.5)` for this model. The model spans z -3 to 0, so `-maxZ/2` is 0, not -1.5 (-1.5 would come from the bbox depth, `-(maxZ - minZ)/2`, or the centre). The same formula is repeated in `infra/ha-config/dashboards/floor3d-spike.yaml:16`. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: This section is labelled the contract for M3, and M3 is told to emit `camera_position` / `camera_target` in the card frame. If the generator implements the formula as written, cameras will be off by half the house depth on every export. Check `_initobjects` / the centring code in floor3d-card v.1.5.3, then correct either the formula or the example (and the dashboard comment) so they agree.

- **infra/docker-compose.ha.yml:18** — The default mount source `../ha/floorplan3d_push/custom_components/floorplan3d_push` does not exist on this branch, while `configuration.yaml:30` enables `floorplan3d_push:`. Following the Reproduce steps as written gives an "Integration 'floorplan3d_push' not found" config error, contradicting "boots ... with no config errors" in the doc, and Docker creates the missing host path as an empty (root-owned on Linux) directory inside the repo. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The doc mentions `FP3D_PUSH_COMPONENT_DIR` only as a footnote. Either make the integration opt-in on this branch (e.g. move `floorplan3d_push:` to a separate include enabled with the override), or state in Reproduce that `FP3D_PUSH_COMPONENT_DIR` must be set (or `ha/` merged first) and that the config error is expected otherwise.

- **infra/docker-compose.ha.yml:20** — Port `8123:8123` binds on all host interfaces. A fresh instance sits in the onboarding flow, so anyone on the same network can create the owner account first, and `/local/` files are served without auth. *(security)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: This is a dev/test instance on office or home LANs. Bind to loopback (`"127.0.0.1:8123:8123"`) by default; anyone who needs LAN access can override it. Fits the ISO 27001 least-exposure principle at no cost to the spike.

### Low (3)
- **spikes/floor3d-card/make-test-room.mjs:32** — `--out` given as the last argument (no path after it) passes `undefined` to `resolve()` and crashes with a TypeError instead of a usage message. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Spike-only script, so low impact. Check `args[outArg + 1]` exists and print the Usage line otherwise.

- **spikes/floor3d-card/make-test-room.mjs:2** — Header comment says the model has "a door leaf (Door_Main)", but the script also builds `Door_LivingRoom_02` in the east wall. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Update the comment to mention both door leaves, since this file is referenced as the reference generator for `packages/geometry`.

- **infra/ha-config/dashboards/floor3d-spike.yaml:1** — Comment says "Panel view" but the view is `type: sidebar` (line 6). Also `binary_sensor.door_kitchen` drives `Door_LivingRoom_02`, which reads as a mismatch to anyone copying the binding pattern. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Fix the comment to "Sidebar view"; optionally rename the second door entity/backing boolean or add a one-line note that the name pairing is arbitrary in the spike.

## Reviewed files
- .gitignore
- docs/spikes/floor3d-card.md
- infra/docker-compose.ha.yml
- infra/ha-config/configuration.yaml
- infra/ha-config/dashboards/floor3d-spike.yaml
- infra/ha-config/input_boolean.yaml
- infra/ha-config/install-floor3d-card.sh
- infra/ha-config/template.yaml
- spikes/floor3d-card/.gitignore
- spikes/floor3d-card/make-test-room.mjs
- spikes/floor3d-card/package.json
- spikes/floor3d-card/package-lock.json (dependency check only: three 0.187.0 from registry.npmjs.org with integrity hash)
- docs/spikes/img/floor3d-node-pivot-broken.png (skipped, binary)
- docs/spikes/img/floor3d-off-closed.png (skipped, binary)
- docs/spikes/img/floor3d-on-open.png (skipped, binary)
- spikes/floor3d-card/test-room.glb (skipped, binary, generated)
