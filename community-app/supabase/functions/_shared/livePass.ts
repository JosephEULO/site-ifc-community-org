/**
 * Live from the camera (Phase 2 plan, section 2l item 12): one provider interface, two providers.
 *   cloudflare_stream  Cloudflare Stream Live, the default (Joey, 2026-11-13). See cloudflareLive.ts.
 *   agora              Agora, which the Super Admin can switch to in Admin, Live. See agora.ts.
 * The database decides who may host or watch (public.live_pass_role) and counts minutes against the monthly ceiling;
 * a provider only turns that decision into a short-lived pass. Each provider reads its own server secrets and answers
 * null while any is missing, so the live-pass function answers 503 "Not connected yet" for that provider.
 * Nothing here calls a provider by itself: requests go through the fetch the function passes in.
 */
import { agoraChannel, AGORA_NOT_CONNECTED, buildRtcToken, randomAgoraUid, readAgoraConfig } from './agora.ts';
import { createLiveInputRequest, deleteLiveInputRequest, getLiveInputRequest, parseLiveInput, viewerPlayback } from './cloudflareLive.ts';
import { readStreamConfig } from './stream.ts';

export type LiveRole = 'host' | 'viewer';
export type CameraProvider = 'cloudflare_stream' | 'agora';

export const CAMERA_PROVIDERS: readonly CameraProvider[] = ['cloudflare_stream', 'agora'];

export const NOT_CONNECTED_BY_PROVIDER: Record<CameraProvider, string> = {
  cloudflare_stream: 'Not connected yet: Cloudflare Stream Live (camera Live).',
  agora: AGORA_NOT_CONNECTED,
};

/** Passes last 10 minutes at most; the player asks again while the session runs. */
export const PASS_TTL_SECONDS = 600;

/** What the browser needs, by provider. The WHIP address and the Agora host token are for the host only. */
export type LiveCredentials =
  | { kind: 'whip'; whipUrl: string }
  | { kind: 'whep'; whepUrl: string }
  | { kind: 'agora'; appId: string; channel: string; uid: string; token: string; clientRole: 'host' | 'audience' };

export interface LivePass { credentials: LiveCredentials; expiresAt: string }

/** The session's stream details at the provider, kept server-side (public.live_camera, service role only). */
export interface CameraStore {
  get(): Promise<{ inputUid: string | null } | null>;
  save(fields: { inputUid: string | null }): Promise<void>;
}

export interface PassContext {
  sessionId: string;
  title: string;
  role: LiveRole;
  ttlSeconds: number;
  store: CameraStore;
  fetch: typeof fetch;
  appOrigin?: string;
  now?: Date;
}

/** A refusal with the status the function should answer. */
export class PassError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export interface LivePassProvider {
  readonly name: CameraProvider;
  issuePass(ctx: PassContext): Promise<LivePass>;
  /** Tidy up at the provider when the session ends (best effort). */
  finish(ctx: Omit<PassContext, 'role' | 'ttlSeconds'>): Promise<void>;
}

export function isLiveRole(v: unknown): v is LiveRole {
  return v === 'host' || v === 'viewer';
}

export function isCameraProvider(v: unknown): v is CameraProvider {
  return v === 'cloudflare_stream' || v === 'agora';
}

const expiry = (now: Date, seconds: number) => new Date(now.getTime() + seconds * 1000).toISOString();

/** The provider for a session, or null while its secrets aren't all set (not connected yet). */
export function readLiveProvider(name: string, env: (name: string) => string | undefined): LivePassProvider | null {
  if (name === 'cloudflare_stream') {
    const config = readStreamConfig(env);
    if (!config) return null;
    return {
      name: 'cloudflare_stream',
      async issuePass(ctx) {
        const now = ctx.now ?? new Date();
        const saved = await ctx.store.get();
        if (ctx.role === 'viewer') {
          if (!saved?.inputUid) throw new PassError('The host hasn’t started the camera yet. Try again in a moment.', 409);
          const { whepUrl } = await viewerPlayback(config, saved.inputUid, { seconds: ctx.ttlSeconds, now });
          return { credentials: { kind: 'whep', whepUrl }, expiresAt: expiry(now, ctx.ttlSeconds) };
        }
        const request = saved?.inputUid
          ? getLiveInputRequest(config, saved.inputUid)
          : createLiveInputRequest(config, { sessionId: ctx.sessionId, title: ctx.title, appOrigin: ctx.appOrigin });
        const input = parseLiveInput(await (await ctx.fetch(request.url, request.init)).json(), config.customerCode);
        if (!input) throw new PassError('Cloudflare Stream didn’t give a broadcast address. Try again.', 502);
        if (!saved?.inputUid) await ctx.store.save({ inputUid: input.uid });
        return { credentials: { kind: 'whip', whipUrl: input.whipUrl }, expiresAt: expiry(now, ctx.ttlSeconds) };
      },
      async finish(ctx) {
        const saved = await ctx.store.get();
        if (!saved?.inputUid) return;
        const request = deleteLiveInputRequest(config, saved.inputUid);
        await ctx.fetch(request.url, request.init);
      },
    };
  }
  if (name === 'agora') {
    const config = readAgoraConfig(env);
    if (!config) return null;
    return {
      name: 'agora',
      async issuePass(ctx) {
        const now = ctx.now ?? new Date();
        const channel = agoraChannel(ctx.sessionId);
        const uid = randomAgoraUid();
        const token = await buildRtcToken({ config, channel, uid, role: ctx.role, ttlSeconds: ctx.ttlSeconds, issuedAt: Math.floor(now.getTime() / 1000) });
        return {
          credentials: { kind: 'agora', appId: config.appId, channel, uid: String(uid), token, clientRole: ctx.role === 'host' ? 'host' : 'audience' },
          expiresAt: expiry(now, ctx.ttlSeconds),
        };
      },
      // Agora channels close by themselves when everyone leaves; nothing to delete.
      async finish() {},
    };
  }
  return null;
}
