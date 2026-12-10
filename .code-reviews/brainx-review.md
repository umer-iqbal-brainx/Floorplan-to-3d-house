---
diff_hash: bb3d4d88e1b80415bf92bfd768b7d119fc3ce23221c4aeeb7d3d106e4580c00b
reviewed_at: 2026-12-10T15:22:11Z
---

## Summary

Stack: NestJS (apps/api, `@nestjs/core`). Scope: all changes (option b; everything already staged with `git add -A`). Fresh review: the previous `brainx-review.md` (for e7c293b) is staged as deleted, so no prior findings carry over.

Fixes the Critical item from `docs/security/ha-token-review.md`: the API listened on `0.0.0.0`, so anyone on the LAN could send spoofed headers past `SameOriginGuard` and read the decrypted HA token.
- `config.ts`: new `HOST` env value, blank or unset becomes `127.0.0.1`; exposed as `AppConfig.host`.
- `main.ts`: `app.listen(config.port, config.host)` instead of the hardcoded `'0.0.0.0'`.
- `Dockerfile`: runtime image sets `HOST=0.0.0.0` so the web container can reach the API on the compose network; compose still publishes the port on `127.0.0.1` only (checked `infra/docker-compose.yml:89`, and compose does not override `HOST`).
- `.env.example`, `docs/ha-connect.md`, `docs/security/ha-token-review.md`: document the default and mark the finding fixed.
- Tests: default `127.0.0.1`, explicit `0.0.0.0`, whitespace falls back to default.

Checked for regressions: e2e tests already listen on `127.0.0.1`; the Vite dev proxy targets `http://localhost:<port>`, which still connects on Node 20+ (happy eyeballs falls back from `::1` to `127.0.0.1`). The fix is correct for the documented run modes. Two Low items remain.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (2)
- **apps/api/Dockerfile:20** — The image bakes in `HOST=0.0.0.0`, so the API is only loopback-safe when run through `infra/docker-compose.yml`. Running the image any other way (`docker run -p 3000:3000 ...`, another compose file, a cloud host) publishes it on all interfaces and reopens the token-read hole the security review describes. The docs warn against `HOST=0.0.0.0` "outside Docker" but say nothing about publishing this image's port beyond loopback. *(security)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Low because the app is documented as local Docker only and compose is the supported path. Fix by adding one sentence to `docs/ha-connect.md` (and the Dockerfile comment) saying the image must only be published on `127.0.0.1`, e.g. `-p 127.0.0.1:3000:3000`.
- **apps/api/src/config.ts:11** — `HOST` accepts any string. A typo (e.g. `127.0.0.l` or a hostname that does not resolve) passes config validation and only fails later at `app.listen` with a raw `ENOTFOUND`/`EADDRNOTAVAIL`, unlike the other env values, which fail in `loadConfig` with a clear message. *(consistency)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Boot still fails, so no silent misbehavior, hence Low. Optional fix: refine with `net.isIP(v) !== 0 || v === 'localhost'` (or `z.union([z.ipv4(), z.ipv6(), z.literal('localhost')])`) before the default transform.

## Reviewed files
- apps/api/.env.example
- apps/api/Dockerfile
- apps/api/src/config.ts
- apps/api/src/main.ts
- apps/api/test/config.test.ts
- docs/ha-connect.md
- docs/security/ha-token-review.md
- .code-reviews/brainx-review.md (deletion of the previous review only, not reviewed)
