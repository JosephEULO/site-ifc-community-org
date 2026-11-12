/**
 * The Super Admin's videos on Cloudflare Stream (plan, section 2). NOT CONNECTED YET: Stream is switched on
 * later with Joey's Cloudflare account. Until then the app uses the local mock below everywhere (preview,
 * tests and the Supabase backend alike), and the screens say "Not connected yet: Cloudflare Stream".
 *
 * The real adapter (createCloudflareStreamAdapter) talks only to the stream-video Edge Function, which holds
 * the Cloudflare settings; it is used once VITE_STREAM=cloudflare is set alongside VITE_BACKEND=supabase.
 * Members never upload video: they share links (src/core/richtext/embeds.ts).
 */
import { createMockUploadAdapter, UploadError, type UploadAdapter, type UploadProgress } from './upload';

export const STREAM_NOT_CONNECTED = 'Not connected yet: Cloudflare Stream';

export interface StreamPlayback {
  uid: string;
  /** Stream's own player, for a frame. Absent in the mock, which plays the file in this browser. */
  iframe?: string;
  hls?: string;
  /** The mock's local copy of the file. */
  src?: string;
  thumbnail?: string;
  expiresAt: number;
}

export interface StreamAdapter {
  /** False until Cloudflare Stream is switched on. */
  readonly connected: boolean;
  readonly label: string;
  /** A one-time upload address (Super Admin only; the server checks). */
  createUpload(input: { title: string; maxDurationSeconds?: number }): Promise<{ uid: string; uploadUrl: string }>;
  /** Send the file straight to Stream. */
  uploadVideo(uploadUrl: string, file: File, opts?: { onProgress?: (p: UploadProgress) => void; signal?: AbortSignal }): Promise<void>;
  /** A signed, time-limited way to play one video. */
  playback(uid: string): Promise<StreamPlayback>;
  /** A thumbnail at a moment in the video. */
  thumbnailUrl(uid: string, seconds?: number): Promise<string | undefined>;
  /** Add a WebVTT caption file in a language. */
  addCaptions(uid: string, language: string, file: File): Promise<void>;
}

const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');

/** Readable the same way the server reads a caption file (supabase/functions/_shared/stream.ts). */
export async function captionFileProblem(language: string, file: File): Promise<string | null> {
  if (!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(language)) return 'Choose the captions’ language (for example en or es).';
  if (file.size > 1024 * 1024) return 'Caption files can be up to 1 MB.';
  const text = await file.text();
  return /^﻿?WEBVTT(?:[ \t].*)?(?:\r?\n|$)/.test(text) ? null : 'Captions must be a WebVTT (.vtt) file.';
}

/** The local stand-in: "uploads" stay in this browser, ids look like Stream's, nothing leaves the page. */
export function createMockStreamAdapter(opts: { tickMs?: number; steps?: number; now?: () => number } = {}): StreamAdapter & { captionsOf(uid: string): string[] } {
  const uploader = createMockUploadAdapter({ tickMs: opts.tickMs ?? 120, steps: opts.steps ?? 14 });
  const now = opts.now ?? Date.now;
  const videos = new Map<string, { title: string; src?: string; captions: Map<string, string> }>();
  const uidFor = (uploadUrl: string) => uploadUrl.replace('mock-stream://upload/', '');
  return {
    connected: false,
    label: STREAM_NOT_CONNECTED,
    async createUpload({ title }) {
      if (!title.trim()) throw new UploadError('Give the video a title.', false);
      const uid = hex(32);
      videos.set(uid, { title: title.trim(), captions: new Map() });
      return { uid, uploadUrl: `mock-stream://upload/${uid}` };
    },
    async uploadVideo(uploadUrl, file, { onProgress, signal } = {}) {
      const video = videos.get(uidFor(uploadUrl));
      if (!video) throw new UploadError('That upload address has expired. Try again.', true);
      // The same simulated progress (and demo failure switch) as the other mock uploads.
      video.src = (await uploader.upload(file, { onProgress, signal })).url;
    },
    async playback(uid) {
      const video = videos.get(uid);
      if (!video) throw new Error('That video can’t be found.');
      return { uid, src: video.src, expiresAt: now() + 3600_000 };
    },
    async thumbnailUrl() {
      return undefined; // the mock has no frames: the post's still shows instead
    },
    async addCaptions(uid, language, file) {
      const video = videos.get(uid);
      if (!video) throw new Error('That video can’t be found.');
      const problem = await captionFileProblem(language, file);
      if (problem) throw new UploadError(problem, false);
      video.captions.set(language, URL.createObjectURL(file));
    },
    captionsOf(uid) {
      return [...(videos.get(uid)?.captions.keys() ?? [])];
    },
  };
}

/** What the real adapter needs from the Supabase client. */
export interface FunctionsClient {
  functions: { invoke(name: string, options: { body: unknown }): Promise<{ data: unknown; error: { message: string } | null }> };
}

/**
 * The real adapter, through the stream-video Edge Function. Untested against Cloudflare (no account yet);
 * its requests are checked in stream.test.ts with a stand-in client.
 */
export function createCloudflareStreamAdapter(client: FunctionsClient, fetcher: typeof fetch = fetch): StreamAdapter {
  const call = async <T>(body: Record<string, unknown>): Promise<T> => {
    const { data, error } = await client.functions.invoke('stream-video', { body });
    if (error) throw new UploadError(/503|not connected/i.test(error.message) ? STREAM_NOT_CONNECTED : 'Cloudflare Stream didn’t answer. Try again.', true);
    return data as T;
  };
  return {
    connected: true,
    label: 'Cloudflare Stream',
    createUpload: (input) => call<{ uid: string; uploadUrl: string }>({ action: 'create-upload', ...input }),
    async uploadVideo(uploadUrl, file, { onProgress, signal } = {}) {
      if (!/^https:\/\/upload\.(videodelivery\.net|cloudflarestream\.com)\//.test(uploadUrl)) throw new UploadError('That upload address can’t be used.', false);
      const form = new FormData();
      form.append('file', file, file.name);
      onProgress?.({ loaded: 0, total: file.size });
      const response = await fetcher(uploadUrl, { method: 'POST', body: form, signal });
      if (!response.ok) throw new UploadError('The video didn’t finish uploading. Try again.', true);
      onProgress?.({ loaded: file.size, total: file.size });
    },
    playback: (uid) => call<StreamPlayback>({ action: 'playback', uid }),
    async thumbnailUrl(uid) {
      return (await call<StreamPlayback>({ action: 'playback', uid })).thumbnail;
    },
    async addCaptions(uid, language, file) {
      const problem = await captionFileProblem(language, file);
      if (problem) throw new UploadError(problem, false);
      await call({ action: 'add-captions', uid, language, vtt: await file.text() });
    },
  };
}

/**
 * Super Admin video uploads in the shape the composer already uses (UploadAdapter): ask for an upload
 * address, send the file, and hand back the Stream id with a preview address.
 */
export function streamUploadAdapter(stream: StreamAdapter): UploadAdapter {
  return {
    async upload(file, { onProgress, signal }) {
      const { uid, uploadUrl } = await stream.createUpload({ title: file.name.replace(/\.[^.]+$/, '') || 'Video' });
      await stream.uploadVideo(uploadUrl, file, { onProgress, signal });
      const playback = await stream.playback(uid).catch(() => null);
      return { url: playback?.src ?? playback?.hls ?? '', kind: 'video', name: file.name, size: file.size, streamUid: uid };
    },
  };
}
