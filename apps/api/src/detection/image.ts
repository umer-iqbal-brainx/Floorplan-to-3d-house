/**
 * Image handling for the extraction: the resized copy Claude sees, and the pass-2 review overlay.
 * The original stays untouched in MinIO.
 */
import sharp from 'sharp';
import type { RawExtraction } from './types.js';

/** Long edge of the copy sent to Claude (as in Spike C). */
export const MAX_EDGE_PX = 2576;
/** The API takes up to 5 MB per image (base64-decoded); keep a margin. */
const MAX_SENT_BYTES = 4.5 * 1024 * 1024;

export type SentMediaType = 'image/png' | 'image/jpeg';

export interface PreparedImage {
  data: Buffer;
  mediaType: SentMediaType;
  /** Size of the stored image as the browser shows it (EXIF orientation applied). */
  original: { width: number; height: number };
  /** Size of `data`, the pixel frame Claude answers in. */
  resized: { width: number; height: number };
}

/** Resized copy for Claude: long edge capped, aspect kept, never enlarged, white background. */
export async function prepareImage(stored: Buffer, maxEdge = MAX_EDGE_PX): Promise<PreparedImage> {
  // Browsers draw plan images with their EXIF orientation applied, so the editor's pixel frame
  // is the upright one. Apply it once here so both frames match.
  const upright = await sharp(stored).rotate().png().toBuffer();
  const meta = await sharp(upright).metadata();
  if (!meta.width || !meta.height) throw new Error('Cannot read the plan image size');
  const base = sharp(upright)
    .flatten({ background: '#ffffff' })
    .resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true });
  let data = await base.clone().png({ compressionLevel: 9 }).toBuffer();
  let mediaType: SentMediaType = 'image/png';
  if (data.length > MAX_SENT_BYTES) {
    data = await base.clone().jpeg({ quality: 90 }).toBuffer();
    mediaType = 'image/jpeg';
  }
  const out = await sharp(data).metadata();
  return {
    data,
    mediaType,
    original: { width: meta.width, height: meta.height },
    resized: { width: out.width!, height: out.height! },
  };
}

/**
 * Pass-2 overlay: Claude's own walls (red), openings (blue) and devices (green dots) over the resized image, in its
 * pixel frame, as the pass-2 message in docs/ai-extraction-prompt.md describes.
 */
export async function drawReviewOverlay(
  resized: Buffer,
  raw: RawExtraction,
): Promise<{ data: Buffer; mediaType: SentMediaType }> {
  const img = sharp(resized);
  const { width, height } = await img.metadata();
  if (!width || !height) throw new Error('Cannot read the resized image size');
  const sw = Math.max(2, Math.round(Math.max(width, height) / 400));
  const n = (v: number) => (Number.isFinite(v) ? v : 0);
  const parts: string[] = [];
  for (const w of raw.walls) {
    parts.push(
      `<line x1="${n(w.x1)}" y1="${n(w.y1)}" x2="${n(w.x2)}" y2="${n(w.y2)}" stroke="red" stroke-width="${sw}" stroke-opacity="0.8"/>`,
    );
  }
  for (const o of raw.openings) {
    parts.push(
      `<line x1="${n(o.x1)}" y1="${n(o.y1)}" x2="${n(o.x2)}" y2="${n(o.y2)}" stroke="blue" stroke-width="${sw * 2}" stroke-opacity="0.8"/>`,
    );
  }
  for (const d of raw.devices) {
    parts.push(
      `<circle cx="${n(d.x)}" cy="${n(d.y)}" r="${sw * 3}" fill="limegreen" fill-opacity="0.75" stroke="darkgreen" stroke-width="${Math.max(1, sw / 2)}"/>`,
    );
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${parts.join('')}</svg>`;
  const drawn = img
    .flatten({ background: '#ffffff' })
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }]);
  // Same 5 MB per-image cap as the plan copy: photo-like plans fall back to JPEG.
  const png = await drawn.clone().png({ compressionLevel: 9 }).toBuffer();
  if (png.length <= MAX_SENT_BYTES) return { data: png, mediaType: 'image/png' };
  return { data: await drawn.clone().jpeg({ quality: 90 }).toBuffer(), mediaType: 'image/jpeg' };
}
