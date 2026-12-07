import {
  ERR_CANNOT_CONNECT,
  ERR_CONNECTION_LOST,
  ERR_INVALID_AUTH,
  ERR_INVALID_AUTH_CALLBACK,
  ERR_INVALID_HTTPS_TO_HTTP,
} from 'home-assistant-js-websocket';

export type HaProblemCode =
  | 'unreachable'
  | 'cors'
  | 'auth'
  | 'https-to-http'
  | 'login-callback'
  | 'not-admin'
  | 'integration-missing'
  | 'yaml-dashboard'
  | 'auto-dashboard'
  | 'too-large'
  | 'vault'
  | 'not-connected'
  | 'unknown';

/**
 * A Home Assistant problem with a message the user can act on. Messages never contain tokens:
 * they are built here from codes, or taken from HA's own error text, which has none.
 */
export class HaProblem extends Error {
  constructor(
    readonly code: HaProblemCode,
    message: string,
  ) {
    super(message);
    this.name = 'HaProblem';
  }
}

const origin = () => (typeof location === 'undefined' ? 'this app' : location.origin);

export const corsProblem = (haUrl: string) =>
  new HaProblem(
    'cors',
    `Home Assistant at ${haUrl} refused requests from ${origin()}. Add ${origin()} to http: cors_allowed_origins in configuration.yaml and restart Home Assistant.`,
  );

export const authProblem = () =>
  new HaProblem(
    'auth',
    'Home Assistant rejected the credentials: the login expired or the token was deleted. Connect again.',
  );

export const notConnected = () =>
  new HaProblem('not-connected', 'Not connected to Home Assistant. Connect first.');

/** Turns anything thrown by home-assistant-js-websocket, fetch or the WebSocket API into a HaProblem. */
export function toHaProblem(err: unknown, haUrl = 'Home Assistant'): HaProblem {
  if (err instanceof HaProblem) return err;
  switch (err) {
    case ERR_INVALID_AUTH:
      return authProblem();
    case ERR_CANNOT_CONNECT:
    case ERR_CONNECTION_LOST:
      return new HaProblem(
        'unreachable',
        `Cannot reach Home Assistant at ${haUrl}. Check that it is running and the URL is right.`,
      );
    case ERR_INVALID_HTTPS_TO_HTTP:
      return new HaProblem(
        'https-to-http',
        'This page is served over https and Home Assistant over http; the browser blocks that. Use the same scheme for both.',
      );
    case ERR_INVALID_AUTH_CALLBACK:
      return new HaProblem(
        'login-callback',
        'The Home Assistant login could not be completed (the login link was stale or for another server). Start the login again.',
      );
  }
  // fetch() network failure: unreachable or blocked by CORS. The browser does not say which.
  if (err instanceof TypeError) {
    return new HaProblem(
      'unreachable',
      `Cannot reach Home Assistant at ${haUrl}, or it blocked this page (CORS). Check that it is running and that ${origin()} is in http: cors_allowed_origins.`,
    );
  }
  // WebSocket API error result: { code, message }
  if (err && typeof err === 'object' && 'code' in err) {
    const { code, message } = err as { code: unknown; message?: unknown };
    if (code === 'unauthorized') {
      return new HaProblem('not-admin', 'This needs a Home Assistant administrator account.');
    }
    return new HaProblem('unknown', `Home Assistant said: ${String(message ?? code)}`);
  }
  if (err instanceof Error) return new HaProblem('unknown', err.message);
  return new HaProblem('unknown', 'Unexpected error talking to Home Assistant');
}
