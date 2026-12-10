import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HaClient, normaliseHaUrl } from './client';
import type { Vault } from './vault';

/** A window with just what HaClient uses. */
function fakeWin(href: string) {
  const url = new URL(href);
  const replaced: string[] = [];
  const storage = new Map<string, string>();
  const win = {
    location: {
      protocol: url.protocol,
      search: url.search,
      hash: url.hash,
      pathname: url.pathname,
    } as Location,
    history: {
      replaceState: (_s: unknown, _t: string, u: string) => void replaced.push(u),
    } as unknown as History,
    sessionStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    } as Storage,
    dispatchEvent: () => true,
  };
  return { win, replaced };
}

const emptyVault = {
  status: async () => ({ vaultReady: true, connection: null }),
  save: async () => {
    throw new Error('not used');
  },
  credentials: async () => {
    throw new Error('not used');
  },
  remove: async () => undefined,
} as unknown as Vault;

describe('HaClient', () => {
  beforeEach(() => {
    vi.stubGlobal('HashChangeEvent', class extends Event {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('removes a stale login code from the URL when no login is in progress', async () => {
    const { win, replaced } = fakeWin('http://app.test/?auth_callback=1&code=secret#/ha');
    const client = new HaClient(emptyVault, win);
    await client.start();
    expect(replaced).toEqual(['/#/ha']);
    expect(client.getSnapshot().status).toMatchObject({ state: 'disconnected' });
  });

  it('leaves a URL without a login code alone', async () => {
    const { win, replaced } = fakeWin('http://app.test/#/ha');
    await new HaClient(emptyVault, win).start();
    expect(replaced).toEqual([]);
  });

  it('says https-to-http, not unreachable, for an http HA from an https page', async () => {
    const { win } = fakeWin('https://app.test/#/ha');
    const client = new HaClient(emptyVault, win);
    // A failed connect reports in the status and returns false, so the page keeps the token.
    expect(await client.connectWithToken('http://ha.test:8123', 'token')).toBe(false);
    expect(client.getSnapshot().status).toMatchObject({
      state: 'disconnected',
      problem: { code: 'https-to-http' },
    });
    await expect(client.startLogin('http://ha.test:8123')).rejects.toMatchObject({
      code: 'https-to-http',
    });
  });
});

describe('normaliseHaUrl', () => {
  it('keeps only the origin of a bare address', () => {
    expect(normaliseHaUrl(' http://localhost:8123/ ')).toBe('http://localhost:8123');
  });

  it('refuses a query, fragment, path or user info instead of dropping it', () => {
    for (const bad of [
      'http://localhost:8123/?x=1',
      'http://localhost:8123/#x',
      'http://localhost:8123/lovelace',
      'http://me:pw@localhost:8123',
      'ftp://localhost:8123',
      '',
    ]) {
      expect(() => normaliseHaUrl(bad), bad).toThrow(/Home Assistant address/);
    }
  });
});
