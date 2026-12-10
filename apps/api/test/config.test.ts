import { describe, expect, it } from 'vitest';
import { exposedHostWarning, isLoopbackHost, loadConfig } from '../src/config.js';

const valid = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  MINIO_ENDPOINT: 'localhost',
  MINIO_ACCESS_KEY: 'floorplan',
  MINIO_SECRET_KEY: 'secret-secret',
  MINIO_BUCKET: 'floorplan',
};

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig(valid);
    expect(config.port).toBe(3000);
    expect(config.host).toBe('127.0.0.1');
    expect(config.minio).toMatchObject({ port: 9000, useSSL: false, bucket: 'floorplan' });
  });

  it('takes HOST when set', () => {
    expect(loadConfig({ ...valid, HOST: '0.0.0.0' }).host).toBe('0.0.0.0');
    expect(loadConfig({ ...valid, HOST: ' ' }).host).toBe('127.0.0.1');
    expect(loadConfig({ ...valid, HOST: '::1' }).host).toBe('::1');
    expect(() => loadConfig({ ...valid, HOST: '127.0.0.l' })).toThrow(/HOST/);
  });

  it('parses numbers and booleans from strings', () => {
    const config = loadConfig({
      ...valid,
      PORT: '4000',
      MINIO_PORT: '9100',
      MINIO_USE_SSL: 'true',
    });
    expect(config.port).toBe(4000);
    expect(config.minio.port).toBe(9100);
    expect(config.minio.useSSL).toBe(true);
  });

  it('lists every problem and never echoes secret values', () => {
    const run = () =>
      loadConfig({
        ...valid,
        DATABASE_URL: 'mysql://x',
        MINIO_SECRET_KEY: 'short',
        MINIO_BUCKET: 'Bad_Bucket',
      });
    expect(run).toThrow(/DATABASE_URL/);
    expect(run).toThrow(/MINIO_SECRET_KEY/);
    expect(run).toThrow(/MINIO_BUCKET/);
    expect(run).not.toThrow(/short/);
  });
});

describe('exposedHostWarning', () => {
  it('is quiet on loopback or inside a container', () => {
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('::1')).toBe(true);
    expect(isLoopbackHost('LOCALHOST')).toBe(true);
    expect(isLoopbackHost('0:0:0:0:0:0:0:1')).toBe(true);
    expect(isLoopbackHost('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackHost('::')).toBe(false);
    expect(exposedHostWarning('127.0.0.1', false)).toBeNull();
    expect(exposedHostWarning('0.0.0.0', true)).toBeNull();
  });

  it('warns for a network address outside a container', () => {
    expect(isLoopbackHost('0.0.0.0')).toBe(false);
    expect(exposedHostWarning('0.0.0.0', false)).toMatch(/reachable from the network/);
    expect(exposedHostWarning('192.168.1.5', false)).toMatch(/HOST=192\.168\.1\.5/);
  });
});
