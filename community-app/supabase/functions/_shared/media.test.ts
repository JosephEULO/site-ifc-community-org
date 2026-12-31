/**
 * The parts of the optimise-image Edge Function that run without its WebAssembly codecs: reading the
 * path, checking the bytes, orientation, sizing, where files go, and the whole job with a stand-in codec.
 * Not covered here (needs Deno and the codecs): real WebP and AVIF encoding quality.
 */
import { describe, expect, it } from 'vitest';
import { IMAGE_LIMITS } from '../../../src/features/media/imageOptimizer';
import {
  checkPortfolioPhoto, checkUpload, fitWithin, isAnimatedGif, isAnimatedWebp, jpegOrientation, MAX_UPLOAD_BYTES, MediaError, optimiseUpload, orientRgba,
  parseIncomingPath, planOutputs, readDimensions, SIZE_CAPS, sniffImageType, type ImageCodec, type MediaStore, type RgbaImage,
} from './media';

const ME = '11111111-2222-4333-8444-555555555555';
const SPACE = '99999999-8888-4777-8666-555555555555';
const bytes = (...parts: (number[] | string)[]) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >>> 8) & 255];
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];

function png(width: number, height: number) {
  return bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], be32(13), 'IHDR', be32(width), be32(height), [8, 6, 0, 0, 0], [0, 0, 0, 0]);
}
/** A JPEG with an EXIF orientation (big-endian TIFF) and a baseline frame header. */
function jpeg(width: number, height: number, orientation?: number) {
  const exif = orientation ? bytes([0xff, 0xe1], [0, 34], 'Exif', [0, 0], 'MM', [0, 42], be32(8), [0, 1], [0x01, 0x12], [0, 3], be32(1), [0, orientation, 0, 0], be32(0)) : bytes();
  const sof = bytes([0xff, 0xc0], [0, 17], [8], [height >> 8, height & 255], [width >> 8, width & 255], [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return new Uint8Array([...bytes([0xff, 0xd8]), ...exif, ...sof, ...bytes([0xff, 0xda], [0, 2], [0xff, 0xd9])]);
}
function gif(frames: number) {
  const frame = bytes([0x21, 0xf9, 4, 0, 0, 0, 0, 0], [0x2c], le16(0), le16(0), le16(2), le16(2), [0], [2, 2, 0x4c, 0x01, 0]);
  return new Uint8Array([...bytes('GIF89a', le16(2), le16(2), [0x80, 0, 0], [0, 0, 0, 255, 255, 255]), ...Array.from({ length: frames }, () => [...frame]).flat(), 0x3b]);
}
function webpVp8x(width: number, height: number, animated = false) {
  return bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8X', [10, 0, 0, 0], [animated ? 0x02 : 0, 0, 0, 0], le24(width - 1), le24(height - 1));
}
function avif(width: number, height: number) {
  return bytes(be32(28), 'ftyp', 'avif', be32(0), 'mif1', 'miaf', 'MA1B', be32(20), 'ispe', be32(0), be32(width), be32(height));
}
const mp4 = () => bytes(be32(24), 'ftyp', 'isom', be32(512), 'isom', 'mp41');

describe('reading an upload path', () => {
  it('knows the app’s upload paths and nothing else', () => {
    expect(parseIncomingPath(`${ME}/post/abcdefgh12.jpg`)).toEqual({ owner: ME, purpose: 'post', fileId: 'abcdefgh12', ext: 'jpg' });
    expect(parseIncomingPath(`${ME}/picture/space/${SPACE}/banner/abcdefgh12.PNG`)).toMatchObject({ purpose: 'picture', kind: 'space', ownerId: SPACE, slot: 'banner', ext: 'png' });
    expect(parseIncomingPath(`${ME}/picture/site/home_banner/banner/abcdefgh12.webp`)).toMatchObject({ kind: 'site', ownerId: 'home_banner' });
    // Resource pictures and Rough Cuts event covers go through the same upload (the data service decides who may).
    expect(parseIncomingPath(`${ME}/picture/resource/${SPACE}/avatar/abcdefgh12.jpg`)).toMatchObject({ kind: 'resource', ownerId: SPACE, slot: 'avatar' });
    expect(parseIncomingPath(`${ME}/picture/rough_cut_event/${SPACE}/banner/abcdefgh12.jpg`)).toMatchObject({ kind: 'rough_cut_event', ownerId: SPACE, slot: 'banner' });
    // Chapter covers (Chapters on D1, Code check H1): the media Worker must accept them too.
    expect(parseIncomingPath(`${ME}/picture/chapter/${SPACE}/banner/abcdefgh12.jpg`)).toMatchObject({ kind: 'chapter', ownerId: SPACE, slot: 'banner' });
    for (const bad of [`${ME}/post/short.jpg`, `${ME}/post/abcdefgh12.mp4`, `${ME}/reel/abcdefgh12.jpg`, `${ME}/post/../abcdefgh12.jpg`,
      `not-a-uuid/post/abcdefgh12.jpg`, `${ME}/picture/space/${SPACE}/cover/abcdefgh12.jpg`, `${ME}/picture/site/elsewhere/banner/abcdefgh12.jpg`]) {
      expect(parseIncomingPath(bad), bad).toBeNull();
    }
  });
});

describe('checking the bytes', () => {
  it('tells images apart by their contents, not their names', () => {
    expect(sniffImageType(png(10, 10))).toBe('png');
    expect(sniffImageType(jpeg(10, 10))).toBe('jpeg');
    expect(sniffImageType(gif(1))).toBe('gif');
    expect(sniffImageType(webpVp8x(10, 10))).toBe('webp');
    expect(sniffImageType(avif(10, 10))).toBe('avif');
    expect(sniffImageType(mp4())).toBeNull(); // same box layout as AVIF, but a video
    expect(sniffImageType(bytes('ID3', [4, 0, 0]))).toBeNull(); // MP3
    expect(sniffImageType(bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffImageType(bytes('%PDF-1.7'))).toBeNull();
  });

  it('reads the size from the header', () => {
    expect(readDimensions(png(4000, 3000), 'png')).toEqual({ width: 4000, height: 3000 });
    expect(readDimensions(jpeg(1920, 1080, 6), 'jpeg')).toEqual({ width: 1920, height: 1080 });
    expect(readDimensions(gif(1), 'gif')).toEqual({ width: 2, height: 2 });
    expect(readDimensions(webpVp8x(3000, 2000), 'webp')).toEqual({ width: 3000, height: 2000 });
    expect(readDimensions(avif(1200, 800), 'avif')).toEqual({ width: 1200, height: 800 });
  });

  it('spots animations', () => {
    expect(isAnimatedGif(gif(1))).toBe(false);
    expect(isAnimatedGif(gif(3))).toBe(true);
    expect(isAnimatedWebp(webpVp8x(10, 10, true))).toBe(true);
    expect(isAnimatedWebp(webpVp8x(10, 10))).toBe(false);
  });

  it('refuses non-images, files over 10 MB and images too big to unpack', () => {
    expect(checkUpload(mp4())).toMatchObject({ ok: false, status: 415 });
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    big.set(png(10, 10));
    expect(checkUpload(big)).toMatchObject({ ok: false, status: 413 });
    expect(checkUpload(png(20_000, 20_000))).toMatchObject({ ok: false, status: 413 });
    expect(checkUpload(bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a]))).toMatchObject({ ok: false, status: 422 });
    expect(checkUpload(gif(2))).toMatchObject({ ok: true, type: 'gif', animated: true });
  });
});

describe('turning pictures upright', () => {
  it('reads the camera orientation', () => {
    expect(jpegOrientation(jpeg(10, 10))).toBe(1);
    expect(jpegOrientation(jpeg(10, 10, 6))).toBe(6);
    expect(jpegOrientation(png(10, 10))).toBe(1);
  });

  // A 2 × 1 picture: red on the left, blue on the right.
  const red = [255, 0, 0, 255];
  const blue = [0, 0, 255, 255];
  const img: RgbaImage = { data: new Uint8ClampedArray([...red, ...blue]), width: 2, height: 1 };
  const pixels = (i: RgbaImage) => Array.from({ length: i.width * i.height }, (_, k) => (i.data[k * 4] === 255 ? 'R' : 'B')).join('');

  it.each([
    [1, 2, 1, 'RB'], [2, 2, 1, 'BR'], [3, 2, 1, 'BR'], [4, 2, 1, 'RB'],
    [5, 1, 2, 'RB'], [6, 1, 2, 'RB'], [7, 1, 2, 'BR'], [8, 1, 2, 'BR'],
  ])('orientation %i gives a %i × %i picture reading %s', (o, w, h, expected) => {
    const out = orientRgba(img, o);
    expect([out.width, out.height]).toEqual([w, h]);
    expect(pixels(out)).toBe(expected);
  });
});

describe('sizes and places', () => {
  it('uses the same caps as the app', () => {
    expect(SIZE_CAPS).toEqual(IMAGE_LIMITS);
    expect(fitWithin(6000, 4000, SIZE_CAPS.post)).toEqual({ width: 2560, height: 1707 });
    expect(fitWithin(500, 300, SIZE_CAPS.avatar)).toEqual({ width: 500, height: 300 }); // never enlarged
  });

  it('keeps post pictures private, banners public by size, and every original for the Super Admin', () => {
    const ok = checkUpload(png(4000, 3000));
    if (!ok.ok) throw new Error('fixture');
    const post = planOutputs(parseIncomingPath(`${ME}/post/abcdefgh12.png`)!, ok);
    expect(post).toMatchObject({ bucket: 'post-images', main: `${ME}/abcdefgh12.webp`, original: { path: `post-images/${ME}/abcdefgh12.png` } });
    expect(post.files.map((f) => f.path)).toEqual([`${ME}/abcdefgh12.webp`]);
    const banner = planOutputs(parseIncomingPath(`${ME}/picture/space/${SPACE}/banner/abcdefgh12.png`)!, ok);
    expect(banner.bucket).toBe('pictures');
    expect(banner.main).toBe(`space/${SPACE}/banner/2400/abcdefgh12.webp`);
    expect(banner.files.map((f) => f.path)).toEqual([2400, 1200, 640].map((w) => `space/${SPACE}/banner/${w}/abcdefgh12.webp`));
    expect(banner.original.path).toBe(`pictures/space/${SPACE}/banner/abcdefgh12.png`);
    expect(planOutputs(parseIncomingPath(`${ME}/picture/rough_cut_event/${SPACE}/banner/abcdefgh12.png`)!, ok).main).toBe(`rough_cut_event/${SPACE}/banner/2400/abcdefgh12.webp`);
  });
});

describe('the whole job, with a stand-in codec', () => {
  function setup() {
    const stored: { bucket: string; path: string; bytes: Uint8Array; type: string }[] = [];
    const store: MediaStore = { put: async (bucket, path, b, type) => { stored.push({ bucket, path, bytes: b, type }); } };
    const calls: string[] = [];
    const codec: ImageCodec = {
      decode: async (b, type) => {
        const size = readDimensions(b, type)!;
        calls.push(`decode ${type}`);
        return { data: new Uint8ClampedArray(size.width * size.height * 4), width: size.width, height: size.height };
      },
      resize: async (_i, width, height) => { calls.push(`resize ${width}x${height}`); return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
      encodeWebp: async (i, q) => { calls.push(`webp ${i.width}x${i.height} q${q}`); return new Uint8Array(10); },
    };
    return { stored, store, calls, codec };
  }

  it('keeps the original, turns it upright, caps it and saves WebP 90 made from the pixels (no AVIF: too slow for the 2-second CPU limit)', async () => {
    const { stored, store, calls, codec } = setup();
    const source = jpeg(4000, 3000, 6); // a portrait photo saved sideways
    const result = await optimiseUpload(`${ME}/post/abcdefgh12.jpg`, source, ME, codec, store);
    expect(stored[0]).toMatchObject({ bucket: 'originals', path: `post-images/${ME}/abcdefgh12.jpg`, type: 'image/jpeg' });
    expect(stored[0]!.bytes).toBe(source); // untouched
    expect(calls).toEqual(['decode jpeg', 'resize 1920x2560', 'webp 1920x2560 q90']);
    expect(result).toMatchObject({ bucket: 'post-images', path: `${ME}/abcdefgh12.webp`, width: 1920, height: 2560, animated: false, after: 10 });
    // What people see comes from the encoder, never the uploaded bytes, so the camera data is gone.
    for (const file of stored.slice(1)) expect(file.bytes).not.toBe(source);
  });

  it('makes each banner size from one upright copy', async () => {
    const { stored, store, calls, codec } = setup();
    await optimiseUpload(`${ME}/picture/space/${SPACE}/banner/abcdefgh12.png`, png(3000, 1000), ME, codec, store);
    expect(calls.filter((c) => c.startsWith('resize'))).toEqual(['resize 2400x800', 'resize 1200x400', 'resize 640x213']);
    expect(stored.filter((f) => f.bucket === 'pictures')).toHaveLength(3);
  });

  it('leaves animated GIFs alone', async () => {
    const { stored, store, calls, codec } = setup();
    const source = gif(3);
    const result = await optimiseUpload(`${ME}/post/abcdefgh12.gif`, source, ME, codec, store);
    expect(calls).toEqual([]);
    expect(stored.map((f) => [f.bucket, f.path])).toEqual([['originals', `post-images/${ME}/abcdefgh12.gif`], ['post-images', `${ME}/abcdefgh12.gif`]]);
    expect(stored[1]!.bytes).toBe(source);
    expect(result).toMatchObject({ animated: true, path: `${ME}/abcdefgh12.gif` });
  });

  it('refuses someone else’s upload, and anything that isn’t an image, before storing anything', async () => {
    const { stored, store, codec } = setup();
    await expect(optimiseUpload(`${SPACE}/post/abcdefgh12.jpg`, jpeg(10, 10), ME, codec, store)).rejects.toMatchObject({ status: 400 });
    await expect(optimiseUpload(`${ME}/post/abcdefgh12.jpg`, mp4(), ME, codec, store)).rejects.toBeInstanceOf(MediaError);
    await expect(optimiseUpload(`${ME}/poster/abcdefgh12.gif`, gif(3), ME, codec, store)).rejects.toMatchObject({ status: 422 });
    expect(stored).toEqual([]);
  });
});

describe('profile photos (purpose portfolio, PROFILE-PHOTOS-001)', () => {
  const ok = (b: Uint8Array) => { const c = checkUpload(b); if (!c.ok) throw new Error(c.error); return c; };
  const at = (ext: string) => parseIncomingPath(`${ME}/portfolio/abcdefgh12.${ext}`)!;
  it('takes a still JPG, PNG or WebP, by its bytes', () => {
    expect(() => checkPortfolioPhoto(at('jpg'), ok(jpeg(800, 1000)))).not.toThrow();
    expect(() => checkPortfolioPhoto(at('png'), ok(png(800, 1000)))).not.toThrow();
    expect(() => checkPortfolioPhoto(at('webp'), ok(webpVp8x(800, 1000)))).not.toThrow();
  });
  it('refuses a GIF or AVIF (even named .jpg) and an animated WebP', () => {
    expect(() => checkPortfolioPhoto(at('jpg'), ok(gif(1)))).toThrow(new MediaError('Profile photos can be JPG, PNG or WebP.', 415));
    expect(() => checkPortfolioPhoto(at('jpg'), ok(avif(800, 1000)))).toThrow('Profile photos can be JPG, PNG or WebP.');
    expect(() => checkPortfolioPhoto(at('webp'), ok(webpVp8x(800, 1000, true)))).toThrow('Use a still photo, not an animation.');
  });
  it('leaves every other purpose as it was', () => {
    expect(() => checkPortfolioPhoto(parseIncomingPath(`${ME}/post/abcdefgh12.gif`)!, ok(gif(3)))).not.toThrow();
  });
  it('the whole job refuses a GIF profile photo before storing anything', async () => {
    const stored: string[] = [];
    const store: MediaStore = { put: async (_b, path) => { stored.push(path); } };
    const codec = {} as ImageCodec;
    await expect(optimiseUpload(`${ME}/portfolio/abcdefgh12.gif`, gif(1), ME, codec, store)).rejects.toThrow('Profile photos can be JPG, PNG or WebP.');
    expect(stored).toEqual([]);
  });
});
