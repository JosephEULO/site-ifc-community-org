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
  /** Null when onlyIf says no, and then nothing is written. */
  put(key: string, value: ArrayBuffer | Uint8Array | ReadableStream, options?: { onlyIf?: Headers; httpMetadata?: { contentType?: string; cacheControl?: string } }): Promise<unknown>;
  list(options: { prefix: string; limit?: number }): Promise<{ objects: { key: string }[] }>;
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
  /**
   * Who answers "who is this?" and "may they?": "supabase" (the default, also when unset) asks Supabase Auth and
   * public.can_upload_media / public.can_read_media with the member's Supabase sign-in; "data" asks the Cloudflare
   * data service (/media/can-upload, /media/can-read) with the member's data-service session. Switching back is
   * this one setting.
   */
  MEDIA_AUTH?: string;
  /** The data service as a service binding (preferred: stays inside Cloudflare, no public round trip). */
  DATA?: { fetch(request: Request): Promise<Response> };
  /** The data service's address, used in "data" mode when there is no DATA binding (local runs, another account). */
  DATA_URL?: string;
}
