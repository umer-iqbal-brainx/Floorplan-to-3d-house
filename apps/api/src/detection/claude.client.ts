/**
 * The one place that talks to Claude. Two backends:
 *   - `api`: the Anthropic API with `ANTHROPIC_API_KEY` (claude-opus-5-5, structured outputs,
 *     refusal fallback). Reports token usage and cost.
 *   - `bridge`: a local claude-bridge proxy (`CLAUDE_BRIDGE_URL`) for testing without a key, as
 *     in Spike C. It runs the user's signed-in Claude Code, so it reports no token usage.
 * The key is never logged and never leaves this module except in the SDK's request header.
 */
import Anthropic from '@anthropic-ai/sdk';
import type {
  BetaContentBlockParam,
  BetaMessage,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { costUsd } from './cost.js';
import type { SentMediaType } from './image.js';

export const MODEL = 'claude-opus-5-5';

export interface ClaudeRequest {
  system: string;
  schema: Record<string, unknown>;
  /** Image blocks first, then the text, as the prompt doc says. */
  images: { data: Buffer; mediaType: SentMediaType }[];
  text: string;
  signal?: AbortSignal;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
}

export interface ClaudeReply {
  /** Model that answered (the fallback model if the first one declined). */
  model: string;
  /** Parsed JSON answer (shape checked by the caller). */
  json: unknown;
  /** `null` through claude-bridge, which does not report usage. */
  usage: TokenUsage | null;
  /** USD at list price, `null` when usage or the model's price is unknown. */
  costUsd: number | null;
  latencyMs: number;
  fallbackRan: boolean;
}

/** Failure with a message that is safe to show the user (no key, no raw response). */
export class ExtractionError extends Error {
  constructor(
    message: string,
    readonly kind: 'timeout' | 'auth' | 'rate_limit' | 'refused' | 'bad_answer' | 'upstream',
  ) {
    super(message);
    this.name = 'ExtractionError';
  }
}

export interface ClaudeClient {
  readonly backend: 'api' | 'bridge';
  call(req: ClaudeRequest): Promise<ClaudeReply>;
}

/** Injection token for the {@link ClaudeClient}; `null` when no backend is configured. */
export const CLAUDE_CLIENT = Symbol('CLAUDE_CLIENT');

export class AnthropicClaudeClient implements ClaudeClient {
  readonly backend = 'api' as const;
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    private readonly timeoutMs: number,
  ) {
    // The SDK retries connection errors, 408, 409, 429 and 5xx twice by itself.
    this.client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 2 });
  }

  async call(req: ClaudeRequest): Promise<ClaudeReply> {
    const content: BetaContentBlockParam[] = [
      ...req.images.map((img): BetaContentBlockParam => ({
        type: 'image',
        source: { type: 'base64', media_type: img.mediaType, data: img.data.toString('base64') },
      })),
      { type: 'text', text: req.text },
    ];
    const t0 = Date.now();
    let msg: BetaMessage;
    try {
      // Streaming: high effort plus a large max_tokens can outlast a plain request's HTTP timeout.
      const stream = this.client.beta.messages.stream(
        {
          model: MODEL,
          max_tokens: 64000,
          // Refusal fallback, routed by refusal category.
          // Docs: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          // Adaptive is the only thinking mode on Opus 5.5.
          // Docs: https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking
          thinking: { type: 'adaptive' },
          output_config: {
            // Docs: https://platform.claude.com/docs/en/build-with-claude/effort
            effort: 'high',
            // Docs: https://platform.claude.com/docs/en/build-with-claude/structured-outputs
            format: { type: 'json_schema', schema: req.schema },
          },
          system: req.system,
          messages: [{ role: 'user', content }],
        },
        { signal: req.signal, timeout: this.timeoutMs },
      );
      msg = await stream.finalMessage();
    } catch (err) {
      throw apiError(err);
    }
    const latencyMs = Date.now() - t0;
    const usage: TokenUsage = {
      inputTokens: msg.usage.input_tokens,
      outputTokens: msg.usage.output_tokens,
      cacheReadInputTokens: msg.usage.cache_read_input_tokens ?? 0,
      cacheCreationInputTokens: msg.usage.cache_creation_input_tokens ?? 0,
    };
    const fallbackRan = (msg.usage.iterations ?? []).some((e) => e.type === 'fallback_message');
    if (msg.stop_reason === 'refusal') {
      throw new ExtractionError('Claude declined to read this plan.', 'refused');
    }
    if (msg.stop_reason === 'max_tokens') {
      throw new ExtractionError(
        'The answer was cut off (plan too large to read in one go).',
        'bad_answer',
      );
    }
    if (msg.stop_reason !== 'end_turn') {
      throw new ExtractionError(`Claude stopped unexpectedly (${msg.stop_reason}).`, 'bad_answer');
    }
    const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ExtractionError('Claude returned an answer that is not valid JSON.', 'bad_answer');
    }
    return {
      model: msg.model,
      json,
      usage,
      costUsd: costUsd(msg.model, usage),
      latencyMs,
      fallbackRan,
    };
  }
}

