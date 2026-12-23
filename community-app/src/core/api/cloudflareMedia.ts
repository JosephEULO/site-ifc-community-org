/**
 * Piece 11 of the move to Cloudflare (VITE_BACKEND=cloudflare): media. Pictures and files live in R2 behind the media
 * Worker (cloudflare/media, address in VITE_MEDIA_URL) running with MEDIA_AUTH=data, so it checks the member's
 * data-service session with the data service (/media/can-upload, /media/can-read) instead of Supabase. The same upload
 * adapter and signed-link cache as supabaseApi.ts's R2 path, with the data-service session instead of Supabase's;
 * picture saves and the video link check go to the data service. Same names and types as the Supabase twin, and rows
 * are mapped through the same helpers (toMember, toSpace, toPictureJson), so screens get identical objects.
 *
 * Also here, for the two things earlier pieces left waiting: Script to Screen script uploads and links
 * (uploadChallengeScript, challengeScriptLink) and resource file downloads (resourceFileLink).
 */
import { t } from '@/core/i18n';
import { embedFromUrl, supportedEmbedSites } from '../richtext';
import type { WriteResult } from '../profile/schema';
import { createMockUploadAdapter, kindOf, newFileId, UploadError, type UploadAdapter, type UploadTarget } from '../media/upload';
import { mediaConfig, signWithWorker, type MediaConfig } from '../media/provider';
import type { Recording } from '../collab/recording';
import { createR2UploadAdapter } from '../media/r2Upload';
import { SignedUrlCache } from '../media/signedUrls';
import { createCloudflareStreamAdapter, streamUploadAdapter, type StreamAdapter } from '../media/stream';
import { dataServiceFunctions } from '../live/cloudflareLive';
import { NotOnCloudflareYet } from './chooseBackend';
import { call, completeHandoff, sessionToken, viewAsHeaders, type DataError } from './cloudflareClient';
import { activeViewAs } from '../viewAs';
import { toMember, toPictureJson, toSpace, type ProfileRow, type SpaceRow } from './supabaseApi';
import * as mockApi from './mockApi';
import type * as Mock from './mockApi';

const fail = <T>(e: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e.errors });

/**
 * The media Worker's address. On this backend files are only ever in R2 (there is no Supabase session to reach
 * Supabase Storage with), so the Worker is used whenever VITE_MEDIA_URL is set. Picture addresses elsewhere in the
 * app follow VITE_MEDIA_BACKEND, so it is set to r2 alongside. Null when no Worker is set up.
 */
export function cloudflareMediaConfig(env: Record<string, unknown> = import.meta.env): MediaConfig | null {
  const cfg = mediaConfig(env);
  return /^https?:\/\//.test(cfg.mediaUrl) ? { ...cfg, backend: 'r2' } : null;
}

let me: { token: string; id: Promise<string | null> } | null = null;

/** The signed-in member's id and data-service session token, for the media Worker, or null for a visitor. The id is
 *  read once per session (from /viewer) and kept while the token stays the same. */
export async function mediaSession(): Promise<{ userId: string; token: string } | null> {
  await completeHandoff();
  const token = sessionToken();
  if (!token) return null;
  if (me?.token !== token) {
    me = { token, id: call<{ profile: { id: string } | null }>('/viewer').then((r) => (r.ok ? r.value.profile?.id ?? null : null)) };
  }
  const entry = me;
  const id = await entry.id;
  if (!id) { if (me === entry) me = null; return null; }
  return { userId: id, token };
}

/** A time-limited link to a private file from the media Worker (which asks the data service whether the caller may
 *  see it), or null when it can't be had. download names the file when it is saved. */
export async function signMediaFile(bucket: string, path: string, ttlSeconds: number, download?: string): Promise<string | null> {
  const cfg = cloudflareMediaConfig();
  if (!cfg || !path) return null;
  try {
    await completeHandoff();
    return (await signWithWorker(cfg, sessionToken(), bucket, path, ttlSeconds, download, fetch, viewAsHeaders())).url;
  } catch {
    return null;
  }
}

/** One cache per View as level ('' when not viewing): a link signed for the Super Admin is never shown while they view the
 *  site as a member level, and each level's links are asked for with that level (X-View-As), so the media Worker gives
 *  them only for files that level may see. useSignedUrl watches again when the level changes. */
const signedUrls = new Map<string, SignedUrlCache>();
/** Synchronous, as on Supabase: hands back the cache at once; a link that can't be had rejects only its own get(). */
export const getSignedUrlCache: typeof Mock.getSignedUrlCache = () => {
  const level = activeViewAs() ?? '';
  let cache = signedUrls.get(level);
  if (!cache) {
    const headers: Record<string, string> = level ? { 'X-View-As': level } : {};
    cache = new SignedUrlCache(async (bucket, path, ttl) => {
      const cfg = cloudflareMediaConfig();
      if (!cfg) throw new Error('That picture can’t be shown.');
      await completeHandoff();
      return signWithWorker(cfg, sessionToken(), bucket, path, ttl, undefined, fetch, headers);
    });
    signedUrls.set(level, cache);
  }
  return cache;
};

