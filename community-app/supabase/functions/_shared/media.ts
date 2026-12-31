/**
 * The server half of image optimisation (plan, section 2f), shared by the optimise-image Edge Function.
 * Plain TypeScript with no Deno or Node imports, so the app's test runner checks it too
 * (media.test.ts next to this file). The image codecs themselves are passed in (ImageCodec), because
 * they are WebAssembly modules that only load inside the Edge Function.
 *
 * What it does with one upload, in order:
 *   1. reads the incoming path and refuses anything that isn't one of the app's upload paths;
 *   2. looks at the bytes themselves, not the name or the declared type: JPEG, PNG, GIF, WebP or AVIF
 *      only, 10 MB at most, 50 megapixels at most (so a tiny file can't unpack into a huge image);
 *   3. keeps the untouched original in the originals bucket (Super Admin only);
 *   4. leaves animated GIFs (and animated WebP) as they are, since re-drawing would freeze them;
 *   5. otherwise decodes to pixels, turns the picture upright from its camera orientation, shrinks it to
 *      the size cap for what it is (post 2560, banner 2400, picture 800, video still 1920), and saves it
 *      as WebP at quality 90. Saving from the pixels drops camera data, GPS included. (No AVIF copy any more,
 *      2026-11-14: encoding AVIF in WebAssembly took longer than an Edge Function's 2-second CPU limit for a
 *      banner, and WebP 90 already shows everywhere.)
 */

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_PIXELS = 50_000_000;
export const WEBP_QUALITY = 90;

/** Long-edge caps, the same as the app's IMAGE_LIMITS (src/features/media/imageOptimizer.ts). */
export const SIZE_CAPS = { post: 2560, banner: 2400, avatar: 800, poster: 1920 } as const;

/** Public pictures are kept in a few widths, largest first, so pages load the size they show. */
export const PICTURE_WIDTHS = { banner: [2400, 1200, 640], avatar: [800, 400, 160] } as const;

