import {
  HA_VAULT_HEADER,
  HA_VAULT_HEADER_VALUE,
  type HaConnectionInfo,
  type HaConnectionSecret,
  type HaConnectionStatus,
  type HaCredentials,
} from '@floorplan/plan-schema';
import { ApiError } from '../api/client';

const BASE = '/api/v1/ha/connection';

async function call<T>(method: string, path = '', body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      [HA_VAULT_HEADER]: HA_VAULT_HEADER_VALUE,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = undefined;
  }
  if (!res.ok) throw new ApiError(res.status, parsed);
  return parsed as T;
}

/** The app's credential vault (API, AES-256-GCM at rest). See docs/ha-connect.md. */
export const vault = {
  status: () => call<HaConnectionStatus>('GET'),
  save: (haUrl: string, credentials: HaCredentials) =>
    call<HaConnectionInfo>('PUT', '', { haUrl, credentials }),
  credentials: () => call<HaConnectionSecret>('POST', '/credentials'),
  remove: () => call<void>('DELETE'),
};

export type Vault = typeof vault;
