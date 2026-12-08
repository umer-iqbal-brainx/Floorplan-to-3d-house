import 'reflect-metadata';
import {
  PlanDocSchema,
  type DetectionInfo,
  type DetectionJob,
  type ProjectDto,
} from '@floorplan/plan-schema';
import { ServiceUnavailableException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { APP_OPTIONS, configureApp } from '../src/app.setup.js';
import { APP_CONFIG, loadConfig } from '../src/config.js';
import {
  CLAUDE_CLIENT,
  ExtractionError,
  type ClaudeClient,
  type ClaudeReply,
  type ClaudeRequest,
} from '../src/detection/claude.client.js';
import { DetectionService } from '../src/detection/detection.service.js';
import { S3_CLIENT } from '../src/storage/storage.constants.js';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/claude-two-rooms.json', import.meta.url), 'utf8'),
) as unknown;

/** In-memory stand-in for the MinIO bucket (the S3 SDK's `send` only). */
class FakeS3 {
  objects = new Map<string, Buffer>();
  async send(cmd: { constructor: { name: string }; input: Record<string, unknown> }) {
    const key = cmd.input.Key as string;
    switch (cmd.constructor.name) {
      case 'HeadBucketCommand':
        return {};
      case 'PutObjectCommand':
        this.objects.set(key, cmd.input.Body as Buffer);
        return {};
      case 'GetObjectCommand': {
        const body = this.objects.get(key);
        if (!body) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });
        return { Body: Readable.from(body), ContentLength: body.length };
      }
      case 'DeleteObjectCommand':
        this.objects.delete(key);
        return {};
      default:
        throw new Error(`Unexpected S3 command ${cmd.constructor.name}`);
    }
  }
}

/** Mocked Claude: replays the fixture answer with fixed usage, or fails on demand. */
class FakeClaude implements ClaudeClient {
  readonly backend = 'api' as const;
  requests: ClaudeRequest[] = [];
  failPass: number | null = null;
  gate: Promise<void> | null = null;

  async call(req: ClaudeRequest): Promise<ClaudeReply> {
    this.requests.push(req);
    const pass = this.requests.length;
    if (this.gate) await this.gate;
    if (req.signal?.aborted) throw new ExtractionError('The AI reading was cancelled.', 'timeout');
    if (this.failPass === pass)
      throw new ExtractionError('Claude did not answer in time.', 'timeout');
    const usage = {
      inputTokens: 3000 * pass,
      outputTokens: 5000,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
    };
    return {
      model: 'claude-opus-5-5',
      json: fixture,
      usage,
      costUsd: (usage.inputTokens * 4 + usage.outputTokens * 20) / 1e6,
      latencyMs: 5,
      fallbackRan: false,
    };
  }
}

