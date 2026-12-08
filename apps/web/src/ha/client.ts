import type { HaAuthType } from '@floorplan/plan-schema';
import {
  Auth,
  type Connection,
  createConnection,
  createLongLivedTokenAuth,
  ERR_INVALID_HTTPS_TO_HTTP,
  getAuth,
} from 'home-assistant-js-websocket';
import { ApiError } from '../api/client';
import {
  type HaArea,
  type HaDevice,
  type HaEntity,
  type HaEntityEntry,
  type HaState,
  joinEntities,
} from './entities';
import { HaProblem, authProblem, corsProblem, notConnected, toHaProblem } from './errors';
import { type Vault, vault as defaultVault } from './vault';

/** What `GET /api/floorplan3d_push/info` says, or why it could not be read. */
export type IntegrationStatus =
  | { state: 'ok'; isAdmin: boolean; maxUploadBytes: number }
  | { state: 'missing' }
  | { state: 'unknown'; problem: HaProblem };

export type HaStatus =
  | { state: 'loading' }
  | { state: 'disconnected'; vaultReady: boolean; problem?: HaProblem }
  | { state: 'connecting'; haUrl: string }
  | {
      state: 'connected';
      haUrl: string;
      authType: HaAuthType;
      haVersion: string;
      integration: IntegrationStatus;
      /** Set when HA works but the credential could not be stored in the vault. */
      vaultWarning?: string;
    }
  /** A connection is stored but does not work right now (expired login, HA down, CORS). */
  | { state: 'error'; haUrl: string; authType: HaAuthType; problem: HaProblem };

export interface HaEntities {
  loading: boolean;
  list: HaEntity[] | null;
  error: HaProblem | null;
  /** False when the entity registry was not readable (non-admin): areas are then unknown. */
  hasAreas: boolean;
}

export interface HaSnapshot {
  status: HaStatus;
  entities: HaEntities;
}

/** Survives the login redirect: which HA we went to and where in the app to come back to. */
const LOGIN_KEY = 'fp3d-ha-login';
const NO_ENTITIES: HaEntities = { loading: false, list: null, error: null, hasAreas: false };

/**
 * Home Assistant connection for the whole page (one HA, one user). The browser talks to HA
 * directly (WebSocket + fetch); credentials come from and go to the API vault only.
 * Access tokens stay in memory. Nothing here logs or displays a token.
 */
export class HaClient {
  private snapshot: HaSnapshot = { status: { state: 'loading' }, entities: NO_ENTITIES };
  private listeners = new Set<() => void>();
  private auth: Auth | null = null;
  private conn: Connection | null = null;
  private started: Promise<void> | null = null;
  private generation = 0;
  private lastConnected: Extract<HaStatus, { state: 'connected' }> | null = null;

  constructor(
    private readonly store: Vault = defaultVault,
    private readonly win: Pick<
      Window,
      'location' | 'history' | 'sessionStorage' | 'dispatchEvent'
    > = window,
  ) {}

  // --- store plumbing (useSyncExternalStore) -------------------------------------------------

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  getSnapshot = () => this.snapshot;

  private set(next: Partial<HaSnapshot>) {
    this.snapshot = { ...this.snapshot, ...next };
    for (const cb of this.listeners) cb();
  }

  private setEntities(next: Partial<HaEntities>) {
    this.set({ entities: { ...this.snapshot.entities, ...next } });
  }

  // --- lifecycle -------------------------------------------------------------------------------

  /** Finishes a login redirect, or reconnects with the stored credential. Runs once. */
  start(): Promise<void> {
    this.started ??= this.boot();
    return this.started;
  }

  private async boot() {
    const pending = this.readLoginState();
    const callback = new URLSearchParams(this.win.location.search).has('auth_callback');
    if (pending && callback) {
      await this.finishLogin(pending);
      return;
    }
    // A callback with no login in progress (new tab, cleared storage): its single-use code must
    // not stay in the address bar or history.
    if (callback) this.cleanCallbackUrl(this.win.location.hash);
    await this.resume();
  }

