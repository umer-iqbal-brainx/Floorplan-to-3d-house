import 'reflect-metadata';
import type { ExportInfo, ProjectDto } from '@floorplan/plan-schema';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { APP_OPTIONS, configureApp } from '../src/app.setup.js';
import { APP_CONFIG, loadConfig } from '../src/config.js';
import { MAX_EXPORT_BYTES, glbProblem } from '../src/exports/glb.js';
import { S3_CLIENT } from '../src/storage/storage.constants.js';

/** In-memory stand-in for the MinIO bucket (the S3 SDK's `send` only). */
class FakeS3 {
  objects = new Map<string, { body: Buffer; type?: string; modified: Date }>();
  async send(cmd: { constructor: { name: string }; input: Record<string, unknown> }) {
    const key = cmd.input.Key as string;
    const missing = (name: string) => Object.assign(new Error(name), { name });
    switch (cmd.constructor.name) {
      case 'HeadBucketCommand':
        return {};
      case 'PutObjectCommand':
        this.objects.set(key, {
          body: cmd.input.Body as Buffer,
          type: cmd.input.ContentType as string,
          modified: new Date(),
        });
        return {};
      case 'HeadObjectCommand': {
        const obj = this.objects.get(key);
        if (!obj) throw missing('NotFound');
        return { ContentLength: obj.body.length, LastModified: obj.modified };
      }
      case 'GetObjectCommand': {
        const obj = this.objects.get(key);
        if (!obj) throw missing('NoSuchKey');
        return { Body: Readable.from(obj.body), ContentLength: obj.body.length };
      }
      case 'DeleteObjectCommand':
        this.objects.delete(key);
        return {};
      default:
        throw new Error(`Unexpected S3 command ${cmd.constructor.name}`);
    }
  }
}

/** Smallest well-formed GLB: header plus a padded JSON chunk. */
function makeGlb(json: object = { asset: { version: '2.0' } }): Buffer {
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const chunk = Buffer.from(text, 'utf8');
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + chunk.length, 8);
  head.writeUInt32LE(chunk.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([head, chunk]);
}

describe('glbProblem', () => {
  it('accepts a well-formed GLB and names what is wrong otherwise', () => {
    const glb = makeGlb();
    expect(glbProblem(glb)).toBeNull();
    expect(glbProblem(Buffer.from('short'))).toMatch(/too short/);
    expect(glbProblem(Buffer.alloc(24))).toMatch(/Not a GLB/);
    const v1 = Buffer.from(glb);
    v1.writeUInt32LE(1, 4);
    expect(glbProblem(v1)).toMatch(/2\.0/);
    expect(glbProblem(Buffer.concat([glb, Buffer.alloc(4)]))).toMatch(/length header/);
    const noJson = Buffer.from(glb);
    noJson.writeUInt32LE(0x004e4942, 16); // 'BIN\0'
    expect(glbProblem(noJson)).toMatch(/JSON chunk/);
  });
});

// Real Postgres (Testcontainers, needs Docker) and the real module graph; MinIO is faked.
describe('project export API', () => {
  let pg: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let base: string;
  const s3 = new FakeS3();

  beforeAll(async () => {
    pg = await new PostgreSqlContainer('postgres:17.12-alpine').start();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(
        loadConfig({
          DATABASE_URL: pg.getConnectionUri(),
          MINIO_ENDPOINT: 'localhost',
          MINIO_ACCESS_KEY: 'floorplan',
          MINIO_SECRET_KEY: 'secret-secret',
          MINIO_BUCKET: 'floorplan',
        }),
      )
      .overrideProvider(S3_CLIENT)
      .useValue(s3)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      ...APP_OPTIONS,
      logger: false,
    });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    base = `${await app.getUrl()}/api/v1`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  beforeEach(() => s3.objects.clear());

  const createProject = async () => {
    const res = await fetch(`${base}/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Export test' }),
    });
    return (await res.json()) as ProjectDto;
  };

  const upload = (id: string, body: Buffer, type = 'model/gltf-binary') =>
    fetch(`${base}/projects/${id}/export.glb`, {
      method: 'PUT',
      headers: { 'Content-Type': type },
      body: new Uint8Array(body),
    });

  it('stores the latest GLB at exports/<projectId>/home.glb and serves it back', async () => {
    const p = await createProject();
    expect((await fetch(`${base}/projects/${p.id}/export`)).status).toBe(404);
    expect((await fetch(`${base}/projects/${p.id}/export.glb`)).status).toBe(404);

    const first = makeGlb({ asset: { version: '2.0' }, scene: 0 });
    const put = await upload(p.id, first);
    expect(put.status).toBe(200);
    const info = (await put.json()) as ExportInfo;
    expect(info).toMatchObject({ projectId: p.id, byteSize: first.length });
    expect(info.url).toMatch(new RegExp(`^/api/v1/projects/${p.id}/export\\.glb\\?t=\\d+$`));
    expect(s3.objects.get(`exports/${p.id}/home.glb`)?.type).toBe('model/gltf-binary');

    const second = makeGlb({ asset: { version: '2.0', generator: 'test' } });
    expect((await upload(p.id, second)).status).toBe(200);
    expect([...s3.objects.keys()]).toEqual([`exports/${p.id}/home.glb`]);

    const got = await fetch(`${base}/projects/${p.id}/export.glb`);
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('model/gltf-binary');
    expect(got.headers.get('content-disposition')).toContain('home.glb');
    expect(got.headers.get('cache-control')).toBe('no-store');
    expect(Buffer.from(await got.arrayBuffer()).equals(second)).toBe(true);

    const meta = await fetch(`${base}/projects/${p.id}/export`);
    expect(((await meta.json()) as ExportInfo).byteSize).toBe(second.length);
  });

  it('rejects bodies that are not GLB, wrong types, unknown projects and oversize files', async () => {
    const p = await createProject();
    expect((await upload(p.id, Buffer.from('not a glb at all, sorry'))).status).toBe(400);
    expect((await upload(p.id, makeGlb(), 'application/octet-stream')).status).toBe(400);
    expect((await upload(crypto.randomUUID(), makeGlb())).status).toBe(404);
    expect((await upload('not-a-uuid', makeGlb())).status).toBe(400);
    expect((await upload(p.id, Buffer.alloc(MAX_EXPORT_BYTES + 1))).status).toBe(413);
    expect(s3.objects.size).toBe(0);
  });

  it('deletes the export on request and with its project', async () => {
    const p = await createProject();
    await upload(p.id, makeGlb());
    const del = await fetch(`${base}/projects/${p.id}/export`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    expect(s3.objects.size).toBe(0);

    await upload(p.id, makeGlb());
    expect(s3.objects.size).toBe(1);
    await fetch(`${base}/projects/${p.id}`, { method: 'DELETE' });
    expect(s3.objects.size).toBe(0);
  });
});
