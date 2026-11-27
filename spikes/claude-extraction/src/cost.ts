// USD per million tokens. Source: claude-api skill model table (cached 2026-11-03).
// UNVERIFIED against the live pricing page; check https://platform.claude.com/docs/en/about-claude/pricing
// before quoting these numbers anywhere outside this spike.
const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};

export interface UsageLike {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** Cost in USD, or null if the model is not in the table (e.g. a fallback model served the turn). */
export function costUsd(model: string, u: UsageLike): number | null {
  const p = PRICES[model];
  if (!p) return null;
  return (
    (u.input_tokens * p.input +
      u.output_tokens * p.output +
      (u.cache_read_input_tokens ?? 0) * p.cacheRead +
      (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) / 1e6
  );
}
