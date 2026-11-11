import { describe, expect, it } from 'vitest';
import { createMockUploadAdapter, mockUploadSettings, validateFile } from './uploadAdapter';

const file = (name: string, type: string, size = 1000) => new File([new Uint8Array(size)], name, { type });

describe('mock upload adapter', () => {
  it('reports progress and resolves with a local URL', async () => {
    const adapter = createMockUploadAdapter({ tickMs: 1, steps: 4 });
    const seen: number[] = [];
    const result = await adapter.upload(file('still.jpg', 'image/jpeg'), { onProgress: (p) => seen.push(p.loaded / p.total) });
    expect(seen.at(-1)).toBe(1);
    expect(result.kind).toBe('image');
    expect(result.url).toMatch(/^blob:/);
  });

  it('can simulate a failure that a retry recovers from', async () => {
    const adapter = createMockUploadAdapter({ tickMs: 1, steps: 4 });
    mockUploadSettings.failNext = true;
    await expect(adapter.upload(file('clip.mp4', 'video/mp4'), {})).rejects.toThrow(/connection dropped/);
    await expect(adapter.upload(file('clip.mp4', 'video/mp4'), {})).resolves.toMatchObject({ kind: 'video' });
  });

  it('cancels when aborted', async () => {
    const adapter = createMockUploadAdapter({ tickMs: 5, steps: 10 });
    const controller = new AbortController();
    const pending = adapter.upload(file('clip.mp4', 'video/mp4'), { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow(/cancelled/);
  });
});

describe('file validation', () => {
  it('accepts images, video and captions', () => {
    expect(validateFile(file('a.png', 'image/png'))).toBeNull();
    expect(validateFile(file('a.mov', 'video/quicktime'))).toBeNull();
    expect(validateFile(file('subs.vtt', 'text/vtt'))).toBeNull();
  });

  it('rejects other types and oversized files with a helpful message', () => {
    expect(validateFile(file('notes.pdf', 'application/pdf'))).toMatch(/use a JPG/);
    const big = { name: 'huge.jpg', type: 'image/jpeg', size: 25 * 1024 * 1024 } as File;
    expect(validateFile(big)).toMatch(/larger than 20 MB/);
  });
});