export const IMAGE_MIME = { jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' } as const;
export type ImageType = keyof typeof IMAGE_MIME;
/** What a profile photo (purpose portfolio) may be, by its bytes. */
export const PORTFOLIO_TYPES: readonly ImageType[] = ['jpeg', 'png', 'webp'];

export type PictureKind = 'profile' | 'space' | 'event' | 'project' | 'hero' | 'site' | 'resource' | 'rough_cut_event' | 'chapter';
export type PictureSlot = keyof typeof PICTURE_WIDTHS;

/** Where an upload is headed, read from its path in the incoming bucket (the database checks the same paths). */
export type IncomingUpload =
  | { owner: string; purpose: 'post' | 'portfolio' | 'poster'; fileId: string; ext: string }
  | { owner: string; purpose: 'picture'; kind: PictureKind; ownerId: string; slot: PictureSlot; fileId: string; ext: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FILE = /^([A-Za-z0-9_-]{8,64})\.(jpg|jpeg|png|webp|gif|avif)$/i;
// 'resource' (resource pictures), 'rough_cut_event' (Rough Cuts event covers, Joey 2026-11-28) and 'chapter' (chapter covers,
// Chapters on D1) match the site's PictureKind; the data service decides who may upload each.
const KINDS: readonly PictureKind[] = ['profile', 'space', 'event', 'project', 'hero', 'site', 'resource', 'rough_cut_event', 'chapter'];
const SITE_SLOTS = ['home_banner', 'home_lab_card', 'lab_banner', 'front_banner'];

export function parseIncomingPath(path: string): IncomingUpload | null {
  if (typeof path !== 'string' || path.length > 300 || path.includes('..')) return null;
  const parts = path.split('/');
  const file = FILE.exec(parts[parts.length - 1] ?? '');
  const owner = parts[0] ?? '';
  if (!file || !UUID.test(owner)) return null;
  const [, fileId, rawExt] = file;
  const ext = rawExt!.toLowerCase();
  if ((parts[1] === 'post' || parts[1] === 'portfolio' || parts[1] === 'poster') && parts.length === 3) {
    return { owner, purpose: parts[1], fileId: fileId!, ext };
  }
  if (parts[1] === 'picture' && parts.length === 6) {
    const kind = parts[2] as PictureKind;
    const ownerId = parts[3]!;
    const slot = parts[4] as PictureSlot;
    if (!KINDS.includes(kind) || (slot !== 'banner' && slot !== 'avatar')) return null;
    if (kind === 'site' ? !SITE_SLOTS.includes(ownerId) : !UUID.test(ownerId)) return null;
    return { owner, purpose: 'picture', kind, ownerId, slot, fileId: fileId!, ext };
  }
  return null;
}

/** The long-edge cap for an upload. */
export function capFor(upload: IncomingUpload): number {
  if (upload.purpose === 'picture') return upload.slot === 'banner' ? SIZE_CAPS.banner : SIZE_CAPS.avatar;
  if (upload.purpose === 'poster') return SIZE_CAPS.poster;
  return SIZE_CAPS.post;
}

/** Size that fits inside max × max, never enlarging. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// Looking at the bytes ------------------------------------------------------------------------------

const ascii = (b: Uint8Array, at: number, len: number) => String.fromCharCode(...b.subarray(at, at + len));
const u16be = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
const u16le = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
const u32be = (b: Uint8Array, at: number) => ((b[at]! << 24) >>> 0) + (b[at + 1]! << 16) + (b[at + 2]! << 8) + b[at + 3]!;
const u24le = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16);

/** What the file really is, from its first bytes. Anything else (video, audio, documents, SVG) is null. */
export function sniffImageType(b: Uint8Array): ImageType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b.length >= 6 && (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a')) return 'gif';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp') {
    // ISO media: AVIF only (not MP4, MOV, HEIC or 3GP, which share the same box layout).
    const size = Math.min(u32be(b, 0), b.length);
    for (let at = 8; at + 4 <= size; at += 4) {
      if (at === 12) continue; // the minor version, not a brand
      const brand = ascii(b, at, 4);
      if (brand === 'avif' || brand === 'avis') return 'avif';
    }
  }
  return null;
}

/** Width and height from the file's header, without decoding it. */
export function readDimensions(b: Uint8Array, type: ImageType): { width: number; height: number } | null {
  try {
    switch (type) {
      case 'png': return b.length >= 24 && ascii(b, 12, 4) === 'IHDR' ? { width: u32be(b, 16), height: u32be(b, 20) } : null;
      case 'gif': return b.length >= 10 ? { width: u16le(b, 6), height: u16le(b, 8) } : null;
      case 'jpeg': {
        let at = 2;
        while (at + 9 < b.length) {
          if (b[at] !== 0xff) { at += 1; continue; }
          const marker = b[at + 1]!;
          if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
          const len = u16be(b, at + 2);
          // Start-of-frame markers (baseline, progressive, ...), not DHT (C4), JPG (C8) or DAC (CC).
          if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            return { height: u16be(b, at + 5), width: u16be(b, at + 7) };
          }
          at += 2 + len;
        }
        return null;
      }
      case 'webp': {
        const chunk = ascii(b, 12, 4);
        if (chunk === 'VP8X') return { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) };
        if (chunk === 'VP8 ') return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
        if (chunk === 'VP8L') {
          const bits = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24);
          return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
        }
        return null;
      }
      case 'avif': {
        // The first image spatial extent property ("ispe"): version/flags, then width and height.
        for (let at = 4; at + 16 <= b.length; at++) {
          if (b[at] === 0x69 && ascii(b, at, 4) === 'ispe') return { width: u32be(b, at + 8), height: u32be(b, at + 12) };
        }
        return null;
      }
    }
  } catch {
    return null;
  }
}

/** A GIF with more than one frame. */
export function isAnimatedGif(b: Uint8Array): boolean {
  if (sniffImageType(b) !== 'gif' || b.length < 13) return false;
  let at = 13;
  if (b[10]! & 0x80) at += 3 * (1 << ((b[10]! & 0x07) + 1)); // global colour table
  let frames = 0;
  while (at < b.length) {
    const block = b[at]!;
    if (block === 0x3b) break; // trailer
    if (block === 0x21) { // extension: label, then sub-blocks
      at += 2;
      while (at < b.length && b[at]! !== 0) at += b[at]! + 1;
      at += 1;
    } else if (block === 0x2c) { // image descriptor
      frames += 1;
      if (frames > 1) return true;
      const packed = b[at + 9]!;
      at += 10;
      if (packed & 0x80) at += 3 * (1 << ((packed & 0x07) + 1)); // local colour table
      at += 1; // LZW minimum code size
      while (at < b.length && b[at]! !== 0) at += b[at]! + 1;
      at += 1;
    } else {
      break;
    }
  }
  return false;
}

/** An animated WebP (the animation flag in its VP8X header). */
export function isAnimatedWebp(b: Uint8Array): boolean {
  return sniffImageType(b) === 'webp' && ascii(b, 12, 4) === 'VP8X' && (b[20]! & 0x02) !== 0;
}

/**
 * The camera orientation saved in a JPEG's EXIF data (1 = upright, 2 to 8 = flipped or turned), or 1
 * when there is none.
 */
