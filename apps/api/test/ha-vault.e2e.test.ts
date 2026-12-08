import 'reflect-metadata';
import type { HaConnectionSecret, HaConnectionStatus } from '@floorplan/plan-schema';
import { type LoggerService } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { APP_OPTIONS, configureApp } from '../src/app.setup.js';
import { APP_CONFIG, type AppConfig, loadConfig } from '../src/config.js';
import { hostnameOf } from '../src/ha/same-origin.guard.js';
import { S3_CLIENT } from '../src/storage/storage.constants.js';

const TOKEN = 'llat_eyJhbGciOiJIUzI1NiJ9.THIS-IS-THE-SECRET.sig';
const REFRESH = 'refresh_0123456789abcdef_SECRET_REFRESH';

/** Captures every log line the app writes, so tests can prove the token never appears. */
class CaptureLogger implements LoggerService {
  lines: string[] = [];
  private add = (...args: unknown[]) =>
    this.lines.push(
      args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : String(a))).join(' '),
    );
  log = this.add;
  error = this.add;
  warn = this.add;
  debug = this.add;
  verbose = this.add;
  fatal = this.add;
}

const HEADERS = { 'X-Floorplan-Client': 'web', 'Content-Type': 'application/json' };

// Real Postgres (Testcontainers, needs Docker) and the real module graph.
describe('HA connection vault API', () => {
  let pg: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let base: string;
  let db: DataSource;
  let config: AppConfig;
  const logs = new CaptureLogger();

  beforeAll(async () => {
    pg = await new PostgreSqlContainer('postgres:17.12-alpine').start();
    config = loadConfig({
      DATABASE_URL: pg.getConnectionUri(),
      MINIO_ENDPOINT: 'localhost',
      MINIO_ACCESS_KEY: 'floorplan',
      MINIO_SECRET_KEY: 'secret-secret',
      MINIO_BUCKET: 'floorplan',
      HA_TOKEN_KEY: randomBytes(32).toString('base64'),
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .overrideProvider(S3_CLIENT)
      .useValue({ send: async () => ({}) })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ ...APP_OPTIONS, logger: logs });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    base = `${await app.getUrl()}/api/v1/ha/connection`;
    db = app.get(getDataSourceToken());
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  beforeEach(async () => {
    await fetch(base, { method: 'DELETE', headers: HEADERS });
  });

  const save = (body: unknown, headers: Record<string, string> = HEADERS) =>
    fetch(base, {
      method: 'PUT',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const secret = (headers: Record<string, string> = HEADERS) =>
    fetch(`${base}/credentials`, { method: 'POST', headers });

  it('stores a token encrypted, returns it only from /credentials, deletes on revoke', async () => {
    const empty = (await (await fetch(base, { headers: HEADERS })).json()) as HaConnectionStatus;
    expect(empty).toEqual({ vaultReady: true, connection: null });
    expect((await secret()).status).toBe(404);

    const put = await save({
      haUrl: 'http://localhost:8123/',
      credentials: { type: 'token', token: TOKEN },
    });
    expect(put.status).toBe(200);
    const putText = await put.text();
    expect(putText).not.toContain(TOKEN);
    expect(JSON.parse(putText)).toMatchObject({
      haUrl: 'http://localhost:8123',
      authType: 'token',
    });

    const status = await fetch(base, { headers: HEADERS });
    expect(status.headers.get('cache-control')).toBe('no-store');
    const statusText = await status.text();
    expect(statusText).not.toContain(TOKEN);
    expect((JSON.parse(statusText) as HaConnectionStatus).connection?.authType).toBe('token');

    // At rest: ciphertext only.
    const rows = (await db.query(`SELECT ha_url, auth_type, secret FROM ha_connection`)) as {
      secret: Buffer;
    }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.secret.includes(Buffer.from(TOKEN))).toBe(false);
    expect(rows[0]!.secret.includes(Buffer.from('THIS-IS-THE-SECRET'))).toBe(false);

    const got = await secret();
    expect(got.status).toBe(200);
    expect(got.headers.get('cache-control')).toBe('no-store');
    const body = (await got.json()) as HaConnectionSecret;
    expect(body.credentials).toEqual({ type: 'token', token: TOKEN });
    expect(body.haUrl).toBe('http://localhost:8123');

    expect((await fetch(base, { method: 'DELETE', headers: HEADERS })).status).toBe(204);
    expect(await db.query(`SELECT 1 FROM ha_connection`)).toHaveLength(0);
    expect((await secret()).status).toBe(404);
  });

  it('stores a login-flow refresh token and replaces the previous connection', async () => {
    await save({ haUrl: 'http://localhost:8123', credentials: { type: 'token', token: TOKEN } });
    const put = await save({
      haUrl: 'http://127.0.0.1:8123',
      credentials: { type: 'login', refreshToken: REFRESH, clientId: 'http://localhost:5173/' },
    });
    expect(put.status).toBe(200);
    const body = (await (await secret()).json()) as HaConnectionSecret;
    expect(body).toMatchObject({
      haUrl: 'http://127.0.0.1:8123',
      authType: 'login',
      credentials: { type: 'login', refreshToken: REFRESH, clientId: 'http://localhost:5173/' },
    });
    expect(await db.query(`SELECT 1 FROM ha_connection`)).toHaveLength(1);
  });

  it('refuses requests without the app header or from another site', async () => {
    await save({ haUrl: 'http://localhost:8123', credentials: { type: 'token', token: TOKEN } });
    const noHeader = await secret({});
    expect(noHeader.status).toBe(403);
    expect(await noHeader.text()).not.toContain(TOKEN);
    expect((await secret({ ...HEADERS, 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
    expect((await secret({ ...HEADERS, 'Sec-Fetch-Site': 'same-site' })).status).toBe(403);
    expect((await secret({ ...HEADERS, 'Sec-Fetch-Site': 'same-origin' })).status).toBe(200);
    expect((await fetch(base, { method: 'DELETE' })).status).toBe(403);
    // No CORS: a preflight gets no Access-Control-Allow-Origin.
    const pre = await fetch(`${base}/credentials`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://evil.example',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'x-floorplan-client',
      },
    });
    expect(pre.headers.get('access-control-allow-origin')).toBeNull();
  });

  /** Raw request with a chosen Host header (fetch does not allow setting it). */
  const rawPost = (host: string, extra: Record<string, string> = {}) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const url = new URL(`${base}/credentials`);
      const req = httpRequest(
        {
          hostname: url.hostname,
          port: url.port,
          path: url.pathname,
          method: 'POST',
          headers: { ...HEADERS, Host: host, ...extra },
        },
        (res) => {
          let body = '';
          res.on('data', (c: Buffer) => (body += c.toString()));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        },
      );
      req.on('error', reject);
      req.end();
    });

  it('refuses other Host and Origin names (DNS rebinding)', async () => {
    await save({ haUrl: 'http://localhost:8123', credentials: { type: 'token', token: TOKEN } });
    const rebound = await rawPost('evil.example:8080', { 'Sec-Fetch-Site': 'same-origin' });
    expect(rebound.status).toBe(403);
    expect(rebound.body).not.toContain(TOKEN);
    expect((await rawPost('localhost:8080', { Origin: 'http://evil.example:8080' })).status).toBe(
      403,
    );
    expect((await rawPost('localhost.evil.example')).status).toBe(403);
    expect((await rawPost('localhost:8080', { Origin: 'http://localhost:8080' })).status).toBe(200);
    expect((await rawPost('[::1]:8080')).status).toBe(200);
  });

  it('parses Host header names', () => {
    expect(hostnameOf('localhost:8080')).toBe('localhost');
    expect(hostnameOf('LOCALHOST')).toBe('localhost');
    expect(hostnameOf('[::1]:8080')).toBe('[::1]');
    expect(hostnameOf('a:b:c')).toBeNull();
    expect(hostnameOf('')).toBeNull();
  });

  it('validates the body without echoing the token', async () => {
    const cases: unknown[] = [
      { haUrl: 'http://localhost:8123/some/path', credentials: { type: 'token', token: TOKEN } },
      { haUrl: 'ftp://localhost', credentials: { type: 'token', token: TOKEN } },
      { haUrl: 'http://user:pw@localhost:8123', credentials: { type: 'token', token: TOKEN } },
      { haUrl: 'http://localhost:8123', credentials: { type: 'token', token: `${TOKEN} x` } },
      {
        haUrl: 'http://localhost:8123',
        credentials: { type: 'token', token: TOKEN, extra: TOKEN },
      },
      { haUrl: 'http://localhost:8123', credentials: { type: 'magic', token: TOKEN } },
      `{"haUrl":"http://localhost:8123","credentials":{"type":"token","token":"${TOKEN}"`,
    ];
    for (const c of cases) {
      const res = await save(c);
      expect(res.status).toBe(400);
      expect(await res.text()).not.toContain('THIS-IS-THE-SECRET');
    }
    expect(await db.query(`SELECT 1 FROM ha_connection`)).toHaveLength(0);
  });

  it('answers 409 when the stored row cannot be decrypted (key changed or tampered)', async () => {
    await save({ haUrl: 'http://localhost:8123', credentials: { type: 'token', token: TOKEN } });
    await db.query(`UPDATE ha_connection SET ha_url = 'http://other:8123'`);
    const res = await secret();
    expect(res.status).toBe(409);
    expect(await res.text()).not.toContain(TOKEN);
  });

  it('answers 503 for save and credentials when HA_TOKEN_KEY is not set', async () => {
    const key = config.haTokenKey;
    config.haTokenKey = null;
    try {
      const st = (await (await fetch(base, { headers: HEADERS })).json()) as HaConnectionStatus;
      expect(st.vaultReady).toBe(false);
      const res = await save({
        haUrl: 'http://localhost:8123',
        credentials: { type: 'token', token: TOKEN },
      });
      expect(res.status).toBe(503);
      expect(await res.text()).not.toContain(TOKEN);
      expect((await secret()).status).toBe(503);
    } finally {
      config.haTokenKey = key;
    }
  });

  it('never wrote a token or refresh token to the logs', () => {
    expect(logs.lines.length).toBeGreaterThan(0); // the logger was really used
    const all = logs.lines.join('\n');
    expect(all).not.toContain('THIS-IS-THE-SECRET');
    expect(all).not.toContain('SECRET_REFRESH');
    expect(all).not.toContain(config.haTokenKey!.toString('base64'));
  });
});
