// Spike C: Claude floor plan extraction.
//   tsx src/extract.ts <image> [--type architect|listing] [--floor "Ground"] [--mpp <m per original px>]
//                              [--pass2] [--max-edge 2576] [--out out]
// Writes out/<name>/: input.png (resized copy), pass1.json, final.json, overlay.png,
// and with --pass2 also pass2-input.png, pass2.json, final.pass2.json, overlay.pass2.png.
//
// Data rule: only sample, public or BrainX-owned plans. Client plans need written approval.
import Anthropic from "@anthropic-ai/sdk";
import type { BetaContentBlockParam, BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import sharp from "sharp";
import { Agent, fetch as undiciFetch } from "undici";
import { config as loadEnv } from "dotenv";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { costUsd } from "./cost.js";
import { drawFinalOverlay, drawRawOverlay } from "./overlay.js";
import { postprocess } from "./postprocess.js";
import { toSharedPlan } from "./toSharedPlan.js";
import { PlanDocSchema } from "../vendor/plan-schema.js";
import { fill, loadPrompt } from "./prompt.js";
import type { RawExtraction } from "./types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(here, "../.env"), quiet: true });

const MODEL = "claude-opus-5-5";
// Image limit for the API is 5 MB per image (base64-decoded). Keep a margin.
const MAX_IMAGE_BYTES = 4.5 * 1024 * 1024;

export interface CallRecord {
  pass: 1 | 2;
  model: string;
  stop_reason: string | null;
  stop_details: unknown;
  fallback_ran: boolean;
  /** null when the call went through claude-bridge (it reports no token usage). */
  usage: BetaMessage["usage"] | null;
  backend: "api" | "bridge";
  cost_usd: number | null;
  latency_ms: number;
  extraction: RawExtraction | null;
  raw_text: string | null;
  parse_error: string | null;
}

/** Resized copy for Claude: long edge capped, aspect kept, never enlarged. */
export async function resizeForClaude(file: string, maxEdge: number) {
  // Apply EXIF orientation once; this upright copy is "the original" for sizes,
  // post-processing and overlays (phone photos of listings are often EXIF-rotated).
  const oriented = await sharp(file).rotate().png().toBuffer();
  const meta = await sharp(oriented).metadata();
  if (!meta.width || !meta.height) throw new Error(`Cannot read size of ${file}`);
  const base = sharp(oriented).flatten({ background: "#ffffff" })
    .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true });
  let buf = await base.clone().png({ compressionLevel: 9 }).toBuffer();
  let mediaType: "image/png" | "image/jpeg" = "image/png";
  if (buf.length > MAX_IMAGE_BYTES) { buf = await base.clone().jpeg({ quality: 90 }).toBuffer(); mediaType = "image/jpeg"; }
  const out = await sharp(buf).metadata();
  return {
    buf, mediaType, oriented,
    original: { width: meta.width, height: meta.height },
    resized: { width: out.width!, height: out.height! },
  };
}

const imageBlock = (buf: Buffer, mediaType: "image/png" | "image/jpeg"): BetaContentBlockParam => ({
  type: "image", source: { type: "base64", media_type: mediaType, data: buf.toString("base64") },
});

async function callClaude(
  client: Anthropic, pass: 1 | 2, system: string, schema: Record<string, unknown>, content: BetaContentBlockParam[],
): Promise<CallRecord> {
  const t0 = Date.now();
  // Streaming because high effort + large max_tokens can exceed the non-streaming HTTP timeout.
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    // Refusal fallback, routed by refusal category. Docs: platform.claude.com/docs/en/build-with-claude/refusals-and-fallback
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    // Adaptive is the only thinking mode on Opus 5.5. Docs: platform.claude.com/docs/en/build-with-claude/adaptive-thinking
    thinking: { type: "adaptive" },
    output_config: {
      // Docs: platform.claude.com/docs/en/build-with-claude/effort
      effort: "high",
      // Docs: platform.claude.com/docs/en/build-with-claude/structured-outputs
      format: { type: "json_schema", schema },
    },
    system,
    messages: [{ role: "user", content }],
  });
  const msg = await stream.finalMessage();
  const latency_ms = Date.now() - t0;

  const fallback_ran = (msg.usage.iterations ?? []).some((e) => e.type === "fallback_message");
  const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  let extraction: RawExtraction | null = null;
  let parse_error: string | null = null;
  if (msg.stop_reason === "end_turn") {
    try {
      extraction = JSON.parse(text) as RawExtraction;
    } catch (e) {
      parse_error = String(e);
      console.error(`pass ${pass}: response is not valid JSON (${parse_error})`);
    }
  } else if (msg.stop_reason === "refusal") {
    console.error(`pass ${pass}: refused`, JSON.stringify(msg.stop_details));
  } else if (msg.stop_reason === "max_tokens") {
    console.error(`pass ${pass}: hit max_tokens, JSON is truncated`);
  } else {
    console.error(`pass ${pass}: unexpected stop_reason ${msg.stop_reason}`);
  }
  if (fallback_ran) console.error(`pass ${pass}: served by fallback model ${msg.model}`);
  return {
    pass, model: msg.model, stop_reason: msg.stop_reason, stop_details: msg.stop_details ?? null,
    backend: "api", fallback_ran, usage: msg.usage, cost_usd: costUsd(msg.model, msg.usage), latency_ms,
    extraction, raw_text: extraction ? null : text, parse_error,
  };
}