let stream: StreamAdapter | null = null;
/** The same choice as cloudflareApi.ts's getStreamAdapter (the adapter keeps no state of its own). */
const streamAdapter = (): StreamAdapter => {
  stream ??= import.meta.env.VITE_STREAM === 'cloudflare' ? createCloudflareStreamAdapter(dataServiceFunctions) : mockApi.getStreamAdapter();
  return stream;
};

// Caption files for the Super Admin's videos stay in this browser until Stream is connected (as on Supabase).
const localCaptions = createMockUploadAdapter({ tickMs: 20, steps: 4 });

const notSetUp: UploadAdapter = {
  upload: async () => { throw new UploadError(new NotOnCloudflareYet('picture uploads').message, false); },
};

/** Synchronous, never throws: the adapter for one purpose. Images go to the media Worker; videos to Stream (or its mock). */
export const uploadAdapterFor: typeof Mock.uploadAdapterFor = (target: UploadTarget): UploadAdapter => {
  const cfg = cloudflareMediaConfig();
  const images = cfg ? createR2UploadAdapter({ cfg, target, session: mediaSession, signed: getSignedUrlCache(), headers: viewAsHeaders }) : notSetUp;
  if (target.purpose === 'picture') return images;
  const videos = streamUploadAdapter(streamAdapter());
  return {
    upload: (file, opts) => {
      const kind = kindOf(file);
      return (kind === 'video' ? videos : kind === 'captions' ? localCaptions : images).upload(file, opts);
    },
  };
};

/** The app's own check, then the data service's (public.video_link_site's port): both must name the same site. */
export const checkVideoLink: typeof Mock.checkVideoLink = async (url) => {
  const info = embedFromUrl(url);
  const refused = { ok: false as const, error: t('core:Richtext.cantPlay', { sites: supportedEmbedSites() }) };
  if (!info) return refused;
  const r = await call<{ site: string | null }>('/media/video-link', { body: { url: url.trim() } });
  if (!r.ok) return { ok: false, error: t('core:Richtext.cantCheck') };
  return r.value.site === info.site ? { ok: true, site: info.site } : refused;
};

/** Profile pictures and banners, kept by path with their framing; answers the member as loadMember does. */
export const setMemberPicture: typeof Mock.setMemberPicture = async (_claimed, memberId, slot, picture) => {
  const r = await call<ProfileRow>(`/profiles/${encodeURIComponent(memberId)}/picture`, { body: { slot, picture: picture ? toPictureJson(picture) : null } });
  return r.ok ? { ok: true, value: toMember(r.value) } : fail(r.error);
};

/** A Space's banner (with its gradient) or picture, for its moderators and the Super Admin. */
export const setSpacePicture: typeof Mock.setSpacePicture = async (_claimed, spaceId, slot, picture) => {
  const body: Record<string, unknown> = { slot, picture: picture ? toPictureJson(picture) : null };
  if (slot === 'banner' && picture?.shade !== undefined) body.shade = Math.round(picture.shade);
  const r = await call<SpaceRow>(`/spaces/${encodeURIComponent(spaceId)}/picture`, { body });
  return r.ok ? { ok: true, value: toSpace(r.value) } : fail(r.error);
};

// Hooks for earlier pieces ------------------------------------------------------------------------------------------

/**
 * A Script to Screen script (PDF, up to 10 MB) into the private challenge-scripts bucket, at
 * {challenge}/{member}/{file}.pdf, as supabaseChallenges.ts put it into Supabase Storage. The media Worker asks the data
 * service (private.can_upload_challenge_script). Answers the path and the name to save with the entry.
 */
export async function uploadChallengeScript(challengeId: string, file: File): Promise<WriteResult<{ path: string; name: string }>> {
  const cfg = cloudflareMediaConfig();
  if (!cfg) return fail(new NotOnCloudflareYet('script uploads').message);
  const session = await mediaSession();
  if (!session) return fail('Sign in to enter.');
  const path = `${challengeId}/${session.userId}/${newFileId()}.pdf`;
  let res: Response;
  try {
    res = await fetch(`${cfg.mediaUrl}/file`, {
      method: 'POST',
      headers: { ...viewAsHeaders(), Authorization: `Bearer ${session.token}`, 'X-Upload-Bucket': 'challenge-scripts', 'X-Upload-Path': path, 'Content-Type': 'application/pdf' },
      body: file,
    });
  } catch {
    return fail(`The script didn’t upload: ${t('core:Upload.unfinished')}`);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return fail(`The script didn’t upload: ${body?.error ?? t('core:Upload.unfinished')}`);
  }
  return { ok: true, value: { path, name: file.name.slice(0, 160) } };
}

/**
 * A project's lookbook or pitch deck (PDF, up to 10 MB; Joey, 2026-11-28: project details) into the private
 * project-files bucket, at {member}/{file}.pdf. The media Worker asks the data service (project_details must be on).
 */
