/** The /changelog's calls to the data service (its worker/routes.js and the comments' routes), through the app's public door. */
import { call } from '@/core/public';

export type Kind = 'fix' | 'feature' | 'improvement';
export const KINDS: readonly Kind[] = ['fix', 'feature', 'improvement'];
export interface Link { kind: 'bug' | 'idea'; id: string }
export interface Item {
  id: string; kind: Kind; title: string; body: string; shipped_on: string; published: boolean; retired: boolean;
  credits: { name: string; profile_id?: string }[];
  credits_hidden?: number; links?: Link[];
  counts?: { comments: number; claps: number; works: number };
  mine?: { clapped: boolean; works: boolean };
}
export interface Changelog { can_edit: boolean; comments_on: boolean; signed_in: boolean; items: Item[] }
export interface Comment { id: string; body: string; created_at: string; name: string; handle: string; team: boolean; mine: boolean; reported: boolean; can_delete: boolean; can_report: boolean }
export interface Draft { kind: Kind; title: string; body: string; shipped_on: string; links: Link[] }
export type Outcome = { ok: true } | { ok: false; message: string };

const outcome = (r: { ok: boolean; error?: { errors: string[] } }): Outcome => (r.ok ? { ok: true } : { ok: false, message: r.error?.errors[0] ?? '' });

export const changelogApi = {
  async list(): Promise<Changelog | null> {
    const r = await call<Changelog>('/m/changelog/items');
    return r.ok ? r.value : null;
  },
  async myCredit(): Promise<boolean | null> {
    const r = await call<{ hide_credit: boolean }>('/m/changelog/me');
    return r.ok ? r.value.hide_credit : null;
  },
  async setCredit(hide: boolean): Promise<Outcome> { return outcome(await call('/m/changelog/me/credit', { method: 'PUT', body: { hide } })); },
  async add(d: Draft): Promise<Outcome> { return outcome(await call('/m/changelog/items', { method: 'POST', body: d })); },
  async edit(id: string, d: Partial<Draft>): Promise<Outcome> { return outcome(await call(`/m/changelog/items/${id}`, { method: 'PUT', body: d })); },
  async publish(id: string, published: boolean): Promise<Outcome> { return outcome(await call(`/m/changelog/items/${id}/publish`, { method: 'POST', body: { published } })); },
  async retire(id: string, retired: boolean): Promise<Outcome> { return outcome(await call(`/m/changelog/items/${id}/retire`, { method: 'POST', body: { retired } })); },
  // Comments, 👏 and ✓ Works for me (module changelog_comments).
  async comments(id: string): Promise<Comment[] | null> {
    const r = await call<Comment[]>(`/m/changelog-comments/items/${id}/comments`);
    return r.ok ? r.value : null;
  },
  async comment(id: string, body: string): Promise<Outcome> { return outcome(await call(`/m/changelog-comments/items/${id}/comments`, { method: 'POST', body: { body } })); },
  async deleteComment(id: string): Promise<Outcome> { return outcome(await call(`/m/changelog-comments/comments/${id}`, { method: 'DELETE' })); },
  async reportBug(id: string): Promise<Outcome> { return outcome(await call(`/m/changelog-comments/comments/${id}/report-bug`, { method: 'POST', body: {} })); },
  async clap(id: string, on: boolean): Promise<Outcome> { return outcome(await call(`/m/changelog-comments/items/${id}/clap`, { method: 'PUT', body: { on } })); },
  async works(id: string, on: boolean): Promise<Outcome> { return outcome(await call(`/m/changelog-comments/items/${id}/works`, { method: 'PUT', body: { on } })); },
};
export type ChangelogApi = typeof changelogApi;

/** Links typed one per line as "bug <id>" or "idea <id>" (a colon works too). Null when a line can't be read. */
export function parseLinks(text: string): Link[] | null {
  const out: Link[] = [];
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const m = /^(bug|idea)\s*[:\s]\s*([0-9a-f-]{36})$/i.exec(line);
    if (!m) return null;
    out.push({ kind: (m[1] ?? '').toLowerCase() as Link['kind'], id: (m[2] ?? '').toLowerCase() });
  }
  return out;
}
export const linksText = (links: Link[] = []) => links.map((l) => `${l.kind} ${l.id}`).join('\n');