export function jpegOrientation(b: Uint8Array): number {
  if (sniffImageType(b) !== 'jpeg') return 1;
  let at = 2;
  while (at + 4 < b.length && b[at] === 0xff) {
    const marker = b[at + 1]!;
    const len = u16be(b, at + 2);
    if (marker === 0xe1 && ascii(b, at + 4, 6) === 'Exif\0\0') {
      const tiff = at + 10;
      const little = ascii(b, tiff, 2) === 'II';
      const r16 = (p: number) => (little ? u16le(b, p) : u16be(b, p));
      const r32 = (p: number) => (little ? (u16le(b, p) | (u16le(b, p + 2) << 16)) >>> 0 : u32be(b, p));
      const ifd = tiff + r32(tiff + 4);
      const count = r16(ifd);
      for (let i = 0; i < count; i++) {
        const entry = ifd + 2 + i * 12;
        if (entry + 12 > b.length) break;
        if (r16(entry) === 0x0112) {
          const value = r16(entry + 8);
          return value >= 1 && value <= 8 ? value : 1;
        }
      }
      return 1;
    }
    if (marker === 0xda) break; // image data starts: no more headers
    at += 2 + len;
  }
  return 1;
}

export interface RgbaImage { data: Uint8ClampedArray; width: number; height: number }

/** Turns decoded pixels upright for an EXIF orientation (1 to 8). */
export function orientRgba(img: RgbaImage, orientation: number): RgbaImage {
  if (orientation <= 1 || orientation > 8) return img;
  const { width: w, height: h, data } = img;
  const swap = orientation >= 5;
  const W = swap ? h : w;
  const H = swap ? w : h;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let sx: number; let sy: number;
      switch (orientation) {
        case 2: sx = w - 1 - x; sy = y; break;
        case 3: sx = w - 1 - x; sy = h - 1 - y; break;
        case 4: sx = x; sy = h - 1 - y; break;
        case 5: sx = y; sy = x; break;
        case 6: sx = y; sy = h - 1 - x; break;
        case 7: sx = w - 1 - y; sy = h - 1 - x; break;
        default: sx = w - 1 - y; sy = x; break; // 8
      }
      const from = (sy * w + sx) * 4;
      const to = (y * W + x) * 4;
      out[to] = data[from]!; out[to + 1] = data[from + 1]!; out[to + 2] = data[from + 2]!; out[to + 3] = data[from + 3]!;
    }
  }
  return { data: out, width: W, height: H };
}

export type UploadCheck =
  | { ok: true; type: ImageType; width: number; height: number; animated: boolean }
  | { ok: false; status: 413 | 415 | 422; error: string };

/** The checks every upload passes before anything is stored. */
export function checkUpload(b: Uint8Array): UploadCheck {
  if (b.length > MAX_UPLOAD_BYTES) return { ok: false, status: 413, error: 'Images can be up to 10 MB. Try exporting a smaller one.' };
  const type = sniffImageType(b);
  if (!type) return { ok: false, status: 415, error: 'That file isn’t a JPG, PNG, WebP, GIF or AVIF image. Video and audio are shared as links.' };
  const size = readDimensions(b, type);
  if (!size || size.width < 1 || size.height < 1) return { ok: false, status: 422, error: 'That image couldn’t be read. Try saving it again.' };
  if (size.width * size.height > MAX_PIXELS) return { ok: false, status: 413, error: 'That image is too large to use (over 50 megapixels).' };
  return { ok: true, type, ...size, animated: (type === 'gif' && isAnimatedGif(b)) || (type === 'webp' && isAnimatedWebp(b)) };
}

// Where the results go ---------------------------------------------------------------------------------

export type MediaBucket = 'post-images' | 'portfolio' | 'pictures';

export interface OutputFile { bucket: MediaBucket; path: string; width: number; format: 'webp' | 'gif' | 'keep'; contentType: string }

export interface OutputPlan {
  bucket: MediaBucket;
  /** The untouched original, in the originals bucket. */
  original: { path: string; contentType: string };
  /** The address the app stores: the largest WebP (or the kept animation). */
  main: string;
  files: OutputFile[];
}

/** The files one upload becomes. Animated images are kept as they are, once, at the largest size class. */
export function planOutputs(upload: IncomingUpload, check: Extract<UploadCheck, { ok: true }>): OutputPlan {
  const keepExt = check.type === 'jpeg' ? 'jpg' : check.type;
  const keepType = IMAGE_MIME[check.type];
  if (upload.purpose === 'picture') {
    const base = `${upload.kind}/${upload.ownerId}/${upload.slot}`;
    const widths = PICTURE_WIDTHS[upload.slot];
    const files: OutputFile[] = check.animated
      ? [{ bucket: 'pictures', path: `${base}/${widths[0]}/${upload.fileId}.${keepExt}`, width: widths[0], format: 'keep', contentType: keepType }]
      : widths.map((w) => ({ bucket: 'pictures' as const, path: `${base}/${w}/${upload.fileId}.webp`, width: w, format: 'webp' as const, contentType: IMAGE_MIME.webp }));
    return { bucket: 'pictures', original: { path: `pictures/${base}/${upload.fileId}.${upload.ext}`, contentType: keepType }, main: files[0]!.path, files };
  }
  const bucket: MediaBucket = upload.purpose === 'portfolio' ? 'portfolio' : 'post-images';
  const base = `${upload.owner}/${upload.fileId}`;
  const cap = capFor(upload);
  const files: OutputFile[] = check.animated
    ? [{ bucket, path: `${base}.${keepExt}`, width: cap, format: 'keep', contentType: keepType }]
    : [{ bucket, path: `${base}.webp`, width: cap, format: 'webp', contentType: IMAGE_MIME.webp }];
  return { bucket, original: { path: `${bucket}/${base}.${upload.ext}`, contentType: keepType }, main: files[0]!.path, files };
}

