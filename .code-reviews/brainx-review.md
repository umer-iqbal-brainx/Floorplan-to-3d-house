---
diff_hash: 16a8fbea195718070a23e0badf90287d9ae344bc207e41cbcaaec6a45ddb6621
reviewed_at: 2026-12-08T09:47:42Z
---

## Summary

M3 package, first slice. New workspace package `packages/ha-card` (`@floorplan/ha-card`): `buildCardConfig` builds a floor3d-card v1.5.3 config for a project (builds the house with `HA_GLB_OPTIONS` = no roof, no ceilings, indexes `userData` by floor to bind light devices to their `Light_*` placeholder and door devices to every `Door_*` leaf of their opening, and derives camera keys from the house bounding box in the card's frame); `model.ts` gives the HA folder and model URL helpers (`haProjectFolder`, `cardModelRef`, `haModelUrl`, `splitModelPath`) with whitelisted folder and version strings; `yaml.ts` is a small block-YAML writer that quotes YAML 1.1 booleans and anything not plainly safe. Tests compare two golden YAML files, check every `object_id` exists in the HA GLB scene, and cover the helpers. `pnpm-lock.yaml` adds the new importer only (no new external packages).

Stack: monorepo with no root marker; this package is a plain TypeScript library, so it got the generic review. No secrets. Path inputs are whitelisted (`[a-z0-9_-]{1,64}` folder, `[A-Za-z0-9_-]{1,64}` version), so no path traversal into `/config/www`. Camera math checked against the spike's card-frame shift: the box centre lands at `(minX, 0, minZ)` as the comment says. `DoorCardInfo`, `disposeObject`, `twoFloorFixture` and `ExportOptions` are all exported by `@floorplan/geometry` on this branch, and `buildExportScene` keeps every node name, so the names read from `buildHouse` match the exported GLB.

Checks run: `tsc --noEmit` clean, `tsc -p tsconfig.build.json` builds, eslint clean, `vitest run` 13/13 pass. The YAML writer was also fed multi-line names and the output parsed with `yaml@2.9.1` (already in `node_modules`): see the Medium finding. One Medium and three Low findings. `diff_hash` is the staged diff excluding `.code-reviews/`, matching the previous reviews' convention. The old `brainx-review.md` belonged to the already-committed M2 work and is replaced by this fresh review.

## Findings

### Critical (0)

### High (0)

### Medium (1)
- **packages/ha-card/src/yaml.ts:22** — Strings with a line break produce YAML that does not parse. `ProjectSchema.name` is `z.string().min(1)` and the API's `name` is only trimmed at the ends, so a project named `"Line1\nLine2"` gives `name: 'Line1` / `Line2'` at column 0, which `yaml@2.9.1` rejects with "Missing closing 'quote". A line of `---` inside the name would end the document instead. Other control characters (for example `\u0007`) are written raw, which the YAML spec does not allow in any scalar. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: The card YAML is meant to be pasted into Home Assistant or written to a file, so one bad project name breaks the whole card. Use a double-quoted scalar with escapes (`\n`, `\t`, `\\`, `\"`, `\xNN`/`\uNNNN` for other control characters) whenever the string has characters outside printable text, or normalise the name to one line in `buildCardConfig`. Add a `yamlScalar('a\nb')` case to the tests that round-trips through a parser.

### Low (3)
- **packages/ha-card/src/index.ts:1** — The header points to `docs/ha-package.md`, which does not exist in the repo (only `docs/spikes/floor3d-card.md` does). *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Add the doc in this milestone or drop the reference until it exists.

- **packages/ha-card/src/config.ts:167** — `leaf.card.degrees ?? DOOR_DEGREES` never falls back: `DoorCardInfo.degrees` is a required `number` and geometry always sets it to 90 (`openings.ts:71`). The exported `DOOR_DEGREES` constant therefore has no effect, and changing it would not change the output, which is misleading. *(maintainability)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Either use `leaf.card.degrees` directly and drop `DOOR_DEGREES`, or make the card config the owner of the angle (`degrees: DOOR_DEGREES`) and stop reading it from geometry. One source of truth is enough.

- **packages/ha-card/src/model.ts:10** — `HA_EXPORT_OPTIONS` is an exported alias of `HA_GLB_OPTIONS` with no stated reason, so the public API has two names for one value from day one. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Keep one name. If the alias exists because callers pass it to `exportGlb`/`buildExportScene` (which take `ExportOptions`), say so in the comment; otherwise remove it from `model.ts` and `index.ts`.

## Reviewed files
- .code-reviews/brainx-review.md (replaced by this file)
- packages/ha-card/package.json
- packages/ha-card/src/config.ts
- packages/ha-card/src/index.ts
- packages/ha-card/src/model.ts
- packages/ha-card/src/yaml.ts (output checked with `yaml@2.9.1`)
- packages/ha-card/test/card.test.ts (run: 13/13 pass)
- packages/ha-card/test/golden/rich.yaml
- packages/ha-card/test/golden/two-floor.yaml
- packages/ha-card/tsconfig.build.json
- packages/ha-card/tsconfig.json
- pnpm-lock.yaml (skimmed: adds the `packages/ha-card` importer only, no new external packages)
