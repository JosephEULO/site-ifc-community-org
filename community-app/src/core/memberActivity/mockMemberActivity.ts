/**
 * The preview's member activity page, as cloudflare/data/src/modules/memberActivityPage.js serves it. Posts and comments
 * come from the preview's own posts; the rest is a small fixed sample (one entry or two per filter) so every button can be
 * tried. Same rules as the data service: Super Admin sees everything, a moderator the Moderation filter only, nobody
 * their own page, and View as nothing. Opening the first page is noted in demoMemberActivityViews().
 */
import { adminStore } from '../api/adminStore';
import { buildViewer, getMemberById } from '../api/mockApi';
import { postStore } from '../api/postStore';
import { canModerate, isSuperAdmin } from '../permissions';
import type { Viewer } from '../types';
import { ACTIVITY_FILTERS, type ActivityEntry, type ActivityFilter, type ActivityFilterOrAll, type ActivityResult } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 60;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
export const PAGE_SIZE = 25;
const HOUR = 3600e3;

let views: { actorId: string; target: string; filter: ActivityFilterOrAll }[] = [];
export const demoMemberActivityViews = () => views;
export function resetDemoMemberActivity(): void { views = []; }

const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

/** The fixed sample: plain-language kinds the page knows, with the people the preview has. */
function sample(memberId: string): ActivityEntry[] {
  const e = (id: string, hours: number, kind: string, category: ActivityEntry['category'], actor: ActivityEntry['actor'], extra: Partial<ActivityEntry> = {}): ActivityEntry =>
    ({ id: `demo-${id}-${memberId}`, at: ago(hours), kind, category, staff: actor.type === 'ai' || actor.type === 'staff', actor, reason: null, details: {}, ...extra });
  return [
    e('warn', 5, 'audit', 'moderation', { type: 'ai' }, { reason: 'kindness_code', details: { area: 'member_activity', action: 'member_warning', level: 2 } }),
    e('report', 30, 'reported_about', 'moderation', { type: 'someone' }, { reason: 'spam' }),
    e('signin', 2, 'sign_in', 'account', { type: 'member' }),
    e('tour', 300, 'tour_finished', 'invites', { type: 'member' }),
    e('bio', 50, 'audit', 'profile', { type: 'staff', name: 'Rae Okafor' }, { details: { area: 'member', text: 'Edited a member’s profile' } }),
    e('handle', 400, 'handle_changed', 'profile', { type: 'member' }),
    e('project', 120, 'project_joined', 'projects', { type: 'member' }, { details: { title: 'Harbor Lights', role: 'member' } }),
    e('invite', 700, 'invite_accepted', 'invites', { type: 'member' }),
    e('code', 699, 'kindness_code_agreed', 'invites', { type: 'member' }, { details: { version: '1' } }),
  ];
}

function entriesFor(memberId: string): ActivityEntry[] {
  const out: ActivityEntry[] = [];
  for (const p of postStore.all()) {
    if (p.authorId === memberId) {
      out.push({ id: `p-${p.id}`, at: p.createdAt, kind: 'post', category: 'posts', staff: false, actor: { type: 'member' }, reason: null,
        details: { postKind: p.kind ?? 'post', title: p.title, postId: p.id, removed: Boolean(p.hiddenAt) } });
    }
    for (const c of p.comments) {
      if (c.authorId === memberId) {
        out.push({ id: `c-${c.id}`, at: c.createdAt, kind: 'comment', category: 'posts', staff: false, actor: { type: 'member' }, reason: null,
          details: { postId: p.id, removed: Boolean(c.hiddenAt) } });
      }
    }
  }
  out.push(...sample(memberId));
  return out.sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
}

const inFilter = (e: ActivityEntry, f: ActivityFilterOrAll) => f === 'all' || (f === 'staff' ? e.staff : e.category === f);

export function getMemberActivity(claimed: Viewer, memberId: string, filter: ActivityFilterOrAll, cursor: string | null): Promise<ActivityResult> {
  if (!adminStore.isModuleOn('member_activity_page')) return delay({ ok: false, error: 'off' });
  const v = buildViewer(claimed.member?.id ?? null);
  const superAdmin = isSuperAdmin(v);
  if (!superAdmin && !canModerate(v)) return delay({ ok: false, error: 'forbidden' });
  const m = getMemberById(memberId);
  if (!m || m.deletedAt) return delay({ ok: false, error: 'not_found' });
  if (m.id === v.member?.id) return delay({ ok: false, error: 'forbidden' });
  // Owner decision (PR #117): a moderator may not open a moderator's or the Super Admin's record.
  if (!superAdmin && (m.platformRole === 'moderator' || m.platformRole === 'super_admin')) return delay({ ok: false, error: 'forbidden' });
  if (!superAdmin && filter !== 'moderation') return delay({ ok: false, error: 'forbidden' });

  const all = entriesFor(m.id);
  const allowed: ActivityFilter[] = superAdmin ? [...ACTIVITY_FILTERS] : ['moderation'];
  const filters = allowed.map((id) => ({ id, count: all.filter((e) => inFilter(e, id)).length })).filter((f) => f.count > 0);
  const list = all.filter((e) => inFilter(e, filter));
  const start = cursor ? Math.max(0, Number(cursor)) : 0;
  const entries = list.slice(start, start + PAGE_SIZE);
  const next = start + PAGE_SIZE < list.length ? String(start + PAGE_SIZE) : null;
  // Every page request is a view (the data service de-duplicates its audit lines per viewer, member and filter).
  views.push({ actorId: v.member!.id, target: m.id, filter });
  return delay({ ok: true, value: { member: { id: m.id, name: m.displayName }, scope: superAdmin ? 'all' : 'moderation', filter, total: list.length, filters, entries, next } });
}