function apiError(err: unknown): Error {
  if (err instanceof Anthropic.APIUserAbortError) {
    return new ExtractionError('The AI reading was cancelled.', 'timeout');
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new ExtractionError('Claude did not answer in time.', 'timeout');
  }
  if (
    err instanceof Anthropic.AuthenticationError ||
    err instanceof Anthropic.PermissionDeniedError
  ) {
    return new ExtractionError(
      'The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.',
      'auth',
    );
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new ExtractionError(
      'The Anthropic API is rate limiting us. Try again in a minute.',
      'rate_limit',
    );
  }
  if (err instanceof Anthropic.BadRequestError) {
    return new ExtractionError(
      `The Anthropic API rejected the request: ${err.message}`,
      'upstream',
    );
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new ExtractionError('Could not reach the Anthropic API.', 'upstream');
  }
  if (err instanceof Anthropic.APIError) {
    return new ExtractionError(`The Anthropic API failed (HTTP ${err.status ?? '?'}).`, 'upstream');
  }
  return err instanceof Error ? err : new Error(String(err));
}

/**
 * Local claude-bridge (`POST /api/chat`), the backend Spike C used. Model alias `opus`; no
 * refusal fallback (the bridge does not say which model answered), no token usage.
 */
export class BridgeClaudeClient implements ClaudeClient {
  readonly backend = 'bridge' as const;

  constructor(
    private readonly baseUrl: string,
    private readonly secret: string | null,
    private readonly timeoutMs: number,
  ) {}

  async call(req: ClaudeRequest): Promise<ClaudeReply> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.secret) headers['x-bridge-secret'] = this.secret;
    const signals = [AbortSignal.timeout(this.timeoutMs)];
    if (req.signal) signals.push(req.signal);
    const t0 = Date.now();
    let res: Response;
    try {
      res = await fetch(new URL('/api/chat', this.baseUrl), {
        method: 'POST',
        headers,
        signal: AbortSignal.any(signals),
        body: JSON.stringify({
          prompt: req.text,
          system: req.system,
          images: req.images.map((i) => ({
            mediaType: i.mediaType,
            data: i.data.toString('base64'),
          })),
          schema: req.schema,
          model: 'opus',
          effort: 'high',
          timeoutMs: this.timeoutMs,
        }),
      });
    } catch (err) {
      const name = (err as Error).name;
      if (name === 'TimeoutError')
        throw new ExtractionError('Claude did not answer in time.', 'timeout');
      if (name === 'AbortError')
        throw new ExtractionError('The AI reading was cancelled.', 'timeout');
      throw new ExtractionError('Could not reach claude-bridge. Is it running?', 'upstream');
    }
    const latencyMs = Date.now() - t0;
    const body = (await res.json().catch(() => ({}))) as { json?: unknown };
    if (!res.ok)
      throw new ExtractionError(`claude-bridge failed (HTTP ${res.status}).`, 'upstream');
    if (body.json === undefined || body.json === null) {
      throw new ExtractionError('claude-bridge returned no JSON answer.', 'bad_answer');
    }
    return {
      model: 'opus (claude-bridge)',
      json: body.json,
      usage: null,
      costUsd: null,
      latencyMs,
      fallbackRan: false,
    };
  }
}
