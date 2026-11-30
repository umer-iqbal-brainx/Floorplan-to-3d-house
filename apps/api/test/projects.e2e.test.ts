import 'reflect-metadata';
import {
  type FloorDto,
  type PlanDoc,
  type ProjectDto,
  type ProjectSummary,
  MAX_IMAGE_BYTES,
  emptyPlanDoc,
} from '@floorplan/plan-schema';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { APP_OPTIONS, configureApp } from '../src/app.setup.js';
import { APP_CONFIG, loadConfig } from '../src/config.js';
import { S3_CLIENT } from '../src/storage/storage.constants.js';

/** In-memory stand-in for the MinIO bucket (the S3 SDK's `send` only). */
class FakeS3 {
  objects = new Map<string, { body: Buffer; type?: string }>();
  async send(cmd: { constructor: { name: string }; input: Record<string, unknown> }) {
    const key = cmd.input.Key as string;
    switch (cmd.constructor.name) {
      case 'HeadBucketCommand':
        return {};
      case 'PutObjectCommand':
        this.objects.set(key, {
          body: cmd.input.Body as Buffer,
          type: cmd.input.ContentType as string,
        });
        return {};
      case 'GetObjectCommand': {
        const obj = this.objects.get(key);
        if (!obj) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });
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

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);

function planWithWall(): PlanDoc {
  return {
    ...emptyPlanDoc(),
    walls: [
      {
        id: 'w1',
        a: { x: 0, y: 0 },
        b: { x: 4, y: 0 },
        thicknessM: 0.2,
        exterior: true,
        source: 'user',
      },
    ],
  };
}

// Real Postgres (Testcontainers, needs Docker) and the real module graph; MinIO is faked.
describe('projects and floors API', () => {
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

  async function call<T>(method: string, path: string, body?: unknown, type?: string) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': type ?? 'application/json' },
      body:
        body === undefined
          ? undefined
          : Buffer.isBuffer(body)
            ? new Uint8Array(body)
            : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : undefined) as T };
  }

  const createProject = async (name = 'House') =>
    (await call<ProjectDto>('POST', '/projects', { name })).body;

  it('creates a project with one ground floor and lists it', async () => {
    const created = await call<ProjectDto>('POST', '/projects', { name: '  Demo  ' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'Demo', version: 0, roof: { type: 'gable' } });
    expect(created.body.floors).toHaveLength(1);
    expect(created.body.floors[0]).toMatchObject({
      index: 0,
      name: 'Ground floor',
      elevationM: 0,
      heightM: 2.8,
      imageKey: null,
      imageUrl: null,
      plan: emptyPlanDoc(),
    });

    const list = await call<ProjectSummary[]>('GET', '/projects');
    expect(list.body.find((p) => p.id === created.body.id)).toMatchObject({ floorCount: 1 });
  });

  it('rejects bad input', async () => {
    expect((await call('POST', '/projects', { name: '' })).status).toBe(400);
    expect((await call('POST', '/projects', { name: 'x', extra: 1 })).status).toBe(400);
    expect((await call('GET', '/projects/not-a-uuid')).status).toBe(400);
    expect((await call('GET', `/projects/${crypto.randomUUID()}`)).status).toBe(404);
  });

  it('adds floors with elevations from the floors below', async () => {
    const p = await createProject();
    await call('POST', `/projects/${p.id}/floors`, { heightM: 3 });
    const res = await call<ProjectDto>('POST', `/projects/${p.id}/floors`, { name: 'Attic' });
    expect(res.body.floors.map((f) => [f.index, f.name, f.elevationM])).toEqual([
      [0, 'Ground floor', 0],
      [1, 'Floor 1', 2.8],
      [2, 'Attic', 5.8],
    ]);
  });

  it('recomputes elevations when a height changes', async () => {
    const p = await createProject();
    await call('POST', `/projects/${p.id}/floors`, {});
    const f0 = p.floors[0]!;
    const res = await call<FloorDto>('PATCH', `/floors/${f0.id}`, { version: 0, heightM: 3.2 });
    expect(res.body).toMatchObject({ heightM: 3.2, version: 1 });
    const project = (await call<ProjectDto>('GET', `/projects/${p.id}`)).body;
    expect(project.floors[1]!.elevationM).toBeCloseTo(3.2);
  });

  it('saves and reloads plan JSON, scale and offset with optimistic versions', async () => {
    const p = await createProject();
    const f0 = p.floors[0]!;
    const saved = await call<FloorDto>('PATCH', `/floors/${f0.id}`, {
      version: 0,
      plan: planWithWall(),
      scale: { mPerPx: 0.02 },
      offset: { x: 1, y: -1 },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.version).toBe(1);

    const reloaded = (await call<ProjectDto>('GET', `/projects/${p.id}`)).body.floors[0]!;
    expect(reloaded.plan).toEqual(planWithWall());
    expect(reloaded.scale).toEqual({ mPerPx: 0.02 });
    expect(reloaded.offset).toEqual({ x: 1, y: -1 });

    const stale = await call<{ current: FloorDto }>('PATCH', `/floors/${f0.id}`, {
      version: 0,
      plan: emptyPlanDoc(),
    });
    expect(stale.status).toBe(409);
    expect(stale.body.current.version).toBe(1);
    expect(stale.body.current.plan).toEqual(planWithWall());
  });

  it('validates the plan with plan-schema', async () => {
    const p = await createProject();
    const plan = planWithWall();
    plan.walls[0]!.b = { x: 0, y: 0 };
    const res = await call<{ issues: { path: string }[] }>('PATCH', `/floors/${p.floors[0]!.id}`, {
      version: 0,
      plan,
    });
    expect(res.status).toBe(400);
    expect(res.body.issues[0]!.path).toBe('plan.walls.0');
  });

  it('checks stair floor references', async () => {
    const p = await createProject();
    const two = (await call<ProjectDto>('POST', `/projects/${p.id}/floors`, {})).body;
    const [f0, f1] = two.floors as [FloorDto, FloorDto];
    const stair = (from: string, to: string) => ({
      ...emptyPlanDoc(),
      stairs: [
        {
          id: 's1',
          polygon: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 3 },
          ],
          treads: 14,
          direction: 'up',
          fromFloorId: from,
          toFloorId: to,
        },
      ],
    });
    const other = crypto.randomUUID();
    expect(
      (await call('PATCH', `/floors/${f0.id}`, { version: 0, plan: stair(f0.id, other) })).status,
    ).toBe(400);
    expect(
      (await call('PATCH', `/floors/${f0.id}`, { version: 0, plan: stair(f1.id, f1.id) })).status,
    ).toBe(400);
    const ok = await call<FloorDto>('PATCH', `/floors/${f0.id}`, {
      version: 0,
      plan: stair(f0.id, f1.id),
    });
    expect(ok.status).toBe(200);

    // Deleting the upper floor drops the stair that led to it.
    const after = (await call<ProjectDto>('DELETE', `/floors/${f1.id}`)).body;
    expect(after.floors).toHaveLength(1);
    expect(after.floors[0]!.plan.stairs).toEqual([]);
    expect(after.floors[0]!.version).toBe(2);
  });

  it('reorders floors and renumbers after a delete', async () => {
    const p = await createProject();
    await call('POST', `/projects/${p.id}/floors`, { name: 'A', heightM: 3 });
    const three = (await call<ProjectDto>('POST', `/projects/${p.id}/floors`, { name: 'B' })).body;
    const [g, a, b] = three.floors as [FloorDto, FloorDto, FloorDto];

    const reordered = await call<ProjectDto>('PUT', `/projects/${p.id}/floors/order`, {
      floorIds: [b.id, g.id, a.id],
    });
    expect(reordered.status).toBe(200);
    expect(reordered.body.floors.map((f) => [f.name, f.index, f.elevationM])).toEqual([
      ['B', 0, 0],
      ['Ground floor', 1, 2.8],
      ['A', 2, 5.6],
    ]);

    expect(
      (await call('PUT', `/projects/${p.id}/floors/order`, { floorIds: [b.id, g.id] })).status,
    ).toBe(400);
    expect(
      (await call('PUT', `/projects/${p.id}/floors/order`, { floorIds: [b.id, b.id, a.id] }))
        .status,
    ).toBe(400);

    const afterDelete = (await call<ProjectDto>('DELETE', `/floors/${b.id}`)).body;
    expect(afterDelete.floors.map((f) => [f.name, f.index, f.elevationM])).toEqual([
      ['Ground floor', 0, 0],
      ['A', 1, 2.8],
    ]);
  });

  it('updates project name and roof with a version check', async () => {
    const p = await createProject();
    const roof = { type: 'hip', pitchDeg: 25, overhangM: 0.5 };
    const res = await call<ProjectDto>('PATCH', `/projects/${p.id}`, {
      version: 0,
      name: 'Renamed',
      roof,
    });
    expect(res.body).toMatchObject({ name: 'Renamed', roof, version: 1 });
    expect((await call('PATCH', `/projects/${p.id}`, { version: 0, name: 'x' })).status).toBe(409);
    expect(
      (
        await call('PATCH', `/projects/${p.id}`, {
          version: 1,
          roof: { ...roof, type: 'mansard' },
        })
      ).status,
    ).toBe(400);
  });

  it('uploads, serves and replaces a floor image', async () => {
    const p = await createProject();
    const floorId = p.floors[0]!.id;
    const up = await call<FloorDto>('PUT', `/floors/${floorId}/image`, PNG, 'image/png');
    expect(up.status).toBe(200);
    expect(up.body.imageKey).toMatch(new RegExp(`^projects/${p.id}/floors/${floorId}/.+\\.png$`));
    expect(up.body.version).toBe(0);

    const img = await fetch(`${await app.getUrl()}${up.body.imageUrl}`);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await img.arrayBuffer())).toEqual(PNG);

    // Object gone from the bucket (manual cleanup): 404, not 500.
    const stored = s3.objects.get(up.body.imageKey!)!;
    s3.objects.clear();
    expect((await fetch(`${await app.getUrl()}${up.body.imageUrl}`)).status).toBe(404);
    s3.objects.set(up.body.imageKey!, stored);

    // The bytes decide the type, not the header; the old object is removed.
    const jpeg = await call<FloorDto>('PUT', `/floors/${floorId}/image`, JPEG, 'image/png');
    expect(jpeg.body.imageKey).toMatch(/\.jpg$/);
    expect([...s3.objects.keys()]).toEqual([jpeg.body.imageKey]);

    await call('DELETE', `/projects/${p.id}`);
    expect(s3.objects.size).toBe(0);
    expect((await call('GET', `/projects/${p.id}`)).status).toBe(404);
  });

  it('rejects non-images, wrong content types and oversized uploads', async () => {
    const p = await createProject();
    const floorId = p.floors[0]!.id;
    const text = Buffer.from('not an image');
    expect((await call('PUT', `/floors/${floorId}/image`, text, 'image/png')).status).toBe(400);
    expect((await call('PUT', `/floors/${floorId}/image`, PNG, 'application/pdf')).status).toBe(
      400,
    );
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]);
    expect((await call('PUT', `/floors/${floorId}/image`, big, 'image/png')).status).toBe(413);
    expect((await call('GET', `/floors/${floorId}/image`)).status).toBe(404);
    expect(s3.objects.size).toBe(0);
  });
});
