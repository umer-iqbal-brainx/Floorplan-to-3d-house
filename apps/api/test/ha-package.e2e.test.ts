import 'reflect-metadata';
import { exportGlb } from '@floorplan/geometry';
import { HA_GLB_OPTIONS } from '@floorplan/ha-card';
import { PLAN_DOC_VERSION, type PlanDoc, type ProjectDto } from '@floorplan/plan-schema';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { strFromU8, unzipSync } from 'fflate';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { APP_OPTIONS, configureApp } from '../src/app.setup.js';
import { APP_CONFIG, loadConfig } from '../src/config.js';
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

const P = (x: number, y: number) => ({ x, y });

/** One 4 x 4 m room with a light linked to `entityId`. */
function roomPlan(entityId: string | null): PlanDoc {
  const wall = (id: string, a: { x: number; y: number }, b: { x: number; y: number }) => ({
    id,
    a,
    b,
    thicknessM: 0.2,
    exterior: true,
    source: 'user' as const,
  });
  return {
    version: PLAN_DOC_VERSION,
    walls: [
      wall('w1', P(0, 0), P(4, 0)),
      wall('w2', P(4, 0), P(4, 4)),
      wall('w3', P(4, 4), P(0, 4)),
      wall('w4', P(0, 4), P(0, 0)),
    ],
    openings: [],
    stairs: [],
    rooms: [{ id: 'r1', label: 'Living room', polygon: [P(0, 0), P(4, 0), P(4, 4), P(0, 4)] }],
    devices: [{ id: 'd1', kind: 'light', position: P(2, 2), roomId: 'r1', entityId }],
  };
}

// Real Postgres (Testcontainers, needs Docker) and the real module graph; MinIO is faked.
describe('Home Assistant package API', () => {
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

  /** A project whose ground floor holds `roomPlan(entityId)`. */
  async function projectWithLight(entityId: string | null): Promise<ProjectDto> {
    const created = (await (
      await fetch(`${base}/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Elm Street 12' }),
      })
    ).json()) as ProjectDto;
    const floor = created.floors[0]!;
    const res = await fetch(`${base}/floors/${floor.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: floor.version, plan: roomPlan(entityId) }),
    });
    expect(res.status).toBe(200);
    return (await (await fetch(`${base}/projects/${created.id}`)).json()) as ProjectDto;
  }

  const uploadGlb = async (p: ProjectDto) => {
    const glb = new Uint8Array(await exportGlb(p, HA_GLB_OPTIONS));
    const res = await fetch(`${base}/projects/${p.id}/export.glb`, {
      method: 'PUT',
      headers: { 'Content-Type': 'model/gltf-binary' },
      body: glb,
    });
    expect(res.status).toBe(200);
    return glb;
  };

  const pkg = (id: string) => fetch(`${base}/projects/${id}/ha-package`);

  it('serves the zip built from the latest export', async () => {
    const p = await projectWithLight('light.light_livingroom');
    const glb = await uploadGlb(p);

    const res = await pkg(p.id);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="elm-street-12-ha-package.zip"',
    );
    expect(res.headers.get('cache-control')).toBe('no-store');

    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(files[`floorplan3d/${p.id}/home.glb`]).toEqual(glb);
    expect(files[`floorplan3d/${p.id}/home.obj`]).toBeDefined();
    expect(files[`floorplan3d/${p.id}/home.mtl`]).toBeDefined();
    const yaml = strFromU8(files['floor3d-card.yaml']!);
    expect(yaml).toContain(`path: /local/floorplan3d/${p.id}/`);
    expect(yaml).toContain('entity: light.light_livingroom');
    expect(yaml).toContain('object_id: Light_LivingRoom_01');
    expect(strFromU8(files['README.txt']!)).toContain('Install floor3d-card');
  });

  it('returns 404 for an unknown project or one without an export', async () => {
    expect((await pkg('00000000-0000-4000-8000-000000000000')).status).toBe(404);
    const p = await projectWithLight(null);
    const res = await pkg(p.id);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { message: string }).message).toMatch(/No export/);
  });

  it('rejects an id that is not a project id', async () => {
    expect((await pkg('not-a-uuid')).status).toBe(400);
    expect((await pkg('..%2F..%2Fetc')).status).toBe(400);
  });

  it('returns 409 when the export no longer matches the plan', async () => {
    // Exported before the light existed in the model's devices: no Light_ node in the GLB.
    const p = await projectWithLight('light.light_livingroom');
    const stale: ProjectDto = {
      ...p,
      floors: p.floors.map((f) => ({ ...f, plan: { ...f.plan, devices: [] } })),
    };
    await uploadGlb(stale);
    const res = await pkg(p.id);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { message: string }).message).toMatch(/Export the model again/);
  });
});
