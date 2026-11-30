import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { APP_OPTIONS, configureApp } from '../src/app.setup.js';
import { APP_CONFIG, loadConfig } from '../src/config.js';
import { ConfigModule } from '../src/config.module.js';
import { HealthModule } from '../src/health/health.module.js';
import { S3_CLIENT } from '../src/storage/storage.constants.js';
import { StorageModule } from '../src/storage/storage.module.js';

// Boots the real module graph (minus TypeORM) so DI wiring mistakes fail here, not in Docker.
describe('GET /api/health', () => {
  let app: NestExpressApplication;
  let bucketOk = true;
  let dbOk = true;

  beforeAll(async () => {
    const fakeDataSource = {
      isInitialized: true,
      options: { type: 'postgres' },
      query: async () => {
        if (!dbOk) throw new Error('db down');
        return [{ '?column?': 1 }];
      },
    };
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule, StorageModule, HealthModule],
      providers: [{ provide: getDataSourceToken(), useValue: fakeDataSource }],
    })
      // Config comes from a fixed object, so the test never reads or writes process.env.
      .overrideProvider(APP_CONFIG)
      .useValue(
        loadConfig({
          DATABASE_URL: 'postgres://u:p@localhost:5432/db',
          MINIO_ENDPOINT: 'localhost',
          MINIO_ACCESS_KEY: 'floorplan',
          MINIO_SECRET_KEY: 'secret-secret',
          MINIO_BUCKET: 'floorplan',
        }),
      )
      .overrideProvider(S3_CLIENT)
      .useValue({
        send: async () => {
          if (!bucketOk) throw Object.assign(new Error('NotFound'), { name: 'NotFound' });
        },
      })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      ...APP_OPTIONS,
      logger: false,
    });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app?.close();
  });

  const get = async () => {
    const res = await fetch(`${await app.getUrl()}/api/health`);
    return { status: res.status, body: (await res.json()) as { status: string; info?: object } };
  };

  it('reports ok when database and storage are up', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('returns 503 when storage is down', async () => {
    bucketOk = false;
    const res = await get();
    bucketOk = true;
    expect(res.status).toBe(503);
  });

  it('is not versioned, and unknown versioned routes 404', async () => {
    const base = await app.getUrl();
    expect((await fetch(`${base}/api/v1/health`)).status).toBe(404);
    expect((await fetch(`${base}/api/v1/nope`)).status).toBe(404);
  });

  it('returns 503 when the database is down', async () => {
    dbOk = false;
    const res = await get();
    dbOk = true;
    expect(res.status).toBe(503);
  });
});
