/**
 * Recording a meeting (REC-001, switch meeting_recording, off to start): the calls behind the screens, on the Cloudflare
 * data service (cloudflare/data/src/modules/meetingRecording.js). The preview has no video service, so there it keeps
 * nothing and lists nothing; Supabase never had meetings to record. There is no way in here for a call between members.
 */
import { BACKEND } from '../api/backend';
import { call, completeHandoff, dataUrl, sessionToken, viewAsHeaders } from '../api/cloudflareClient';
import { meetingRecordingLink } from '../api/cloudflareMedia';
import type { WriteResult } from '../profile/schema';

export interface MeetingRecording {
  id: string; meetingId: string | null; spaceId: string | null; title: string; host: string;
  startedAt: string; endedAt: string | null; bytes: number; expiresAt: string | null;
  /** Only for someone who may watch it. */
  path?: string; mine?: boolean;
  /** Only in the Super Admin's list. */
  status?: 'recording' | 'ended' | 'ready';
}

const real = BACKEND === 'cloudflare';
const id = (s: string) => encodeURIComponent(s);
async function act<T>(path: string, body: unknown, preview: T): Promise<WriteResult<T>> {
  if (!real) return { ok: true, value: preview };
  const r = await call<T>(path, { body });
  return r.ok ? { ok: true, value: r.value } : { ok: false, errors: r.error.errors };
}

/** The host asks everyone in the meeting; asking is the host's own yes. */
export const askToRecord = (meetingId: string) => act('/meeting-recordings', { meeting: meetingId }, { id: 'preview' });
export const answerRecording = (recordingId: string, agree: boolean) => act(`/meeting-recordings/${id(recordingId)}/answer`, { agree }, { ok: true });
export const startRecording = (recordingId: string, type: string) => act(`/meeting-recordings/${id(recordingId)}/start`, { type }, { ok: true });
export const stopRecording = (recordingId: string) => act(`/meeting-recordings/${id(recordingId)}/stop`, {}, { ok: true });
export const finishRecording = (recordingId: string) => act(`/meeting-recordings/${id(recordingId)}/finish`, {}, { kept: false });

/** One part of the file. over: the service takes no more of it. */
export async function sendPart(recordingId: string, n: number, part: Blob, last: boolean): Promise<{ ok: true } | { ok: false; over: boolean }> {
  if (!real) return { ok: true };
  try {
    await completeHandoff();
    const res = await fetch(`${dataUrl()}/meeting-recordings/${id(recordingId)}/parts/${n}${last ? '?last=1' : ''}`, {
      method: 'POST', headers: { ...viewAsHeaders(), Authorization: `Bearer ${sessionToken() ?? ''}`, 'Content-Type': 'application/octet-stream' }, body: part,
    });
    if (res.ok) return { ok: true };
    // A refusal won't change by trying again; a server error might.
    return { ok: false, over: res.status < 500 };
  } catch {
    return { ok: false, over: false };
  }
}

export async function myRecordings(): Promise<MeetingRecording[]> {
  if (!real) return [];
  const r = await call<MeetingRecording[]>('/meeting-recordings');
  return r.ok ? r.value : [];
}
/** Super Admin: which recordings exist. */
export async function allRecordings(): Promise<MeetingRecording[]> {
  if (!real) return [];
  const r = await call<MeetingRecording[]>('/meeting-recordings/all');
  return r.ok ? r.value : [];
}
export async function deleteRecording(recordingId: string): Promise<WriteResult<true>> {
  if (!real) return { ok: true, value: true };
  const r = await call<true>(`/meeting-recordings/${id(recordingId)}`, { method: 'DELETE' });
  return r.ok ? { ok: true, value: true } : { ok: false, errors: r.error.errors };
}
export const recordingLink = (path: string, name?: string) => meetingRecordingLink(path, name);
