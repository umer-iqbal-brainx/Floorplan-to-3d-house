import { MAX_IMAGE_BYTES } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { pdfRenderScale } from './pdfToPng';
import { uploadKind, withImageType } from './prepareUpload';

describe('uploadKind', () => {
  it('accepts PNG, JPG and PDF by type or extension', () => {
    expect(uploadKind({ name: 'a.png', type: 'image/png', size: 10 })).toBe('image');
    expect(uploadKind({ name: 'a.JPEG', type: '', size: 10 })).toBe('image');
    expect(uploadKind({ name: 'plan.pdf', type: 'application/pdf', size: 10 })).toBe('pdf');
  });

  it('rejects other files and oversized images', () => {
    expect(() => uploadKind({ name: 'a.gif', type: 'image/gif', size: 10 })).toThrow(/PNG/);
    expect(() =>
      uploadKind({ name: 'a.png', type: 'image/png', size: MAX_IMAGE_BYTES + 1 }),
    ).toThrow(/larger/);
  });
});

describe('pdfRenderScale', () => {
  it('fits the longest side', () => {
    expect(pdfRenderScale(842, 595, 4000)).toBeCloseTo(4000 / 842);
    expect(pdfRenderScale(595, 842, 1000)).toBeCloseTo(1000 / 842);
  });
});

describe('withImageType', () => {
  it('fills in a missing type from the extension', () => {
    const named = (name: string, type: string) =>
      Object.assign(new Blob(['x'], { type }), { name });
    expect(withImageType(named('a.PNG', '')).type).toBe('image/png');
    expect(withImageType(named('a.jpg', '')).type).toBe('image/jpeg');
    expect(withImageType(named('a.png', 'image/png')).type).toBe('image/png');
  });
});
