/**
 * Recording a voice or video message in the browser (messenger_call_messages, MSG-007). MP4 comes first because it plays
 * everywhere: Safari has always recorded it and newer Chrome and Edge can. Firefox and older Chrome record WebM (or Ogg),
 * which older iPhones may not play; the player says so then.
 */
export type ClipKind = 'voice' | 'video';
export interface ClipFormat { mimeType: string; ext: 'mp4' | 'webm' | 'ogg' }

/** The same limits as the data service and the media Worker. */
export const CLIP_LIMITS = { seconds: 60, bytes: { voice: 2 * 1024 * 1024, video: 10 * 1024 * 1024 } } as const;
/** About 0.5 MB a minute for a voice message and 7 MB for a video one. */
export const CLIP_BITS = { audio: 64_000, video: 850_000 } as const;

const FORMATS: Record<ClipKind, ClipFormat[]> = {
  voice: [
    { mimeType: 'audio/mp4;codecs=mp4a.40.2', ext: 'mp4' }, { mimeType: 'audio/webm;codecs=opus', ext: 'webm' }, { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
    { mimeType: 'audio/mp4', ext: 'mp4' }, { mimeType: 'audio/webm', ext: 'webm' },
  ],
  video: [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' }, { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/mp4', ext: 'mp4' }, { mimeType: 'video/webm', ext: 'webm' },
  ],
};

/** The first format this browser can record, or null when it can't record at all. */
export function clipFormat(kind: ClipKind, can: ((type: string) => boolean) | null = typeof MediaRecorder === 'undefined' ? null : (type) => MediaRecorder.isTypeSupported(type)): ClipFormat | null {
  return can ? FORMATS[kind].find((f) => can(f.mimeType)) ?? null : null;
}

/** A finished recording, still only in this browser. */
export interface Recording { kind: ClipKind; blob: Blob; ext: ClipFormat['ext']; ms: number; width: number | null; height: number | null }