// The whole job, with the codecs and storage passed in --------------------------------------------------

export interface ImageCodec {
  decode(bytes: Uint8Array, type: ImageType): Promise<RgbaImage>;
  resize(img: RgbaImage, width: number, height: number): Promise<RgbaImage>;
  encodeWebp(img: RgbaImage, quality: number): Promise<Uint8Array>;
}

export interface MediaStore {
  put(bucket: MediaBucket | 'originals', path: string, bytes: Uint8Array, contentType: string): Promise<void>;
}

export interface OptimiseResult {
  bucket: MediaBucket;
  path: string;
  /** Every stored file, for srcset and clean-up. */
  files: { path: string; width: number; height: number; contentType: string }[];
  width: number;
  height: number;
  animated: boolean;
  before: number;
  after: number;
}

export class MediaError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/**
 * Profile photos (Headshots and Gallery, switch headshot_uploads, PROFILE-PHOTOS-001): a still JPG, PNG or WebP only,
 * by its bytes (never its name). Throws for anything else; other purposes pass.
 */
export function checkPortfolioPhoto(upload: IncomingUpload, check: Extract<UploadCheck, { ok: true }>): void {
  if (upload.purpose !== 'portfolio') return;
  if (!PORTFOLIO_TYPES.includes(check.type)) throw new MediaError('Profile photos can be JPG, PNG or WebP.', 415);
  if (check.animated) throw new MediaError('Use a still photo, not an animation.', 422);
}

export async function optimiseUpload(path: string, bytes: Uint8Array, userId: string, codec: ImageCodec, store: MediaStore): Promise<OptimiseResult> {
  const upload = parseIncomingPath(path);
  if (!upload || upload.owner !== userId) throw new MediaError('That upload can’t be used.', 400);
  const check = checkUpload(bytes);
  if (!check.ok) throw new MediaError(check.error, check.status);
  if (upload.purpose === 'picture' || upload.purpose === 'poster') {
    // Pictures and video stills are never animated: keep the first frame.
    if (check.animated && upload.purpose === 'poster') throw new MediaError('Use a still image for a video thumbnail.', 422);
  }
  checkPortfolioPhoto(upload, check);
  const plan = planOutputs(upload, check);

  // 3. The untouched original, for the Super Admin only.
  await store.put('originals', plan.original.path, bytes, plan.original.contentType);

  // 4. Animations stay as they are.
  if (check.animated) {
    const file = plan.files[0]!;
    await store.put(file.bucket, file.path, bytes, file.contentType);
    return { bucket: plan.bucket, path: plan.main, files: [{ path: file.path, width: check.width, height: check.height, contentType: file.contentType }], width: check.width, height: check.height, animated: true, before: bytes.length, after: bytes.length };
  }

  // 5. Upright, within the cap for each size, WebP 90.
  const decoded = await codec.decode(bytes, check.type);
  const upright = check.type === 'jpeg' ? orientRgba(decoded, jpegOrientation(bytes)) : decoded;
  const stored: OptimiseResult['files'] = [];
  const sized = new Map<number, RgbaImage>();
  let after = 0;
  let mainSize = { width: upright.width, height: upright.height };
  // Sizes come largest first; each smaller one is made from the last one made, which is quicker than
  // shrinking the full picture again (Edge Functions get 2 seconds of CPU per call).
  let previous = upright;
  for (const file of plan.files) {
    let img = sized.get(file.width);
    if (!img) {
      const target = fitWithin(upright.width, upright.height, file.width);
      img = target.width === previous.width && target.height === previous.height ? previous : await codec.resize(previous, target.width, target.height);
      sized.set(file.width, img);
      previous = img;
    }
    const out = await codec.encodeWebp(img, WEBP_QUALITY);
    await store.put(file.bucket, file.path, out, file.contentType);
    stored.push({ path: file.path, width: img.width, height: img.height, contentType: file.contentType });
    if (file.path === plan.main) { after = out.length; mainSize = { width: img.width, height: img.height }; }
  }
  return { bucket: plan.bucket, path: plan.main, files: stored, ...mainSize, animated: false, before: bytes.length, after };
}