  /** Reconnects with what the vault holds. */
  async resume(): Promise<void> {
    const gen = ++this.generation;
    // Never keep a second socket (and its reconnect loop) alive next to the new one.
    this.closeConnection();
    let status;
    try {
      status = await this.store.status();
    } catch (err) {
      if (gen !== this.generation) return;
      // The API is unreachable: the key may well be set, the problem message says what failed.
      this.set({ status: { state: 'disconnected', vaultReady: true, problem: vaultProblem(err) } });
      return;
    }
    if (gen !== this.generation) return;
    if (!status.connection) {
      this.set({ status: { state: 'disconnected', vaultReady: status.vaultReady } });
      return;
    }
    const { haUrl, authType } = status.connection;
    this.set({ status: { state: 'connecting', haUrl } });
    try {
      const secret = await this.store.credentials();
      const c = secret.credentials;
      const auth =
        c.type === 'token'
          ? createLongLivedTokenAuth(secret.haUrl, c.token)
          : new Auth({
              hassUrl: secret.haUrl,
              clientId: c.clientId,
              refresh_token: c.refreshToken,
              access_token: '',
              expires: 0,
              expires_in: 0,
            });
      await this.open(auth, authType, gen);
    } catch (err) {
      if (gen !== this.generation) return;
      this.set({
        status: { state: 'error', haUrl, authType, problem: problemFor(err, haUrl) },
      });
    }
  }

  /**
   * Connects with a long-lived access token, then stores it in the vault. True when connected;
   * a failure is reported in the status, not thrown.
   */
  async connectWithToken(haUrl: string, token: string): Promise<boolean> {
    const url = normaliseHaUrl(haUrl);
    const gen = ++this.generation;
    this.closeConnection();
    this.set({ status: { state: 'connecting', haUrl: url }, entities: NO_ENTITIES });
    try {
      mixedContent(this.win, url);
      await this.open(createLongLivedTokenAuth(url, token.trim()), 'token', gen);
    } catch (err) {
      if (gen !== this.generation) return false;
      this.set({
        status: { state: 'disconnected', vaultReady: true, problem: problemFor(err, url) },
      });
      return false;
    }
    await this.persist(url, { type: 'token', token: token.trim() }, gen);
    return gen === this.generation && this.snapshot.status.state === 'connected';
  }

  /**
   * Starts Home Assistant's own login (OAuth with PKCE). The page navigates to HA and comes back
   * with `?auth_callback=1`; {@link start} finishes it. `client_id` is this app's origin.
   */
  async startLogin(haUrl: string): Promise<void> {
    const url = normaliseHaUrl(haUrl);
    // The browser blocks the probe below as mixed content: say why rather than "cannot reach".
    mixedContent(this.win, url);
    // Do not navigate to an address that does not answer: an opaque request only fails when
    // the server cannot be reached.
    try {
      await fetch(`${url}/manifest.json`, { mode: 'no-cors', cache: 'no-store' });
    } catch {
      throw new HaProblem(
        'unreachable',
        `Cannot reach Home Assistant at ${url}. Check that it is running and the address is right.`,
      );
    }
    this.win.sessionStorage.setItem(
      LOGIN_KEY,
      JSON.stringify({ haUrl: url, hash: this.win.location.hash }),
    );
    try {
      // With no stored tokens getAuth redirects and never resolves.
      await getAuth({ hassUrl: url, loadTokens: async () => null });
    } catch (err) {
      this.win.sessionStorage.removeItem(LOGIN_KEY);
      throw problemFor(err, url);
    }
  }

