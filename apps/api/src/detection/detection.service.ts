/**
 * AI floor plan reading (M4). A read takes one to three minutes, longer than the web proxies wait
 * for one HTTP response, so it runs as a job: POST starts it, GET polls it. Jobs live in memory
 * (single-user local app); the last job per floor is kept until the next one starts.
 *
 * Steps (docs/ai-extraction-prompt.md): resized copy of the stored image, pass 1 (extract),
 * pass 2 (review with an overlay, on by default), post-processing in code, PlanDoc mapping.
 */
import {
  DEFAULT_M_PER_PX,
  type DetectBody,
  type DetectionCall,
  type DetectionDraft,
  type DetectionInfo,
  type DetectionJob,
  PlanDocSchema,
} from '@floorplan/plan-schema';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  ServiceUnavailableException,
  BadRequestException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Readable } from 'node:stream';
import { DataSource } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { FloorEntity } from '../database/entities.js';
import { ImageStore } from '../storage/image-store.js';
import {
  CLAUDE_CLIENT,
  ExtractionError,
  type ClaudeClient,
  type ClaudeReply,
} from './claude.client.js';
import { drawReviewOverlay, prepareImage, type PreparedImage } from './image.js';
import { postprocess } from './postprocess.js';
import { OUTPUT_SCHEMA, PASS1_TEMPLATE, PASS2_TEMPLATE, SYSTEM_PROMPT } from './prompt.js';
import { parseRaw } from './raw-schema.js';
import { toPlanDoc, type FloorTarget } from './to-plan-doc.js';
import type { RawExtraction } from './types.js';

/** Replaces `{{key ...}}` placeholders; the whole `{{...}}` becomes vars[key]. */
export function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-z_]+)[^}]*\}\}/g, (m, key: string) => {
    const v = vars[key];
    if (v === undefined) throw new Error(`No value for template placeholder ${m}`);
    return v;
  });
}

interface FloorContext {
  id: string;
  name: string;
  imageKey: string;
  mPerPx: number;
  stairTarget: FloorTarget | null;
}

interface RunningJob {
  job: DetectionJob;
  abort: AbortController;
}

const PLAN_TYPE = { architect: 'architect drawing', listing: 'real-estate listing image' };

@Injectable()
export class DetectionService implements OnModuleDestroy {
  private readonly logger = new Logger(DetectionService.name);
  private readonly jobs = new Map<string, RunningJob>();

  constructor(
    @Inject(CLAUDE_CLIENT) private readonly claude: ClaudeClient | null,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectDataSource() private readonly db: DataSource,
    private readonly images: ImageStore,
  ) {}

  info(): DetectionInfo {
    return {
      enabled: this.claude !== null,
      backend: this.claude?.backend ?? null,
      reviewPass: this.config.ai.reviewPass,
    };
  }

  /** Starts a read of the floor's stored image. 409 if one is already running for this floor. */
  async start(floorId: string, body: DetectBody): Promise<DetectionJob> {
    if (!this.claude) {
      throw new ServiceUnavailableException(
        'AI reading is off: the API has no ANTHROPIC_API_KEY (or CLAUDE_BRIDGE_URL for local tests).',
      );
    }
    if (this.jobs.get(floorId)?.job.status === 'running') {
      throw new ConflictException('A read is already running for this floor.');
    }
    // Reserve the slot before any await, so two quick POSTs cannot start two paid runs.
    const entry: RunningJob = {
      abort: new AbortController(),
      job: {
        floorId,
        status: 'running',
        stage: 'reading',
        startedAt: new Date().toISOString(),
        finishedAt: null,
        error: null,
        draft: null,
        calls: [],
        totalCostUsd: null,
      },
    };
    const previous = this.jobs.get(floorId);
    this.jobs.set(floorId, entry);
    let floor: FloorContext;
    try {
      floor = await this.floorContext(floorId);
    } catch (err) {
      if (previous) this.jobs.set(floorId, previous);
      else this.jobs.delete(floorId);
      throw err;
    }
    void this.run(entry, this.claude, floor, body.planType ?? 'architect');
    return structuredClone(entry.job);
  }

  get(floorId: string): DetectionJob {
    const entry = this.jobs.get(floorId);
    if (!entry) throw new NotFoundException('No AI read for this floor yet');
    return structuredClone(entry.job);
  }

  /** Cancels a running read. The finished job stays readable. */
  cancel(floorId: string): DetectionJob {
    const entry = this.jobs.get(floorId);
    if (!entry) throw new NotFoundException('No AI read for this floor yet');
    if (entry.job.status === 'running') {
      entry.abort.abort();
      this.finish(entry, 'cancelled', 'Cancelled.');
    }
    return structuredClone(entry.job);
  }

