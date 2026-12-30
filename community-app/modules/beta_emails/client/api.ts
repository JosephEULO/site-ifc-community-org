/** Pilot emails' calls to the data service (its worker/routes.js), through the app's public door. Nothing here sends an email. */
import { call } from '@/core/public';

export type GroupId = 'founding' | 'triggered' | 'pilot' | 'phase';
export type Standing = 'proposed' | 'draft' | 'approved' | 'approved_draft_waiting';
export type BlockKey = 'heading' | 'greeting' | 'body' | 'button' | 'small';
export type FieldKey = 'subject' | BlockKey;
export interface Words { subject: string; blocks: Partial<Record<BlockKey, string>> }
export interface Version extends Words { id: string | null; version: number; createdAt?: string; approvedAt?: string | null; restoredFrom?: number | null }
export interface Field { key: FieldKey; max: number; multiline: boolean; allowed: string[]; required: string[] }
export interface VersionRow {
  id: string; version: number; status: 'draft' | 'approved'; approved: boolean; restoredFrom: number | null;
  createdBy: string | null; createdAt: string; approvedBy: string | null; approvedAt: string | null;
}
export interface EmailSummary {
  id: string; group: GroupId; name: string; when: string; who: string; sentBy: 'community' | 'website'; button: string;
  status: Standing; approvedVersion: number | null; draftVersion: number | null; sendable: false;
}
export interface EmailView extends Omit<EmailSummary, 'approvedVersion' | 'draftVersion'> {
  fields: Field[]; placeholders: Record<string, string>; proposed: Words; approved: Version | null; draft: Version | null;
  missingLinks: string[]; versions: VersionRow[];
}
export interface Preview { subject: string; html: string; text: string; wording: { id: string | null; version: number; status: string }; missingLinks: string[] }
export interface Problem { field: string; code: string; placeholder?: string; max?: number }
export type Result<T> = { ok: true; value: T } | { ok: false; errors: string[]; problems?: Problem[] };

const fail = (r: { error: { message?: string; errors?: string[] } }, fallback: string): string[] =>
  r.error.errors?.length ? r.error.errors : r.error.message ? [r.error.message] : [fallback];

export const pilotEmailsApi = {
  async list(): Promise<{ groups: { id: GroupId; label: string }[]; emails: EmailSummary[] } | null> {
    const r = await call<{ groups: { id: GroupId; label: string }[]; emails: EmailSummary[] }>('/m/beta-emails');
    return r.ok && Array.isArray(r.value?.emails) ? r.value : null;
  },
  async email(id: string): Promise<EmailView | null> {
    const r = await call<{ email: EmailView }>(`/m/beta-emails/email?id=${encodeURIComponent(id)}`);
    return r.ok && r.value?.email ? r.value.email : null;
  },
  async preview(id: string, version?: string): Promise<Preview | null> {
    const v = version ? `&version=${encodeURIComponent(version)}` : '';
    const r = await call<Preview>(`/m/beta-emails/preview?id=${encodeURIComponent(id)}${v}`);
    return r.ok && typeof r.value?.html === 'string' ? r.value : null;
  },
  async save(id: string, w: Words): Promise<Result<Version>> {
    const r = await call<{ version: Version }>('/m/beta-emails/save', { body: { id, subject: w.subject, blocks: w.blocks } });
    return r.ok && r.value?.version ? { ok: true, value: r.value.version } : { ok: false, errors: r.ok ? ['The draft couldn’t be saved. Try again.'] : fail(r, 'The draft couldn’t be saved. Try again.') };
  },
  /** versionId: a draft's id, or 'proposed' for the proposed words as they are. Approving sends nothing. */
  async approve(id: string, versionId: string): Promise<Result<null>> {
    const r = await call('/m/beta-emails/approve', { body: { id, versionId } });
    return r.ok ? { ok: true, value: null } : { ok: false, errors: fail(r, 'The words couldn’t be approved. Try again.') };
  },
  async restore(id: string, versionId: string): Promise<Result<Version>> {
    const r = await call<{ version: Version }>('/m/beta-emails/restore', { body: { id, versionId } });
    return r.ok && r.value?.version ? { ok: true, value: r.value.version } : { ok: false, errors: r.ok ? ['That version couldn’t be restored. Try again.'] : fail(r, 'That version couldn’t be restored. Try again.') };
  },
};
export type PilotEmailsApi = typeof pilotEmailsApi;