export async function uploadProjectLookbook(file: File): Promise<WriteResult<{ path: string; name: string }>> {
  const cfg = cloudflareMediaConfig();
  if (!cfg) return fail(new NotOnCloudflareYet('lookbook uploads').message);
  const session = await mediaSession();
  if (!session) return fail(t('studioProjects:Details.lookbookSignIn'));
  const path = `${session.userId}/${newFileId()}.pdf`;
  let res: Response;
  try {
    res = await fetch(`${cfg.mediaUrl}/file`, {
      method: 'POST',
      headers: { ...viewAsHeaders(), Authorization: `Bearer ${session.token}`, 'X-Upload-Bucket': 'project-files', 'X-Upload-Path': path, 'Content-Type': 'application/pdf' },
      body: file,
    });
  } catch {
    return fail(t('studioProjects:Details.lookbookFailed', { why: t('core:Upload.unfinished') }));
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return fail(t('studioProjects:Details.lookbookFailed', { why: body?.error ?? t('core:Upload.unfinished') }));
  }
  return { ok: true, value: { path, name: file.name.slice(0, 120) } };
}

/**
 * A file on a bug report or an idea (switches bug_report_v2 and feature_suggestions): a PDF, a text or log file, or a
 * short MP4, MOV or WebM clip, up to 10 MB, into the private feedback-files bucket at {member}/{file}.{ext}. The media
 * Worker checks the bytes are what the name says and asks the data service.
 */
export async function uploadFeedbackFileToMedia(file: File, ext: string): Promise<WriteResult<{ bucket: 'feedback-files'; path: string; name: string; mime: string; size: number }>> {
  const cfg = cloudflareMediaConfig();
  if (!cfg) return fail(new NotOnCloudflareYet('feedback file uploads').message);
  const session = await mediaSession();
  if (!session) return fail(t('feedback:Attach.signIn'));
  const path = `${session.userId}/${newFileId()}.${ext}`;
  let res: Response;
  try {
    res = await fetch(`${cfg.mediaUrl}/file`, {
      method: 'POST',
      headers: { ...viewAsHeaders(), Authorization: `Bearer ${session.token}`, 'X-Upload-Bucket': 'feedback-files', 'X-Upload-Path': path, 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
  } catch {
    return fail(t('feedback:Attach.failed', { name: file.name, why: t('core:Upload.unfinished') }));
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return fail(t('feedback:Attach.failed', { name: file.name, why: body?.error ?? t('core:Upload.unfinished') }));
  }
  return { ok: true, value: { bucket: 'feedback-files', path, name: file.name.slice(0, 160), mime: file.type, size: file.size } };
}

/**
 * A voice or video message recorded after an unanswered call (messenger_call_messages, MSG-007), into the private
 * call-messages bucket at {member}/{voice|video}-{file}.{ext}. The media Worker checks its bytes and size, and the data
 * service whether this member may. Answers the file's path.
 */
export async function uploadCallMessageToMedia(rec: Recording): Promise<WriteResult<string>> {
  const cfg = cloudflareMediaConfig();
  if (!cfg) return fail(new NotOnCloudflareYet('voice and video messages').message);
  const session = await mediaSession();
  if (!session) return fail(t('support:Clip.signIn'));
  const path = `${session.userId}/${rec.kind}-${newFileId()}.${rec.ext}`;
  try {
    const res = await fetch(`${cfg.mediaUrl}/file`, {
      method: 'POST',
      headers: { ...viewAsHeaders(), Authorization: `Bearer ${session.token}`, 'X-Upload-Bucket': 'call-messages', 'X-Upload-Path': path, 'Content-Type': rec.blob.type || 'application/octet-stream' },
      body: rec.blob,
    });
    if (res.ok) return { ok: true, value: path };
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return fail(body?.error ?? t('support:Clip.sendFailed'));
  } catch {
    return fail(t('support:Clip.sendFailed'));
  }
}

/** A short-lived link to a bug report's or an idea's file, for its uploader and the team (the data service decides). */
export const feedbackFileLink = (bucket: 'post-images' | 'feedback-files', path: string, name?: string): Promise<string | null> => signMediaFile(bucket, path, 300, name || undefined);

/** A short-lived download link to a project's lookbook, for whoever may see the project (the data service decides). */
export const projectLookbookLink = (path: string, name?: string): Promise<string | null> => signMediaFile('project-files', path, 300, name || undefined);

/** A link to a meeting's recording, for its host and the people who were in it (the data service decides). It lasts an
 *  hour; the player asks for another one when it runs out. */
export const meetingRecordingLink = (path: string, name?: string): Promise<string | null> => signMediaFile('meeting-recordings', path, 3600, name || undefined);

/** A short-lived link to a script, for its writer and the challenge team (the data service decides). */
export const challengeScriptLink = (path: string): Promise<string | null> => signMediaFile('challenge-scripts', path, 300);

/** A short-lived download link to a resource's file, named as the file, for those who may open the resource. */
export const resourceFileLink = (path: string, fileName?: string): Promise<string | null> => signMediaFile('resources', path, 300, fileName || undefined);
