# Spike C: Claude floor plan extraction

Standalone package (not in the pnpm workspace). Node 20+.

```bash
npm install
cp .env.example .env        # add ANTHROPIC_API_KEY, never commit it
npm test                     # post-processing + scoring unit tests, no API calls
npx tsx src/synth.ts         # regenerate synthetic plans + exact ground truth in samples/
npx tsx src/extract.ts samples/synth-a.png --pass2            # paid: calls claude-opus-5-5
npx tsx src/extract.ts samples/private/x.jpg --type listing --pass2
npx tsx src/reprocess.ts out/synth-a                          # redo post-processing, no API call
npx tsx src/score.ts                                          # table for every samples/*.gt.json
npx tsx src/preview3d.ts out/floor1 out/floor2 out/floor3     # quick 3D preview, out/preview3d.html (serve over http)
```

- `src/prompt.ts` reads the system prompt, user messages and schema from `docs/ai-extraction-prompt.md`; the doc is the single source.
- `tools/trace.html` hand-traces ground truth walls (open in a browser, export JSON to `samples/<name>.gt.json`).
- Data rule: only sample, public or BrainX-owned plans go to the API. Plans that may not be committed go in `samples/private/` (gitignored).
- Results: `docs/spikes/claude-extraction.md`.