  private async finishLogin(pending: { haUrl: string; hash: string }) {
    const gen = ++this.generation;
    const { haUrl, hash } = pending;
    this.win.sessionStorage.removeItem(LOGIN_KEY);
    this.set({ status: { state: 'connecting', haUrl } });
    let auth: Auth;
    try {
      auth = await getAuth({ hassUrl: haUrl, limitHassInstance: true });
    } catch (err) {
      this.cleanCallbackUrl(hash);
      this.set({
        status: { state: 'disconnected', vaultReady: true, problem: problemFor(err, haUrl) },
      });
      return;
    }
    // The code in the URL is single use; do not leave it in history.
    this.cleanCallbackUrl(hash);
    try {
      await this.open(auth, 'login', gen);
    } catch (err) {
      await auth.revoke().catch(() => undefined);
      if (gen !== this.generation) return;
      this.set({
        status: { state: 'disconnected', vaultReady: true, problem: problemFor(err, haUrl) },
      });
      return;
    }
    await this.persist(
      haUrl,
      { type: 'login', refreshToken: auth.data.refresh_token, clientId: auth.data.clientId ?? '' },
      gen,
    );
  }

  private cleanCallbackUrl(hash: string) {
    const { pathname } = this.win.location;
    this.win.history.replaceState(null, '', `${pathname}${hash}`);
    // replaceState fires no hashchange; the hash router listens for it.
    this.win.dispatchEvent(new HashChangeEvent('hashchange'));
  }

  private readLoginState(): { haUrl: string; hash: string } | null {
    try {
      const raw = this.win.sessionStorage.getItem(LOGIN_KEY);
      const v = raw ? (JSON.parse(raw) as { haUrl?: unknown; hash?: unknown }) : null;
      return v && typeof v.haUrl === 'string'
        ? { haUrl: v.haUrl, hash: typeof v.hash === 'string' ? v.hash : '' }
        : null;
    } catch {
      return null;
    }
  }

  private async open(auth: Auth, authType: HaAuthType, gen: number) {
    if (auth.expired) await auth.refreshAccessToken();
    const conn = await createConnection({ auth, setupRetry: 0 });
    if (gen !== this.generation) {
      conn.close();
      return;
    }
    this.auth = auth;
    this.conn = conn;
    conn.addEventListener('disconnected', () => {
      const s = this.snapshot.status;
      if (this.conn !== conn || s.state !== 'connected') return;
      this.set({
        status: {
          state: 'error',
          haUrl: s.haUrl,
          authType: s.authType,
          problem: new HaProblem(
            'unreachable',
            'Lost the connection to Home Assistant. Reconnecting when it is back...',
          ),
        },
      });
    });
    conn.addEventListener('ready', () => {
      if (this.conn !== conn) return;
      const s = this.snapshot.status;
      // Reconnected after a drop: back to connected with the facts from the first connect.
      if (s.state === 'error' && s.problem.code === 'unreachable') {
        if (this.lastConnected)
          this.set({ status: { ...this.lastConnected, haVersion: conn.haVersion } });
      }
      void this.refreshEntities();
    });
    conn.addEventListener('reconnect-error', () => {
      if (this.conn !== conn) return;
      this.set({
        status: { state: 'error', haUrl: auth.data.hassUrl, authType, problem: authProblem() },
      });
    });
    const integration = await this.checkIntegration();
    if (gen !== this.generation) return;
    const connectedStatus: Extract<HaStatus, { state: 'connected' }> = {
      state: 'connected',
      haUrl: auth.data.hassUrl,
      authType,
      haVersion: conn.haVersion,
      integration,
    };
    this.lastConnected = connectedStatus;
    this.set({ status: connectedStatus });
    void this.refreshEntities();
  }

  private async persist(
    haUrl: string,
    credentials: Parameters<Vault['save']>[1],
    gen: number,
  ): Promise<void> {
    // A newer connect, resume or disconnect replaced this attempt: do not store its credential.
    if (gen !== this.generation) return;
    try {
      await this.store.save(haUrl, credentials);
    } catch (err) {
      const s = this.snapshot.status;
      if (gen !== this.generation || s.state !== 'connected') return;
      const vaultWarning = `Connected for this page only: ${vaultProblem(err).message}`;
      // Also in the status restored after a reconnect: the credential is still not saved.
      if (this.lastConnected) this.lastConnected = { ...this.lastConnected, vaultWarning };
      this.set({ status: { ...s, vaultWarning } });
    }
  }

