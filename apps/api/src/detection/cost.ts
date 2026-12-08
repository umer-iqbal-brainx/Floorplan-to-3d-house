/**
 * USD per million tokens, list price. Source: claude-api skill model table (cached 2026-11-03).
 * Check https://platform.claude.com/docs/en/about-claude/pricing before quoting any figure.
 */
const PRICES: Record<
  string,
  { input: number; output: number; cacheRead: number; cacheWrite: number }
> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};

export interface UsageLike {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
}

/** Cost in USD, or `null` if the model is not in the table (for example a fallback model). */
export function costUsd(model: string, u: UsageLike): number | null {
  const p = PRICES[model];
  if (!p) return null;
  return (
    (u.inputTokens * p.input +
      u.outputTokens * p.output +
      u.cacheReadInputTokens * p.cacheRead +
      u.cacheCreationInputTokens * p.cacheWrite) /
    1e6
  );
}
