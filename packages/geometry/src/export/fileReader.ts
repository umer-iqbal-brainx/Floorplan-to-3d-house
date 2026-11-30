/**
 * GLTFExporter turns its output into bytes with `FileReader`, which browsers have and Node does
 * not. In Node (tests, any future server-side export) this installs a minimal stand-in once,
 * built on `Blob.arrayBuffer()`. Browsers are left alone.
 */
interface BlobLike {
  readonly type: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

class MinimalFileReader {
  result: ArrayBuffer | string | null = null;
  error: unknown = null;
  onloadend: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;

  readAsArrayBuffer(blob: BlobLike): void {
    this.read(blob, (buf) => buf);
  }

  readAsDataURL(blob: BlobLike): void {
    this.read(blob, (buf) => `data:${blob.type || 'application/octet-stream'};base64,${b64(buf)}`);
  }

  private read(blob: BlobLike, map: (buf: ArrayBuffer) => ArrayBuffer | string): void {
    blob.arrayBuffer().then(
      (buf) => {
        this.result = map(buf);
        this.onloadend?.();
      },
      (err: unknown) => {
        this.error = err;
        this.onerror?.(err);
        this.onloadend?.();
      },
    );
  }
}

function b64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

declare function btoa(data: string): string;

export function ensureFileReader(): void {
  const g = globalThis as { FileReader?: unknown };
  if (typeof g.FileReader === 'undefined') g.FileReader = MinimalFileReader;
}