  /**
   * Disconnects, revokes a login refresh token in HA (best effort, also when the connection is
   * broken), and deletes the vault entry.
   */
  async disconnect(): Promise<void> {
    this.generation++;
    let auth = this.auth;
    this.closeConnection();
    let problem: HaProblem | undefined;
    if (!auth) {
      // Broken connection: the stored login may still be valid in HA, so fetch it to revoke it.
      try {
        const secret = await this.store.credentials();
        const c = secret.credentials;
        if (c.type === 'login') {
          auth = new Auth({
            hassUrl: secret.haUrl,
            clientId: c.clientId,
            refresh_token: c.refreshToken,
            access_token: '',
            expires: 0,
            expires_in: 0,
          });
        }
      } catch {
        /* nothing stored, or unreadable: nothing to revoke */
      }
    }
    if (auth?.data.refresh_token) {
      try {
        await auth.revoke();
      } catch {
        problem = new HaProblem(
          'unreachable',
          'Disconnected here, but Home Assistant could not be reached to revoke the login. Remove it in Home Assistant: your profile, Security tab, Refresh tokens.',
        );
      }
    }
    try {
      await this.store.remove();
    } catch (err) {
      problem = vaultProblem(err);
    }
    this.set({
      status: { state: 'disconnected', vaultReady: true, problem },
      entities: NO_ENTITIES,
    });
  }

  private closeConnection() {
    this.lastConnected = null;
    this.conn?.close();
    this.conn = null;
    this.auth = null;
  }

  /** Round trip over the WebSocket and the HTTP API; updates the status. */
  async test(): Promise<void> {
    const s = this.snapshot.status;
    if (!this.conn || s.state !== 'connected') {
      await this.resume();
      return;
    }
    const gen = this.generation;
    const conn = this.conn;
    // A drop, reconnect or new connect during the awaits owns the status now.
    const current = () => {
      const now = this.snapshot.status;
      return gen === this.generation && this.conn === conn && now.state === 'connected'
        ? now
        : null;
    };
    try {
      await conn.ping();
      const integration = await this.checkIntegration();
      const now = current();
      if (now) this.set({ status: { ...now, integration } });
    } catch (err) {
      if (!current()) return;
      this.set({
        status: {
          state: 'error',
          haUrl: s.haUrl,
          authType: s.authType,
          problem: problemFor(err, s.haUrl),
        },
      });
    }
  }

  private async checkIntegration(): Promise<IntegrationStatus> {
    try {
      const res = await this.fetch('/api/floorplan3d_push/info');
      const body = (await res.json()) as { is_admin?: boolean; max_upload_bytes?: number };
      return {
        state: 'ok',
        isAdmin: body.is_admin === true,
        maxUploadBytes: body.max_upload_bytes ?? 0,
      };
    } catch (err) {
      if (err instanceof HaHttpError && err.status === 404) return { state: 'missing' };
      return { state: 'unknown', problem: toHaProblem(err, this.auth?.data.hassUrl) };
    }
  }

  // --- API for the rest of the app -----------------------------------------------------------

