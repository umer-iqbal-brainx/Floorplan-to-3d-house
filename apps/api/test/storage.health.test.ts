import 'reflect-metadata';
import type { HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { HealthIndicatorService } from '@nestjs/terminus';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { StorageHealthIndicator } from '../src/health/storage.health.js';

const config = loadConfig({
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  MINIO_ENDPOINT: 'localhost',
  MINIO_ACCESS_KEY: 'floorplan',
  MINIO_SECRET_KEY: 'secret-secret',
  MINIO_BUCKET: 'floorplan',
});

function indicator(head: (bucket: string) => Promise<void>) {
  const s3 = {
    send: async (cmd: HeadBucketCommand) => head(cmd.input.Bucket ?? ''),
  } as unknown as Pick<S3Client, 'send'>;
  return new StorageHealthIndicator(new HealthIndicatorService(), s3, config);
}

const notFound = () => Promise.reject(Object.assign(new Error('NotFound'), { name: 'NotFound' }));

describe('StorageHealthIndicator', () => {
  it('is up when the bucket exists', async () => {
    const result = await indicator((b) =>
      b === 'floorplan' ? Promise.resolve() : notFound(),
    ).check('storage');
    expect(result.storage.status).toBe('up');
    expect(result.storage).toMatchObject({ bucket: 'floorplan' });
  });

  it('is down when the bucket is missing', async () => {
    const result = await indicator(notFound).check('storage');
    expect(result.storage.status).toBe('down');
  });

  it('is down when MinIO is unreachable', async () => {
    const result = await indicator(async () => {
      throw new Error('connect ECONNREFUSED');
    }).check('storage');
    expect(result.storage.status).toBe('down');
  });
});
