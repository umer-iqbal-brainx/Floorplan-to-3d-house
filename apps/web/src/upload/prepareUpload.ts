import { MAX_IMAGE_BYTES } from '@floorplan/plan-schema';

export type UploadKind = 'image' | 'pdf';

/** Decides how a picked file is uploaded, or throws a message for the user. */
export function uploadKind(file: { name: string; type: string; size: number }): UploadKind {
  const name = file.name.toLowerCase();
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (['image/png', 'image/jpeg'].includes(file.type) || /\.(png|jpe?g)$/.test(name)) {
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error(`Image is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB`);
    }
    return 'image';
  }
  throw new Error('Use a PNG, JPG or PDF file');
}

/** Turns the picked file into a PNG/JPEG blob ready for upload. */
export async function prepareUpload(file: File): Promise<Blob> {
  if (uploadKind(file) === 'image') return withImageType(file);
  const { pdfFirstPageToPng } = await import('./pdfToPng');
  const png = await pdfFirstPageToPng(file);
  if (png.size > MAX_IMAGE_BYTES) throw new Error('Rendered PDF page is too large');
  return png;
}

/**
 * The API parses only `image/png` and `image/jpeg` bodies, but browsers can report an empty type.
 * Fill it in from the extension (the server still checks the bytes).
 */
export function withImageType(file: { name: string; type: string } & Blob): Blob {
  if (file.type === 'image/png' || file.type === 'image/jpeg') return file;
  const type = file.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
  return new Blob([file], { type });
}
