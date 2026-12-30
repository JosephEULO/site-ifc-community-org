/** Self-tape uploads' calls to the data service (its worker/routes.js), through the app's public door. */
import { call, dataUrl, sendFile, type DataError } from '@/core/public';

export interface Tape { content_type: string; size_bytes: number; uploaded_at: string }
export interface MyTapeCall {
  application_id: string; call_id: string; title: string; role_name: string | null; status: string; applied_at: string;
  closes_on: string | null; open: boolean; tape: Tape | null;
}
export interface CallTape { application_id: string; applicant: { id: string; name: string }; content_type: string; size_bytes: number; uploaded_at: string }
export interface Limits { max_bytes: number; kinds: string[]; keep_days: number; ready: boolean }
export type Result<T> = { ok: true; value: T } | { ok: false; error: DataError };

const app = (id: string) => `/m/self-tape-upload/applications/${encodeURIComponent(id)}`;

export const tapeApi = {
  async limits(): Promise<Limits | null> {
    const r = await call<Limits>('/m/self-tape-upload/limits');
    return r.ok ? r.value : null;
  },
  async mine(): Promise<MyTapeCall[] | null> {
    const r = await call<MyTapeCall[]>('/m/self-tape-upload/mine');
    return r.ok ? r.value : null;
  },
  async forCall(callId: string): Promise<CallTape[] | null> {
    const r = await call<CallTape[]>(`/m/self-tape-upload/calls/${encodeURIComponent(callId)}`);
    return r.ok ? r.value : null;
  },
  upload(applicationId: string, file: File, onProgress?: (share: number) => void): Promise<Result<Tape>> {
    return sendFile<Tape>(`${app(applicationId)}/tape`, file, onProgress);
  },
  async remove(applicationId: string): Promise<Result<true>> {
    return call<true>(`${app(applicationId)}/tape`, { method: 'DELETE' });
  },
  /** A link that plays the tape for ten minutes, for a video tag (no session needed). */
  async playUrl(applicationId: string): Promise<string | null> {
    const r = await call<{ path: string }>(`${app(applicationId)}/play`, { method: 'POST' });
    return r.ok ? `${dataUrl()}${r.value.path}` : null;
  },
};
export type TapeApi = typeof tapeApi;

/** The file a member picked, checked in the browser first (the data service checks again, from the bytes). */
export function fileProblem(file: File, limits: Limits): 'kind' | 'size' | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const typeOk = ['video/mp4', 'video/quicktime', 'video/webm'].includes(file.type) || limits.kinds.includes(ext);
  if (!typeOk) return 'kind';
  if (file.size > limits.max_bytes) return 'size';
  return null;
}
