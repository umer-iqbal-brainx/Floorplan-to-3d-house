---
diff_hash: 5983d1bf80b9a3938f7488c99916cb19ae6f89d37e4d05448c2abae37c2174d6
reviewed_at: 2026-12-10T15:46:23Z
---

## Summary

Stack: NestJS (apps/api, `@nestjs/core`). Scope: all changes (option b; everything already staged with `git add -A`). Fresh review: the previous `brainx-review.md` (for df3d5b6) is staged as deleted, so no prior findings carry over.

Adds a boot-time warning when the API listens on a non-loopback address outside a container, as defense in depth for the C1 fix (HA token readable from the LAN).
- `config.ts`: new `isLoopbackHost` (127.0.0.0/8, `::1`, `localhost`, case-insensitive) and `exposedHostWarning(host, inContainer)`, which returns the warning text or null.
- `main.ts`: detects a container via `/.dockerenv` and logs the warning through Nest `Logger` before `app.listen`. Boot behavior is otherwise unchanged; it warns, it does not refuse.
- Tests: loopback forms, container suppression, `0.0.0.0` and a LAN IP both warn.
- `docs/security/ha-token-review.md`: clarifies the review was read-only and notes the new warning.

Checked: `HOST` is already validated with `isIP`/`localhost` in `EnvSchema`, so the regex only ever sees valid addresses; the referenced `docs/ha-connect.md` exists and already says never to publish the container port beyond loopback. Known limits, not raised as findings: `/.dockerenv` is Docker-specific (Podman would get a harmless false warning), and inside Docker the warning cannot see how the port is published, so `docker run -p 3000:3000` stays silent; the Dockerfile comment and docs cover that case. One Low item.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (1)
- **apps/api/src/config.ts:136** — `isLoopbackHost` only matches the canonical `::1`. Other valid IPv6 loopback spellings that pass the `isIP` check, such as `0:0:0:0:0:0:0:1` or the IPv4-mapped `::ffff:127.0.0.1`, return false, so `exposedHostWarning` logs a "reachable from the network" warning for an address that is loopback-only. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Low because it errs toward warning (no security impact) and these spellings are unusual in `HOST`. Optional fix: normalize before comparing, e.g. strip a `::ffff:` prefix and treat any IPv6 that `new net.SocketAddress({ address: h, family: 'ipv6' })` / `net.BlockList` with `addSubnet('::1', 128, 'ipv6')` and `addSubnet('127.0.0.0', 8, 'ipv4')` reports as loopback; or simply document that only `::1` is recognized.

## Reviewed files
- apps/api/src/config.ts
- apps/api/src/main.ts
- apps/api/test/config.test.ts
- docs/security/ha-token-review.md
- .code-reviews/brainx-review.md (deletion of the previous review only, not reviewed)
