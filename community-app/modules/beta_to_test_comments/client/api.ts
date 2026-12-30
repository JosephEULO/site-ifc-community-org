/** Pilot HQ › To test comments' calls to the data service (its worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

export interface ThreadItem { id: string; phase_id: string; title: string; steps: string; link: string | null; retired: boolean }
export interface Comment {
  id: string; body: string; created_at: string;
  author: { name: string; handle: string | null; team: boolean };
  mine: boolean; can_remove: boolean;
}
export interface Thread { item: ThreadItem; can_moderate: boolean; comments: Comment[] }
export type PostResult = { ok: true } | { ok: false; message: string | null };

export const commentsApi = {
  async thread(itemId: string): Promise<Thread | 'missing' | 'off' | null> {
    const r = await call<Thread>(`/m/beta-to-test-comments/items/${encodeURIComponent(itemId)}`);
    if (r.ok) return r.value;
    if (r.error.status === 404) return r.error.error === 'module_off' ? 'off' : 'missing';
    return null;
  },
  async post(itemId: string, body: string): Promise<PostResult> {
    const r = await call(`/m/beta-to-test-comments/items/${encodeURIComponent(itemId)}`, { method: 'POST', body: { body } });
    return r.ok ? { ok: true } : { ok: false, message: r.error.errors?.[0] ?? null };
  },
  async remove(commentId: string): Promise<boolean> {
    return (await call(`/m/beta-to-test-comments/comments/${encodeURIComponent(commentId)}/remove`, { method: 'POST' })).ok;
  },
};
export type CommentsApi = typeof commentsApi;
