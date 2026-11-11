import { describe, expect, it } from 'vitest';
import { createMockUploadAdapter, mockUploadSettings, validateFile } from './uploadAdapter';
import { fitWithin, optimizeImage } from './imageOptimizer';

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
  it('accepts images from everyone; video and captions only for the super-admin', () => {
    expect(validateFile(file('a.png', 'image/png'))).toBeNull();
    expect(validateFile(file('a.mov', 'video/quicktime'), { allowVideo: true })).toBeNull();
    expect(validateFile(file('subs.vtt', 'text/vtt'), { allowVideo: true })).toBeNull();
    expect(validateFile(file('a.mov', 'video/quicktime'))).toMatch(/video is shared as a link/);
    expect(validateFile(file('subs.vtt', 'text/vtt'))).toMatch(/only the community super-admin/);
  });

  it('never accepts audio files, even from the super-admin', () => {
    for (const f of [file('score.mp3', 'audio/mpeg'), file('take.wav', ''), file('mix.m4a', 'audio/mp4')]) {
      expect(validateFile(f)).toMatch(/audio is shared as a link/);
      expect(validateFile(f, { allowVideo: true })).toMatch(/audio is shared as a link/);
    }
  });

  it('rejects other types and oversized files with a helpful message', () => {
    expect(validateFile(file('notes.pdf', 'application/pdf'))).toMatch(/use a JPG/);
    const big = { name: 'huge.jpg', type: 'image/jpeg', size: 25 * 1024 * 1024 } as File;
    expect(validateFile(big)).toMatch(/larger than 20 MB/);
  });
});

describe('image optimisation', () => {
  it('fits the long edge inside the limit without enlarging', () => {
    expect(fitWithin(6000, 4000, 2560)).toEqual({ width: 2560, height: 1707 });
    expect(fitWithin(3000, 4500, 2560)).toEqual({ width: 1707, height: 2560 });
    expect(fitWithin(1200, 800, 2560)).toEqual({ width: 1200, height: 800 });
  });

  it('leaves animated GIFs and unsupported browsers alone', async () => {
    const gif = file('loop.gif', 'image/gif');
    expect(await optimizeImage(gif)).toMatchObject({ optimized: false, file: gif });
    const jpg = file('still.jpg', 'image/jpeg');
    expect(await optimizeImage(jpg)).toMatchObject({ optimized: false, file: jpg });
  });
});
