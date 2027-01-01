/** What leaves the device is a redrawn photo, or nothing: never the file as it was chosen (PHOTOS-001). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanPhoto } from './cleanPhoto';

const SECRET = 'GPS 40.7357,-74.1724 iPhone';
const chosen = () => new File([SECRET], 'IMG_kids_school_Newark.jpg', { type: 'image/jpeg' });
const ctx = { drawImage: vi.fn(), fillRect: vi.fn(), imageSmoothingQuality: '', globalCompositeOperation: '', fillStyle: '' };
/** The file types this pretend browser can save a canvas as. */
let canSave: string[] = [];
let sizes: [number, number][] = [];
const bitmap = { width: 6000, height: 4000, close: vi.fn() };

beforeEach(() => {
  canSave = ['image/webp', 'image/jpeg']; sizes = [];
  vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as null);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function toBlob(this: HTMLCanvasElement, done: BlobCallback, type?: string) {
    sizes.push([this.width, this.height]);
    // As browsers do: a type it can't save comes back as PNG.
    const as = type && canSave.includes(type) ? type : 'image/png';
    done(new Blob([`pixels as ${as}`], { type: as }));
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('cleanPhoto', () => {
  it('draws the photo again, no bigger than needed, with none of the file’s own details or name', async () => {
    const out = (await cleanPhoto(chosen()))!;
    expect(out.type).toBe('image/webp');
    expect(out.name).toBe('photo.webp');
    expect(await out.text()).not.toContain('GPS');
    expect(sizes[0]).toEqual([2560, 1707]);
    expect(createImageBitmap).toHaveBeenCalledWith(expect.any(File), { imageOrientation: 'from-image' });
  });

  it('saves a JPG where the browser can’t save WebP (Safari), on white', async () => {
    canSave = ['image/jpeg'];
    const out = (await cleanPhoto(chosen()))!;
    expect(out.type).toBe('image/jpeg');
    expect(await out.text()).toBe('pixels as image/jpeg');
    expect(ctx.globalCompositeOperation).toBe('destination-over');
    expect(ctx.fillRect).toHaveBeenCalled();
  });

  it('answers null, never the chosen file, when it can’t be drawn or saved', async () => {
    canSave = [];
    expect(await cleanPhoto(chosen())).toBeNull();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(await cleanPhoto(chosen())).toBeNull();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('broken'); }));
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
    HTMLImageElement.prototype.decode = async () => { throw new Error('broken'); };
    expect(await cleanPhoto(chosen())).toBeNull();
  });
});