/**
 * Local claude-bridge (user's signed-in Claude Code, counts against the user's Claude plan).
 * Selected with CLAUDE_BACKEND=bridge and CLAUDE_BRIDGE_URL in .env. Differences from the API
 * path: model alias "opus" (exact model id not reported), no stop_reason (stop_reason is null)
 * and no token usage, so cost cannot be computed. No fallbackModel: the bridge does not say
 * which model answered, so a busy-fallback to Sonnet would be scored as Opus. Fail visibly instead.
 */
const BRIDGE_TIMEOUT_MS = 1_800_000;
// The bridge replies only when the run ends; Node's default fetch gives up on headers after 300 s.
const bridgeAgent = new Agent({ headersTimeout: BRIDGE_TIMEOUT_MS + 60_000, bodyTimeout: BRIDGE_TIMEOUT_MS + 60_000 });

async function callBridge(
  pass: 1 | 2, system: string, schema: Record<string, unknown>, content: BetaContentBlockParam[],
): Promise<CallRecord> {
  const base = process.env.CLAUDE_BRIDGE_URL;
  if (!base) throw new Error("CLAUDE_BACKEND=bridge needs CLAUDE_BRIDGE_URL in .env");
  const images = content.flatMap((b) =>
    b.type === "image" && b.source.type === "base64" ? [{ mediaType: b.source.media_type, data: b.source.data }] : []);
  const prompt = content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n\n");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.CLAUDE_BRIDGE_SECRET) headers["x-bridge-secret"] = process.env.CLAUDE_BRIDGE_SECRET;
  const t0 = Date.now();
  const base_record = {
    pass, model: "opus (bridge alias)", stop_reason: null, stop_details: null, fallback_ran: false,
    usage: null, backend: "bridge" as const, cost_usd: null,
  };
  let res;
  try {
    res = await undiciFetch(new URL("/api/chat", base), {
      method: "POST", headers, dispatcher: bridgeAgent,
      body: JSON.stringify({ prompt, system, images, schema, model: "opus", effort: "high", timeoutMs: BRIDGE_TIMEOUT_MS }),
    });
  } catch (e) {
    console.error(`pass ${pass}: bridge request failed (${String(e)})`);
    return { ...base_record, latency_ms: Date.now() - t0, extraction: null, raw_text: null, parse_error: `network: ${String(e)}` };
  }
  const latency_ms = Date.now() - t0;
  const body = (await res.json().catch(() => ({}))) as { text?: string; json?: unknown; error?: string };
  if (!res.ok) console.error(`pass ${pass}: bridge HTTP ${res.status} ${body.error ?? ""}`);
  const extraction = res.ok && body.json ? (body.json as RawExtraction) : null;
  const parse_error = extraction ? null : res.ok ? "bridge reply has no json field" : `bridge HTTP ${res.status}`;
  return { ...base_record, latency_ms, extraction, raw_text: extraction ? null : (body.text ?? body.error ?? null), parse_error };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      type: { type: "string", default: "architect" },
      floor: { type: "string", default: "Ground floor" },
      mpp: { type: "string" },
      pass2: { type: "boolean", default: false },
      "max-edge": { type: "string", default: "2576" },
      out: { type: "string", default: path.resolve(here, "../out") },
    },
  });
  const file = positionals[0];
  if (!file) {
    console.error("usage: tsx src/extract.ts <image> [--type architect|listing] [--floor NAME] [--mpp M_PER_PX] [--pass2]");
    process.exit(1);
  }
  const fail = (m: string): never => { console.error(m); process.exit(1); };
  if (values.type !== "architect" && values.type !== "listing") fail(`--type must be architect or listing, got ${values.type}`);
  const maxEdge = Number(values["max-edge"]);
  if (!Number.isInteger(maxEdge) || maxEdge < 256) fail(`--max-edge must be an integer >= 256, got ${values["max-edge"]}`);
  const mppOrig = values.mpp !== undefined ? Number(values.mpp) : undefined;
  if (mppOrig !== undefined && !(Number.isFinite(mppOrig) && mppOrig > 0)) fail(`--mpp must be a positive number, got ${values.mpp}`);

  const name = path.basename(file).replace(/\.[^.]+$/, "");
  const dir = path.join(values.out, name);
  mkdirSync(dir, { recursive: true });

  const prompt = loadPrompt();
  const img = await resizeForClaude(file, maxEdge);
  writeFileSync(path.join(dir, `input.${img.mediaType === "image/png" ? "png" : "jpg"}`), img.buf);
  const sourcePng = path.join(dir, "source.png"); // EXIF-oriented original, used by overlay/reprocess
  writeFileSync(sourcePng, img.oriented);

  // Known scale is given per ORIGINAL px; Claude works in resized px.
  const mppResized = mppOrig !== undefined ? mppOrig * (img.original.width / img.resized.width) : undefined;
  const backend = process.env.CLAUDE_BACKEND === "bridge" ? "bridge" : "api";
  const client = backend === "api" ? new Anthropic() : null;
  const call = (pass: 1 | 2, content: BetaContentBlockParam[]) =>
    client ? callClaude(client, pass, prompt.system, prompt.schema, content) : callBridge(pass, prompt.system, prompt.schema, content);

  const userText = fill(prompt.pass1Template, {
    floor_name: values.floor,
    width: String(img.resized.width),
    height: String(img.resized.height),
    metres_per_pixel: mppResized !== undefined ? `${mppResized.toPrecision(6)} m per px` : "unknown",
    plan_type: values.type === "listing" ? "real-estate listing image" : "architect drawing",
  });

  console.log(`${name}: ${img.original.width}x${img.original.height} -> ${img.resized.width}x${img.resized.height}, pass 1...`);
  const p1 = await call(1, [imageBlock(img.buf, img.mediaType), { type: "text", text: userText }]);
  writeFileSync(path.join(dir, "pass1.json"), JSON.stringify({ file, source_png: sourcePng, mpp_original: mppOrig ?? null, original: img.original, resized: img.resized, media_type: img.mediaType, ...p1 }, null, 2));
  console.log(`  stop=${p1.stop_reason} in=${p1.usage?.input_tokens ?? "-"} out=${p1.usage?.output_tokens ?? "-"} $${p1.cost_usd?.toFixed(3) ?? "-"} ${(p1.latency_ms / 1000).toFixed(1)}s`);
  if (!p1.extraction) process.exit(2);

  const finish = async (ex: RawExtraction, suffix: string) => {
    const res = postprocess(ex, { originalWidth: img.original.width, originalHeight: img.original.height, mPerPx: mppOrig });
    writeFileSync(path.join(dir, `final${suffix}.json`), JSON.stringify(res, null, 2));
    // Shared @floorplan/plan-schema shape, with every invented value listed.
    const shared = toSharedPlan(res.plan, { floorId: "floor0", floorAboveId: "floor1" });
    const check = PlanDocSchema.safeParse(shared.plan);
    const schemaIssues = check.success ? [] : check.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    if (schemaIssues.length) console.error(`  plandoc fails @floorplan/plan-schema: ${schemaIssues.length} issue(s)`);
    writeFileSync(path.join(dir, `plandoc${suffix}.json`), JSON.stringify({ ...shared, schemaIssues }, null, 2));
    await sharp(await drawFinalOverlay(img.oriented, res)).toFile(path.join(dir, `overlay${suffix}.png`));
    console.log(`  walls=${res.plan.walls.length} openings=${res.plan.openings.length} rooms=${res.plan.rooms.length} scale=${res.scaleSource} warnings=${res.warnings.length}`);
  };
  await finish(p1.extraction, "");

  if (values.pass2) {
    const reviewImg = await drawRawOverlay(img.buf, p1.extraction);
    writeFileSync(path.join(dir, "pass2-input.png"), reviewImg);
    const text2 = fill(prompt.pass2Template, {
      width: String(img.resized.width), height: String(img.resized.height),
      previous_json: JSON.stringify(p1.extraction),
    });
    console.log("  pass 2...");
    const p2 = await call(2, [
      imageBlock(img.buf, img.mediaType),
      imageBlock(reviewImg, "image/png"),
      { type: "text", text: text2 },
    ]);
    writeFileSync(path.join(dir, "pass2.json"), JSON.stringify(p2, null, 2));
    console.log(`  stop=${p2.stop_reason} in=${p2.usage?.input_tokens ?? "-"} out=${p2.usage?.output_tokens ?? "-"} $${p2.cost_usd?.toFixed(3) ?? "-"} ${(p2.latency_ms / 1000).toFixed(1)}s`);
    if (p2.extraction) await finish(p2.extraction, ".pass2");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    if (err instanceof Anthropic.APIError) console.error(`API error ${err.status}: ${err.message}`);
    else console.error(err);
    process.exit(1);
  });
}
