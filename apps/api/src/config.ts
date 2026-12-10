import { BlockList, isIP } from 'node:net';
import { z } from 'zod';
import { parseVaultKey } from './ha/vault.crypto.js';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  /**
   * Address to listen on. Loopback by default: the app has no login and the HA vault hands out
   * the decrypted token, so the API must not be reachable from the network. The Docker image sets
   * 0.0.0.0 (the port is published on 127.0.0.1 only).
   */
  HOST: z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? v.trim() : '127.0.0.1'))
    .refine((v) => isIP(v) !== 0 || v === 'localhost', 'Expected an IP address or localhost'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  MINIO_ENDPOINT: z.string().min(1),
  MINIO_PORT: z.coerce.number().int().min(1).max(65535).default(9000),
  MINIO_USE_SSL: z.enum(['true', 'false']).default('false'),
  MINIO_ACCESS_KEY: z.string().min(1),
  MINIO_SECRET_KEY: z.string().min(8),
  MINIO_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, 'Invalid S3 bucket name'),
  /** Hostnames the app is opened by; the HA vault refuses any other Host (DNS rebinding). */
  HA_VAULT_HOSTS: z
    .string()
    .optional()
    .transform((v) =>
      (v?.trim() ? v : 'localhost,127.0.0.1,[::1]')
        .split(',')
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean),
    ),
  /** Home Assistant credential vault key. Optional: without it the HA connection is disabled. */
  HA_TOKEN_KEY: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v.trim() === '') return null;
      const key = parseVaultKey(v);
      if (!key) {
        ctx.addIssue({
          code: 'custom',
          message: 'Expected 32 bytes as base64 (openssl rand -base64 32) or 64 hex digits',
        });
        return z.NEVER;
      }
      return key;
    }),
  /** Anthropic API key for AI plan reading. Optional: without it (and the bridge) AI reading is off. */
  ANTHROPIC_API_KEY: z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? v.trim() : null)),
  /** Local claude-bridge for testing without a key (used only when ANTHROPIC_API_KEY is empty). */
  CLAUDE_BRIDGE_URL: z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? v.trim() : null))
    .pipe(z.url({ protocol: /^https?$/ }).nullable()),
  CLAUDE_BRIDGE_SECRET: z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? v.trim() : null)),
  /** Per Claude call. A two-pass read at high effort usually takes 1 to 3 minutes. */
  AI_TIMEOUT_SECONDS: z.coerce.number().int().min(10).max(3600).default(600),
  /** Review pass (pass 2) with the overlay image. On by default (Spike C). */
  AI_REVIEW_PASS: z.enum(['true', 'false']).default('true'),
});

export interface AppConfig {
  port: number;
  /** Listen address (HOST, default 127.0.0.1). */
  host: string;
  databaseUrl: string;
  minio: {
    endPoint: string;
    port: number;
    useSSL: boolean;
    accessKey: string;
    secretKey: string;
    bucket: string;
  };
  /** AES-256 key for the HA credential vault, or null when HA_TOKEN_KEY is not set. */
  haTokenKey: Buffer | null;
  /** Hostnames allowed in Host/Origin for the HA vault routes. */
  haVaultHosts: string[];
  /** AI plan reading. Secrets here are never logged. */
  ai: {
    anthropicApiKey: string | null;
    bridgeUrl: string | null;
    bridgeSecret: string | null;
    timeoutMs: number;
    reviewPass: boolean;
  };
}

/** Injection token for {@link AppConfig}. */
export const APP_CONFIG = Symbol('APP_CONFIG');

/** Parses and validates the environment. Throws with every problem listed (values are never echoed). */
export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const result = EnvSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n  ${problems.join('\n  ')}`);
  }
  const e = result.data;
  return {
    port: e.PORT,
    host: e.HOST,
    databaseUrl: e.DATABASE_URL,
    minio: {
      endPoint: e.MINIO_ENDPOINT,
      port: e.MINIO_PORT,
      useSSL: e.MINIO_USE_SSL === 'true',
      accessKey: e.MINIO_ACCESS_KEY,
      secretKey: e.MINIO_SECRET_KEY,
      bucket: e.MINIO_BUCKET,
    },
    haTokenKey: e.HA_TOKEN_KEY,
    haVaultHosts: e.HA_VAULT_HOSTS,
    ai: {
      anthropicApiKey: e.ANTHROPIC_API_KEY,
      bridgeUrl: e.CLAUDE_BRIDGE_URL,
      bridgeSecret: e.CLAUDE_BRIDGE_SECRET,
      timeoutMs: e.AI_TIMEOUT_SECONDS * 1000,
      reviewPass: e.AI_REVIEW_PASS === 'true',
    },
  };
}

const LOOPBACK = new BlockList();
LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addSubnet('::1', 128, 'ipv6');
LOOPBACK.addSubnet('::ffff:127.0.0.0', 104, 'ipv6');

/** True for localhost and loopback addresses in any spelling (127.0.0.0/8, ::1, ::ffff:127.x). */
export function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === 'localhost') return true;
  const family = isIP(h);
  return family !== 0 && LOOPBACK.check(h, family === 4 ? 'ipv4' : 'ipv6');
}

/**
 * Boot warning when the API listens beyond loopback outside a container (where compose publishes
 * the port on 127.0.0.1 only). Null when there is nothing to warn about.
 */
export function exposedHostWarning(host: string, inContainer: boolean): string | null {
  if (inContainer || isLoopbackHost(host)) return null;
  return `HOST=${host} makes the API reachable from the network. The app has no login and the Home Assistant vault returns the decrypted token: use HOST=127.0.0.1 (see docs/ha-connect.md).`;
}