// Real Postgres (Testcontainers, needs Docker) and the real module graph; MinIO and Claude faked.
describe('AI plan reading API', () => {
  let pg: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let base: string;
  const s3 = new FakeS3();
  const claude = new FakeClaude();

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
      .overrideProvider(CLAUDE_CLIENT)
      .useValue(claude)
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

  beforeEach(() => {
    claude.requests = [];
    claude.failPass = null;
    claude.gate = null;
  });

  /** The app header the web page sends (same guard as the HA vault). */
  const APP = { 'X-Floorplan-Client': 'web' };
  const post = (floorId: string, init: RequestInit = {}) =>
    fetch(`${base}/floors/${floorId}/detect`, {
      ...init,
      method: 'POST',
      headers: { ...APP, ...(init.headers as Record<string, string>) },
    });

  const json = async <T>(res: Response) => (await res.json()) as T;

  /** Project with two floors; floor 0 gets a 1000 x 800 plan image. */
  const setup = async (withImage = true) => {
    let p = await json<ProjectDto>(
      await fetch(`${base}/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'AI test' }),
      }),
    );
    p = await json<ProjectDto>(
      await fetch(`${base}/projects/${p.id}/floors`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
    );
    const floor = p.floors[0]!;
    if (withImage) {
      const png = await sharp({
        create: { width: 1000, height: 800, channels: 3, background: '#ffffff' },
      })
        .png()
        .toBuffer();
      const up = await fetch(`${base}/floors/${floor.id}/image`, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/png' },
        body: png,
      });
      expect(up.status).toBe(200);
    }
    return { floor, above: p.floors[1]! };
  };

  const waitDone = async (floorId: string): Promise<DetectionJob> => {
    for (let i = 0; i < 200; i++) {
      const job = await json<DetectionJob>(await fetch(`${base}/floors/${floorId}/detect`));
      if (job.status !== 'running') return job;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('AI read did not finish');
  };

  it('reports that AI reading is on', async () => {
    const info = await json<DetectionInfo>(await fetch(`${base}/detection`));
    expect(info).toEqual({ enabled: true, backend: 'api', reviewPass: true });
  });

  it('runs both passes and returns a draft that validates, with token usage', async () => {
    const { floor, above } = await setup();
    const start = await post(floor.id);
    expect(start.status).toBe(202);
    const job = await waitDone(floor.id);
    expect(job.status).toBe('done');
    expect(job.error).toBeNull();

    // Pass 1: the resized image only; pass 2: plus the review overlay. Image first, then text.
    expect(claude.requests).toHaveLength(2);
    expect(claude.requests[0]!.images).toHaveLength(1);
    expect(claude.requests[1]!.images).toHaveLength(2);
    expect(claude.requests[0]!.text).toContain('Image size: 1000 x 800 px');
    expect(claude.requests[0]!.text).toContain('Known scale: unknown');

    const draft = job.draft!;
    expect(PlanDocSchema.safeParse(draft.plan).success).toBe(true);
    expect(draft.plan.walls).toHaveLength(7);
    expect(draft.scaleSource).toBe('hints');
    // Claude saw the original size here (no resize under 2576 px): 10 m over 400 px.
    expect(draft.mPerPx).toBeCloseTo(0.025, 6);
    expect(draft.plan.stairs[0]).toMatchObject({ fromFloorId: floor.id, toFloorId: above.id });
    expect(draft.warnings).toContain('Kitchen counter hides part of a wall.');

    expect(job.calls.map((c) => [c.pass, c.inputTokens, c.outputTokens])).toEqual([
      [1, 3000, 5000],
      [2, 6000, 5000],
    ]);
    expect(job.totalCostUsd).toBeCloseTo((9000 * 4 + 10000 * 20) / 1e6, 6);
  });

  it('sends the floor scale to Claude when it is set', async () => {
    const { floor } = await setup();
    await fetch(`${base}/floors/${floor.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: floor.version, scale: { mPerPx: 0.02 } }),
    });
    await post(floor.id);
    const job = await waitDone(floor.id);
    expect(claude.requests[0]!.text).toContain('Known scale: 0.0200000 m per px');
    expect(job.draft).toMatchObject({ scaleSource: 'floor', mPerPx: 0.02 });
  });

  it('keeps the first read when the review pass fails', async () => {
    const { floor } = await setup();
    claude.failPass = 2;
    await post(floor.id);
    const job = await waitDone(floor.id);
    expect(job.status).toBe('done');
    expect(job.draft!.warnings[0]).toMatch(/review pass failed/);
  });

  it('fails with a clear message when Claude times out', async () => {
    const { floor } = await setup();
    claude.failPass = 1;
    await post(floor.id);
    const job = await waitDone(floor.id);
    expect(job).toMatchObject({ status: 'failed', error: 'Claude did not answer in time.' });
    expect(job.draft).toBeNull();
  });

  it('refuses a second read while one runs, and can cancel it', async () => {
    const { floor } = await setup();
    let release!: () => void;
    claude.gate = new Promise((r) => (release = r));
    expect((await post(floor.id)).status).toBe(202);
    expect((await post(floor.id)).status).toBe(409);
    const cancelled = await json<DetectionJob>(
      await fetch(`${base}/floors/${floor.id}/detect`, { method: 'DELETE', headers: APP }),
    );
    expect(cancelled.status).toBe('cancelled');
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect((await waitDone(floor.id)).status).toBe('cancelled');
  });

  it('refuses to start a read without the app header', async () => {
    const { floor } = await setup();
    const res = await fetch(`${base}/floors/${floor.id}/detect`, { method: 'POST' });
    expect(res.status).toBe(403);
    expect(claude.requests).toHaveLength(0);
  });

  it('needs an uploaded image, and 404s before the first read', async () => {
    const { floor } = await setup(false);
    expect((await fetch(`${base}/floors/${floor.id}/detect`)).status).toBe(404);
    const res = await post(floor.id);
    expect(res.status).toBe(400);
    expect((await json<{ message: string }>(res)).message).toMatch(/Upload a plan image/);
  });

  it('rejects an unknown plan type', async () => {
    const { floor } = await setup();
    const res = await post(floor.id, {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planType: 'sketch' }),
    });
    expect(res.status).toBe(400);
  });
});

describe('AI plan reading without a key', () => {
  it('is off and says why', async () => {
    const config = loadConfig({
      DATABASE_URL: 'postgres://u:p@localhost:5432/db',
      MINIO_ENDPOINT: 'localhost',
      MINIO_ACCESS_KEY: 'floorplan',
      MINIO_SECRET_KEY: 'secret-secret',
      MINIO_BUCKET: 'floorplan',
    });
    const svc = new DetectionService(null, config, null as never, null as never);
    expect(svc.info()).toEqual({ enabled: false, backend: null, reviewPass: true });
    await expect(svc.start('f', {})).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