  onModuleDestroy(): void {
    for (const entry of this.jobs.values()) entry.abort.abort();
  }

  private async run(
    entry: RunningJob,
    claude: ClaudeClient,
    floor: FloorContext,
    planType: keyof typeof PLAN_TYPE,
  ): Promise<void> {
    const { job, abort } = entry;
    const signal = abort.signal;
    try {
      const img = await prepareImage(await this.readImage(floor.imageKey));
      // The floor's scale is per original pixel; Claude works on the resized copy.
      const known = floor.mPerPx !== DEFAULT_M_PER_PX ? floor.mPerPx : undefined;
      const mppResized =
        known !== undefined ? known * (img.original.width / img.resized.width) : undefined;
      const pass1Text = fill(PASS1_TEMPLATE, {
        floor_name: floor.name,
        width: String(img.resized.width),
        height: String(img.resized.height),
        metres_per_pixel:
          mppResized !== undefined ? `${mppResized.toPrecision(6)} m per px` : 'unknown',
        plan_type: PLAN_TYPE[planType],
      });
      const p1 = await this.call(entry, claude, 1, [img], pass1Text, signal);
      let raw = this.checkAnswer(p1, img);
      const warnings: string[] = [];

      if (this.config.ai.reviewPass) {
        job.stage = 'reviewing';
        const overlay = await drawReviewOverlay(img.data, raw);
        const pass2Text = fill(PASS2_TEMPLATE, {
          width: String(img.resized.width),
          height: String(img.resized.height),
          previous_json: JSON.stringify(raw),
        });
        try {
          const overlayImg: PreparedImage = { ...img, ...overlay };
          const p2 = await this.call(entry, claude, 2, [img, overlayImg], pass2Text, signal);
          raw = this.checkAnswer(p2, img);
        } catch (err) {
          if (signal.aborted) throw err;
          // The first read is still a usable draft.
          warnings.push(`The review pass failed, so this is the first read only: ${message(err)}`);
          this.logger.warn(`AI read floor ${floor.id}: review pass failed (${message(err)})`);
        }
      }

      if (signal.aborted) return;
      job.stage = 'processing';
      job.draft = this.toDraft(raw, img, floor, known, warnings);
      this.finish(entry, 'done', null);
      this.logTotals(floor.id, job);
    } catch (err) {
      if (signal.aborted) return;
      this.logger.warn(`AI read floor ${floor.id} failed: ${message(err)}`);
      this.finish(entry, 'failed', message(err));
    }
  }

  private async call(
    entry: RunningJob,
    claude: ClaudeClient,
    pass: 1 | 2,
    images: PreparedImage[],
    text: string,
    signal: AbortSignal,
  ): Promise<ClaudeReply> {
    const reply = await claude.call({
      system: SYSTEM_PROMPT,
      schema: OUTPUT_SCHEMA,
      images: images.map((i) => ({ data: i.data, mediaType: i.mediaType })),
      text,
      signal,
    });
    const u = reply.usage;
    const call: DetectionCall = {
      pass,
      model: reply.model,
      inputTokens: u?.inputTokens ?? null,
      outputTokens: u?.outputTokens ?? null,
      cacheReadInputTokens: u?.cacheReadInputTokens ?? null,
      cacheCreationInputTokens: u?.cacheCreationInputTokens ?? null,
      costUsd: reply.costUsd,
      latencyMs: reply.latencyMs,
    };
    entry.job.calls.push(call);
    // Token usage per call, to estimate the cost per plan (docs/plan.md, risks).
    this.logger.log(
      `AI read floor ${entry.job.floorId} pass ${pass}: model=${reply.model} ` +
        (u
          ? `in=${u.inputTokens} out=${u.outputTokens} cache_read=${u.cacheReadInputTokens} ` +
            `cache_write=${u.cacheCreationInputTokens} cost_usd=${reply.costUsd?.toFixed(4) ?? 'unknown'}`
          : 'usage=not reported (claude-bridge)') +
        ` latency_s=${(reply.latencyMs / 1000).toFixed(1)}` +
        (reply.fallbackRan ? ' (served by the fallback model)' : ''),
    );
    return reply;
  }

  /** The answer must match the schema and be in the pixel frame we sent. */
  private checkAnswer(reply: ClaudeReply, img: PreparedImage): RawExtraction {
    const raw = parseRaw(reply.json);
    if (!raw)
      throw new ExtractionError('Claude returned an answer in the wrong shape.', 'bad_answer');
    // Claude echoes the image size; trust the size we sent, which is the frame it answered in.
    return { ...raw, image: { ...img.resized } };
  }

