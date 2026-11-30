import type { ImageContentType } from '@floorplan/plan-schema';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];

/** Content type from the file's magic bytes, or `null` if it is neither PNG nor JPEG. */
export function sniffImageType(data: Uint8Array): ImageContentType | null {
  const starts = (sig: number[]) => sig.every((b, i) => data[i] === b);
  if (starts(PNG)) return 'image/png';
  if (starts(JPEG)) return 'image/jpeg';
  return null;
}

export const IMAGE_EXTENSION: Record<ImageContentType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
};

export function contentTypeOfKey(key: string): ImageContentType {
  return key.endsWith('.png') ? 'image/png' : 'image/jpeg';
}
