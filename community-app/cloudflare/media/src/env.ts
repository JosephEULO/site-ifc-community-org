/**
 * What the media Worker is given by Cloudflare (wrangler.jsonc). Only the few parts of each binding this Worker
 * uses are typed here, so it needs no extra packages.
 */
export interface R2ObjectBody {
  body: ReadableStream;
  httpEtag: string;
  size: number;
  httpMetadata?: { contentType?: string };
}

export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  head(key: string): Promise<{ size: number } | null>;
  put(key: string, value: ArrayBuffer | Uint8Array | ReadableStream, options?: { httpMetadata?: { contentType?: string; cacheControl?: string } }): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}

export interface ImageTransformOptions { width?: number; height?: number; fit?: 'scale-down' | 'contain' | 'cover' | 'crop' | 'pad' }
export interface ImageOutputOptions { format: 'image/webp' | 'image/jpeg' | 'image/png' | 'image/avif'; quality?: number; anim?: boolean }

export interface ImageTransformer {
  transform(options: ImageTransformOptions): ImageTransformer;
  output(options: ImageOutputOptions): Promise<{ response(): Response }>;
}

export interface ImagesBinding {
  input(stream: ReadableStream): ImageTransformer;
}

export interface Env {
  /** One R2 bucket per environment (ifc-media-dev, ifc-media-staging); the app's buckets are folders in it. */
  MEDIA: R2Bucket;
  /** Cloudflare Images, for making the WebP sizes. */
  IMAGES: ImagesBinding;
  /** The Supabase project this Worker checks sign-ins and permissions against. */
  SUPABASE_URL: string;
  /** Supabase's public (anon) key: the same one the app ships. Not a secret. */
  SUPABASE_ANON_KEY: string;
  /** Addresses of the app allowed to call this Worker, comma separated. */
  APP_ORIGINS: string;
  /** Signs private file links. A Worker secret the deploy workflow makes once; nobody types it. */
  MEDIA_SIGNING_KEY: string;
}
