/**
 * Home Assistant connection vault API (`/api/v1/ha/connection`), shared by web and API.
 * The API stores the HA URL plus the credential encrypted (AES-256-GCM) and hands it back only
 * to the app's own page. See docs/ha-connect.md.
 */
import { z } from 'zod';

/** Header every vault request must carry. A custom header forces a CORS preflight, which the
 * API never answers, so other origins cannot call the vault from a browser. */
export const HA_VAULT_HEADER = 'X-Floorplan-Client';
export const HA_VAULT_HEADER_VALUE = 'web';

/** WHATWG URL (browser and Node). Declared here because this package uses neither DOM nor Node types. */
interface ParsedUrl {
  protocol: string;
  username: string;
  password: string;
  pathname: string;
  search: string;
  hash: string;
  origin: string;
}
const UrlCtor = (globalThis as unknown as { URL: new (input: string) => ParsedUrl }).URL;

/**
 * HA base URL: http(s) origin only (no path, query, fragment or user info). Normalised to
 * `URL.origin`, so `http://localhost:8123/` becomes `http://localhost:8123`.
 */
export const HaUrlSchema = z
  .string()
  .max(2048)
  .transform((value, ctx) => {
    let url: ParsedUrl;
    try {
      url = new UrlCtor(value.trim());
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Expected a URL like http://localhost:8123' });
      return z.NEVER;
    }
    const pathOk = url.pathname === '/' || url.pathname === '';
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      !pathOk ||
      url.search ||
      url.hash
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Expected only scheme, host and port, like http://localhost:8123',
      });
      return z.NEVER;
    }
    return url.origin;
  });

/** Opaque credential strings: printable ASCII, no whitespace. Never echoed in errors. */
const secret = z
  .string()
  .min(16)
  .max(4096)
  .regex(/^[\x21-\x7e]+$/, 'Unexpected characters');

/** Either a long-lived access token, or the refresh token of HA's login flow. */
export const HaCredentialsSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('token'), token: secret }),
  z.strictObject({
    type: z.literal('login'),
    refreshToken: secret,
    /** OAuth client id used for the login, the web app's own origin plus `/`. */
    clientId: z.url({ protocol: /^https?$/ }).max(2048),
  }),
]);

export const SaveHaConnectionBodySchema = z.strictObject({
  haUrl: HaUrlSchema,
  credentials: HaCredentialsSchema,
});

export type HaCredentials = z.infer<typeof HaCredentialsSchema>;
export type HaAuthType = HaCredentials['type'];
export type SaveHaConnectionBody = z.input<typeof SaveHaConnectionBodySchema>;

/** What the vault says about the stored connection. Never contains the credential. */
export interface HaConnectionInfo {
  haUrl: string;
  authType: HaAuthType;
  updatedAt: string;
}

/** `GET /api/v1/ha/connection`. `connection` is null when nothing is stored. `vaultReady` is
 * false when the API has no `HA_TOKEN_KEY`. */
export interface HaConnectionStatus {
  vaultReady: boolean;
  connection: HaConnectionInfo | null;
}

/** `POST /api/v1/ha/connection/credentials`: the decrypted credential for the app's page. */
export interface HaConnectionSecret extends HaConnectionInfo {
  credentials: HaCredentials;
}