  private toDraft(
    raw: RawExtraction,
    img: PreparedImage,
    floor: FloorContext,
    knownMPerPx: number | undefined,
    extraWarnings: string[],
  ): DetectionDraft {
    const res = postprocess(raw, {
      originalWidth: img.original.width,
      originalHeight: img.original.height,
      mPerPx: knownMPerPx,
      // No scale anywhere: keep the floor's own, so the draft lines up with the image.
      defaultMPerPx: floor.mPerPx,
    });
    const mapped = toPlanDoc(res.plan, { floorId: floor.id, stairTarget: floor.stairTarget });
    const check = PlanDocSchema.safeParse(mapped.plan);
    if (!check.success) {
      const issues = check.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`);
      throw new Error(`The draft did not pass the plan schema (${issues.join('; ')})`);
    }
    const scaleSource = res.scaleSource === 'given' ? 'floor' : res.scaleSource;
    const warnings = [
      ...extraWarnings,
      ...raw.warnings,
      ...res.warnings.filter((w) => !w.startsWith('No scale given')),
      ...mapped.dropped.map((d) => `Left out ${d}`),
    ];
    if (scaleSource === 'default') {
      warnings.unshift('No scale found on the plan: set it with the scale tool.');
    }
    return {
      plan: check.data,
      mPerPx: res.mPerPx,
      scaleSource,
      confidence: mapped.confidence,
      warnings,
      defaulted: mapped.defaulted,
    };
  }

  private finish(entry: RunningJob, status: DetectionJob['status'], error: string | null): void {
    const job = entry.job;
    job.status = status;
    job.stage = null;
    job.error = error;
    job.finishedAt = new Date().toISOString();
    const costs = job.calls.map((c) => c.costUsd);
    job.totalCostUsd =
      costs.length > 0 && costs.every((c) => c !== null)
        ? costs.reduce((s, c) => s + (c ?? 0), 0)
        : null;
  }

  private logTotals(floorId: string, job: DetectionJob): void {
    const sum = (k: 'inputTokens' | 'outputTokens') =>
      job.calls.every((c) => c[k] !== null) ? job.calls.reduce((s, c) => s + (c[k] ?? 0), 0) : null;
    const d = job.draft!;
    this.logger.log(
      `AI read floor ${floorId} done: calls=${job.calls.length} in=${sum('inputTokens') ?? 'unknown'} ` +
        `out=${sum('outputTokens') ?? 'unknown'} cost_usd=${job.totalCostUsd?.toFixed(4) ?? 'unknown'} ` +
        `walls=${d.plan.walls.length} openings=${d.plan.openings.length} rooms=${d.plan.rooms.length} ` +
        `stairs=${d.plan.stairs.length} devices=${d.plan.devices.length} scale=${d.scaleSource}`,
    );
  }

  private async floorContext(floorId: string): Promise<FloorContext> {
    const floor = await this.db.manager.findOne(FloorEntity, { where: { id: floorId } });
    if (!floor) throw new NotFoundException('Floor not found');
    if (!floor.imageKey) throw new BadRequestException('Upload a plan image for this floor first.');
    const siblings = await this.db.manager.find(FloorEntity, {
      where: { projectId: floor.projectId },
      select: { id: true, index: true },
    });
    // Same rule as the editor's stair tool: the next floor up, else the next floor down.
    const above = siblings
      .filter((f) => f.index > floor.index)
      .sort((a, b) => a.index - b.index)[0];
    const below = siblings
      .filter((f) => f.index < floor.index)
      .sort((a, b) => b.index - a.index)[0];
    const stairTarget: FloorTarget | null = above
      ? { id: above.id, direction: 'up' }
      : below
        ? { id: below.id, direction: 'down' }
        : null;
    return {
      id: floor.id,
      name: floor.name,
      imageKey: floor.imageKey,
      mPerPx: floor.scale.mPerPx,
      stairTarget,
    };
  }

  private async readImage(key: string): Promise<Buffer> {
    const { body } = await this.images.get(key);
    const chunks: Buffer[] = [];
    for await (const chunk of body as Readable) chunks.push(Buffer.from(chunk as Uint8Array));
    return Buffer.concat(chunks);
  }
}

function message(err: unknown): string {
  if (err instanceof ExtractionError) return err.message;
  return err instanceof Error ? err.message : String(err);
}
