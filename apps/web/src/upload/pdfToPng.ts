/** Longest side of the rendered PDF page, in pixels. Enough detail to trace walls. */
export const PDF_MAX_SIDE_PX = 4000;

/** Scale that renders a page of `width` x `height` (PDF points) with the longest side at `maxSide`. */
export function pdfRenderScale(width: number, height: number, maxSide = PDF_MAX_SIDE_PX): number {
  return maxSide / Math.max(width, height);
}

/**
 * Renders page 1 of a PDF to a PNG blob in the browser (pdf.js, loaded on demand).
 * Only the first page is used; multi-page PDFs need one upload per floor for now.
 */
export async function pdfFirstPageToPng(file: Blob): Promise<Blob> {
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: pdfRenderScale(base.width, base.height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    // White background: PDF pages are often transparent, and the editor draws on top.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))),
        'image/png',
      ),
    );
  } finally {
    await task.destroy();
  }
}
