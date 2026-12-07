import { HA_VAULT_HEADER, HA_VAULT_HEADER_VALUE } from '@floorplan/plan-schema';
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config.js';

/** Browser-set values that mean the request came from this app's own page (or no page). */
const SAME_SITE_FETCH = new Set(['same-origin', 'none']);

type Headers = Record<string, string | string[] | undefined>;

/** Hostname of a `Host` header value (`localhost:8080`, `[::1]:8080`), lowercased, no port. */
export function hostnameOf(host: string): string | null {
  const m = /^(\[[0-9a-f:.]+\]|[^:[\]]+)(?::\d{1,5})?$/i.exec(host.trim());
  return m ? m[1]!.toLowerCase() : null;
}

/** Hostname of an `Origin` header value, or null if it is not a URL. */
function originHostname(origin: string): string | null {
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Only the app's own page may use the vault. The app has no login (single user, local Docker),
 * so this is the boundary until auth exists:
 * - `Host` (and `Origin`, when sent) must be an allowed hostname (HA_VAULT_HOSTS, default
 *   localhost, 127.0.0.1, [::1]). This stops DNS rebinding: a page on another name that resolves
 *   to 127.0.0.1 sends its own name as Host.
 * - The custom header forces a CORS preflight for any other origin, and the API never answers
 *   preflights, so a cross-origin page cannot send the request.
 * - `Sec-Fetch-Site`, when the browser sends it, must say same-origin.
 * Non-browser clients on the machine can still call it; docs/ha-connect.md says so.
 */
@Injectable()
export class SameOriginGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const { headers } = context.switchToHttp().getRequest<{ headers: Headers }>();
    const allowed = this.config.haVaultHosts;
    const host = typeof headers.host === 'string' ? hostnameOf(headers.host) : null;
    if (!host || !allowed.includes(host)) {
      throw new ForbiddenException('Host not allowed');
    }
    const origin = headers.origin;
    if (typeof origin === 'string') {
      const o = originHostname(origin);
      if (!o || !allowed.includes(o)) throw new ForbiddenException('Origin not allowed');
    }
    if (headers[HA_VAULT_HEADER.toLowerCase()] !== HA_VAULT_HEADER_VALUE) {
      throw new ForbiddenException('Missing app header');
    }
    const site = headers['sec-fetch-site'];
    if (typeof site === 'string' && !SAME_SITE_FETCH.has(site)) {
      throw new ForbiddenException('Cross-site request refused');
    }
    return true;
  }
}
