---
diff_hash: 30881aaa799ddd8213d81d12bdcfc5b7bfdbaa068ef18e1f024966b79f3fa532
reviewed_at: 2026-11-27T12:35:21Z
---

## Summary

Adds the Spike B write-up (`docs/spikes/ha-push.md`) and updates the HA push spike page: the floor3d-card template now uses the draft keys from Spike A, the own dashboard url_path is a constant, and a push to that dashboard with no stored config (`config_not_found`) now starts from `{"views": []}` instead of failing. Other dashboards in that state are still refused.

Stack: no marker matched at the repo root (monorepo with `ha/` Python integration and `spikes/ha-push` Vite + TypeScript page, no React/NestJS/Express). Generic review applied.

The fallback logic is correct: non-`config_not_found` errors are rethrown, auto-generated dashboards other than our own are refused, and the read still happens before the upload, so no orphan upload. The doc matches the code (dashboard name, add/replace rules, `?v=` cache busting) and contains no em dashes, secrets, or client data.

## Findings

### Critical (0)

### High (0)

### Medium (0)

### Low (1)
- **spikes/ha-push/src/main.ts:245** — The empty-config fallback treats any dashboard with url_path `floorplan-3d` as owned by this tool. If a user already had a dashboard at that path that was still auto-generated, the push would save over its generated view. *(correctness)*
  - status: open
  - dev_reasoning: N/A
  - ai_reasoning: Ownership is inferred from the url_path alone. The path is tool-specific, so the chance of a collision is low, and this is a spike page. For M3, record ownership another way (for example, the dashboard id returned by `lovelace/dashboards/create`, or a check of the dashboard's title/icon from `lovelace/dashboards/list`) before replacing an auto-generated config.

## Reviewed files
- docs/spikes/ha-push.md
- spikes/ha-push/src/main.ts
- .code-reviews/brainx-review.md (previous review file removal, not reviewed)