  /** HTTP request to HA with a fresh access token. Non-2xx throws {@link HaHttpError}. */
  async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const auth = this.auth;
    if (!auth) throw notConnected();
    try {
      if (auth.expired) await auth.refreshAccessToken();
    } catch (err) {
      throw toHaProblem(err, auth.data.hassUrl);
    }
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${auth.accessToken}`);
    let res: Response;
    try {
      res = await fetch(`${auth.data.hassUrl}${path}`, { ...init, headers, cache: 'no-store' });
    } catch (err) {
      // The WebSocket is up, so HA is reachable: a failed fetch means CORS blocked this origin.
      if (err instanceof TypeError && this.conn?.connected) throw corsProblem(auth.data.hassUrl);
      throw toHaProblem(err, auth.data.hassUrl);
    }
    if (res.status === 401) throw authProblem();
    if (!res.ok) throw await HaHttpError.from(res);
    return res;
  }

  /** WebSocket API command. */
  async ws<T>(msg: { type: string; [k: string]: unknown }): Promise<T> {
    if (!this.conn) throw notConnected();
    try {
      return await this.conn.sendMessagePromise<T>(msg);
    } catch (err) {
      throw toHaProblem(err, this.auth?.data.hassUrl);
    }
  }

  get haUrl(): string | null {
    return this.auth?.data.hassUrl ?? null;
  }

  /** Reads areas, devices, the entity registry and states, joined for the picker. */
  async refreshEntities(): Promise<void> {
    if (!this.conn) return;
    const conn = this.conn;
    this.setEntities({ loading: true, error: null });
    try {
      const [states, registries] = await Promise.all([
        this.ws<HaState[]>({ type: 'get_states' }),
        // Registries are admin-only; without them entities still list, just without areas.
        Promise.all([
          this.ws<HaArea[]>({ type: 'config/area_registry/list' }),
          this.ws<HaDevice[]>({ type: 'config/device_registry/list' }),
          this.ws<HaEntityEntry[]>({ type: 'config/entity_registry/list' }),
        ]).catch(() => null),
      ]);
      if (conn !== this.conn) return;
      const [areas, devices, entries] = registries ?? [[], [], []];
      this.setEntities({
        loading: false,
        list: joinEntities(states, entries, devices, areas),
        hasAreas: registries !== null,
      });
    } catch (err) {
      if (conn !== this.conn) return;
      this.setEntities({ loading: false, error: toHaProblem(err) });
    }
  }
}

/** Non-2xx answer from HA's HTTP API. `message` is HA's own text (never contains tokens). */
export class HaHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HaHttpError';
  }

  static async from(res: Response): Promise<HaHttpError> {
    let text = '';
    try {
      const body = (await res.json()) as { message?: unknown };
      text = typeof body.message === 'string' ? body.message : '';
    } catch {
      /* not JSON */
    }
    return new HaHttpError(res.status, text || `HTTP ${res.status}`);
  }
}

/** `http://host:8123/` -> `http://host:8123`. Throws a HaProblem for anything else. */
export function normaliseHaUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new HaProblem(
      'unreachable',
      'Enter the Home Assistant address, like http://localhost:8123',
    );
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    (url.pathname !== '/' && url.pathname !== '')
  ) {
    throw new HaProblem(
      'unreachable',
      'Enter only the Home Assistant address (scheme, host and port), like http://localhost:8123',
    );
  }
  return url.origin;
}

function problemFor(err: unknown, haUrl: string): HaProblem {
  if (err instanceof ApiError) return vaultProblem(err);
  return toHaProblem(err, haUrl);
}

function vaultProblem(err: unknown): HaProblem {
  if (err instanceof HaProblem) return err;
  if (err instanceof ApiError) {
    return new HaProblem('vault', `The app could not use its credential store: ${err.message}`);
  }
  return new HaProblem(
    'vault',
    'The app server is not reachable, so the stored connection is unavailable.',
  );
}

let shared: HaClient | null = null;

/** The page's one client, created on first use. */
export function getHaClient(): HaClient {
  shared ??= new HaClient();
  return shared;
}

/** Throws the https-to-http problem when this page is https and Home Assistant is http. */
function mixedContent(win: Pick<Window, 'location'>, haUrl: string): void {
  if (win.location.protocol === 'https:' && haUrl.startsWith('http:')) {
    throw toHaProblem(ERR_INVALID_HTTPS_TO_HTTP);
  }
}
