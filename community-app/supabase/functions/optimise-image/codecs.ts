/**
 * The image codecs for optimise-image: WebAssembly builds of libjpeg-turbo/MozJPEG, libpng, libwebp and
 * libavif (jSquash) plus a small GIF reader. They load only inside the Edge Function (Deno).
 *
 * UNTESTED LOCALLY: there is no Deno or network access to these packages in the build environment, so the
 * decoding, resizing and encoding here have not been run. Everything around them (checks, orientation,
 * sizes, where files go) is tested in ../_shared/media.test.ts with a stand-in codec. Try this on a local
 * Supabase stack (`supabase functions serve`) before relying on it.
 */
import { decode as decodeJpeg } from 'npm:@jsquash/jpeg@1.6.0';
import { decode as decodePng } from 'npm:@jsquash/png@3.1.1';
import { decode as decodeWebp, encode as encodeWebp } from 'npm:@jsquash/webp@1.5.0';
import { decode as decodeAvif, encode as encodeAvif } from 'npm:@jsquash/avif@2.1.1';
import resize from 'npm:@jsquash/resize@2.1.1';
import { GifReader } from 'npm:omggif@1.0.10';
import type { ImageCodec, ImageType, RgbaImage } from '../_shared/media.ts';

// Deno has no ImageData; the codecs only need its three fields.
if (typeof (globalThis as { ImageData?: unknown }).ImageData === 'undefined') {
  (globalThis as { ImageData?: unknown }).ImageData = class {
    constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
  };
}

const toImageData = (img: RgbaImage) => new ImageData(img.data, img.width, img.height);
const fromImageData = (d: { data: Uint8ClampedArray; width: number; height: number }): RgbaImage => ({ data: d.data, width: d.width, height: d.height });
const buffer = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

export const codec: ImageCodec = {
  async decode(bytes: Uint8Array, type: ImageType) {
    switch (type) {
      case 'jpeg': return fromImageData(await decodeJpeg(buffer(bytes)));
      case 'png': return fromImageData(await decodePng(buffer(bytes)));
      case 'webp': return fromImageData(await decodeWebp(buffer(bytes)));
      case 'avif': {
        const d = await decodeAvif(buffer(bytes));
        if (!d) throw new Error('That AVIF image couldn’t be read.');
        return fromImageData(d);
      }
      case 'gif': {
        // Only still GIFs get here (animated ones are kept as they are): the first frame.
        const reader = new GifReader(bytes);
        const data = new Uint8ClampedArray(reader.width * reader.height * 4);
        reader.decodeAndBlitFrameRGBA(0, data);
        return { data, width: reader.width, height: reader.height };
      }
    }
  },
  async resize(img, width, height) {
    return fromImageData(await resize(toImageData(img), { width, height, method: 'lanczos3', premultiply: true, linearRGB: true }));
  },
  async encodeWebp(img, quality) {
    return new Uint8Array(await encodeWebp(toImageData(img), { quality }));
  },
  async encodeAvif(img, quality) {
    return new Uint8Array(await encodeAvif(toImageData(img), { quality }));
  },
};
