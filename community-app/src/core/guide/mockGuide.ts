/**
 * DEMO AI guides, for the claude.ai preview. Follows the database's rules (supabase/migrations/20261113140000_ai_guide_live.sql
 * and 20261113160000_custom_guides.sql): only the Super Admin sees and changes the guides and the shared settings and reads
 * the log; a guide never acts in the Lab; personalities and instructions can't say a guide is a person; a guide's page is
 * for members only; members chat with a guide within the daily limit and the monthly spend limit. Nothing is written by
 * an AI here: a chat gets a fixed preview answer, and the log holds a few sample lines. Saved to this browser only.
 */
import { store } from '../api/store';
import { buildViewer } from '../api/mockApi';
import { adminStore, spaceStore } from '../api/adminStore';
import { LAB_SPACE_ID } from '../api/seed';
import { isSuperAdmin } from '../permissions';
import { settingsFor, useSettingsStore } from '../settings/settingsStore';
import { appendGuideChat, guideChatsToday } from '../collab/mockCollab';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import type { MemberCard } from '../collab/types';
import { guideById, guideByProfile, guideChatOpen, guideIsLive, guideSpaceIds, guideState, memberSeesSpace, type StoredGuide } from './mockGuideState';
import {
  type Guide, type GuideChatResult, type GuideLogEntry, type GuideMemory, type GuideMemoryNote, type GuideOverview, type GuidePatch, type GuideProfile, type GuideSettingsPatch,
  guideProblems, guideSettingsProblems, NEW_GUIDE,
} from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 120;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const card = (id: string): MemberCard | null => { const m = store.byId(id); return m ? { id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar } : null; };
const isAdmin = (v: Viewer) => isSuperAdmin(v) && !v.member?.isAi;
const ADMIN_ONLY = 'Only the Super Admin sees the guide’s settings.';

export function resetDemoGuide() { guideState.reset(); demoNotes = []; }

const today = () => new Date(new Date().toDateString()).toISOString();
function asGuide(g: StoredGuide): Guide {
  const lines = guideState.get().log.filter((l) => l.guideId === g.id && l.at >= today());
  return {
    ...g, skills: g.skills ?? [], aiTagOn: g.aiTagOn !== false, live: guideIsLive(g),
    today: { posts: lines.filter((l) => l.action === 'post' || l.action === 'comment').length, messages: lines.filter((l) => l.action === 'message').length, chats: lines.filter((l) => l.action === 'chat').length },
  };
}

export function guideOverview(claimed: Viewer): Promise<GuideOverview | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  const s = guideState.get();
  const lines = s.log.filter((l) => l.feature === 'guide' && l.at >= today());
  return delay({
    settings: s.settings, queued: 0, spendThisMonth: 0,
    today: { posts: lines.filter((l) => l.action === 'post' || l.action === 'comment').length, messages: lines.filter((l) => l.action === 'message').length,
      emails: lines.filter((l) => l.action === 'email').length, chats: lines.filter((l) => l.action === 'chat').length },
  });
}

export function saveGuideSettings(claimed: Viewer, patch: GuideSettingsPatch): Promise<WriteResult<GuideOverview>> {
  const v = trusted(claimed);
  if (!isAdmin(v)) return delay({ ok: false, errors: ['Only the Super Admin changes the guide’s settings.'] });
  const problems = guideSettingsProblems(patch);
  if (problems.length) return delay({ ok: false, errors: problems });
  guideState.set({ settings: { ...guideState.get().settings, ...patch } });
  return guideOverview(v).then((o) => ({ ok: true as const, value: o! }));
}

export function listGuides(claimed: Viewer): Promise<Guide[] | null> {
  if (!isAdmin(trusted(claimed))) return delay(null);
  return delay(guideState.get().guides.map(asGuide));
}

export function saveGuide(claimed: Viewer, id: string | null, patch: GuidePatch): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  if (!isAdmin(v)) return delay({ ok: false, errors: ['Only the Super Admin makes and changes guides.'] });
  const problems = guideProblems(patch, id === null);
  if (problems.length) return delay({ ok: false, errors: problems });
  if (patch.spaceIds?.includes(LAB_SPACE_ID)) return delay({ ok: false, errors: ['The guide never acts in Indie Film Lab.'] });
  const spaceIds = patch.spaceIds?.filter((s) => spaceStore.byId(s));
  const fix = (g: StoredGuide): StoredGuide => ({ ...g, model: g.provider ? g.model : null, scope: g.scope === 'spaces' && !g.spaceIds.length ? 'draft' : g.scope });
  const { guides } = guideState.get();
  if (id === null) {
    const name = patch.name!.trim();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-+|-+$)/g, '').slice(0, 20) || 'ai';
    let handle = `guide-${slug}`;
    for (let n = 2; guides.some((g) => g.handle === handle) || store.byHandle(handle); n++) handle = `guide-${slug}${n}`;
    const newId = `guide-${Date.now().toString(36)}`;
    const g = fix({ ...(NEW_GUIDE as Required<GuidePatch>), ...patch, ...(spaceIds ? { spaceIds } : {}), name, id: newId, profileId: `ai-${newId}`, isDefault: false, handle,
      avatar: { from: '#3a4f2f', to: '#0b0b0d', alt: name } });
    guideState.set({ guides: [...guides, g] });
    return delay({ ok: true, value: newId });
  }
  const current = guideById(id);
  if (!current) return delay({ ok: false, errors: ['That guide isn’t here.'] });
  const next = fix({ ...current, ...patch, ...(spaceIds ? { spaceIds } : {}), name: patch.name?.trim() || current.name });
  guideState.set({ guides: guides.map((g) => (g.id === id ? next : g)) });
  return delay({ ok: true, value: id });
}

export function guideLog(claimed: Viewer, limit = 100): Promise<GuideLogEntry[] | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  return delay([...guideState.get().log].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit)
    .map(({ memberId, guideId, ...e }) => ({ ...e, member: memberId ? card(memberId) : null, guideName: guideId ? guideById(guideId)?.name ?? null : null })));
}

export function requestGuideNote(claimed: Viewer, memberId: string, note: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (!isSuperAdmin(v)) return delay({ ok: false, errors: ['Only the Super Admin can ask the guide to write to a member.'] });
  const words = note.trim();
  if (words.length < 5 || words.length > 1000) return delay({ ok: false, errors: ['Say what the note is about in 5 to 1,000 characters.'] });
  const m = store.byId(memberId);
  if (!m || m.deletedAt || m.isAi) return delay({ ok: false, errors: ['That member isn’t here.'] });
  if (!settingsFor(useSettingsStore.getState().byMember, memberId).guide.email) return delay({ ok: false, errors: ['This member has turned off emails from the guide.'] });
  const s = guideState.get();
  guideState.set({ log: [...s.log, { id: `gl-${Date.now().toString(36)}`, at: new Date().toISOString(), feature: 'guide', action: 'note_requested', trigger: 'note_email', memberId, guideId: 'guide-default', summary: words.slice(0, 300) }] });
  return delay({ ok: true, value: true });
}

/** The one-click unsubscribe link from a guide email. In the preview no emails go out, so any link “works”. */
export function unsubscribeGuideEmails(token: string): Promise<boolean> {
  return delay(token.trim().length >= 8);
}

/** A guide's page: members only. */
export function guideProfile(claimed: Viewer, handle: string): Promise<GuideProfile | null> {
  const v = trusted(claimed);
  const me = v.member;
  const g = guideState.get().guides.find((x) => x.handle === handle.replace(/^@/, ''));
  if (!me || me.deletedAt || !g) return delay(null);
  return delay({
    profileId: g.profileId, guideId: g.id, handle: g.handle, displayName: g.name, avatar: g.avatar, bio: g.bio, aiTagOn: g.aiTagOn !== false, live: guideIsLive(g), chatOpen: guideChatOpen(g.profileId),
    spaces: guideSpaceIds(g).filter((id) => memberSeesSpace(me.id, id)).map((id) => { const s = spaceStore.byId(id)!; return { id: s.id, name: s.name, slug: s.slug }; }),
    recentPosts: [],
  });
}

const PREVIEW_REPLY = (name: string) => `Hi! I’m ${name}, an AI guide. In the preview no AI writes back, so this is a fixed answer. On the live site the AI provider picked in Admin writes my replies.`;

const DEMO_PREVIEW_REPLY = (name: string) => `Thanks for the message! I’m ${name}.`;

/** A member writes to a guide (member-initiated only), or to a Demo Content person. */
export function chatWithGuide(claimed: Viewer, guideProfileId: string, body: string): Promise<WriteResult<GuideChatResult>> {
  const v = trusted(claimed);
  const me = v.member;
  if (!me) return delay({ ok: false, errors: ['Sign in to chat with a guide.'] });
  if (me.isAi || me.deletedAt) return delay({ ok: false, errors: ['Your account can’t chat right now.'] });
  const words = body.trim();
  const person = store.byId(guideProfileId);
  if (person?.isDemo) {
    if (!words) return delay({ ok: false, errors: ['Write a message first.'] });
    if (words.length > 2000) return delay({ ok: false, errors: ['Keep a message to 2,000 characters.'] });
    const conversationId = appendGuideChat(me.id, guideProfileId, words, DEMO_PREVIEW_REPLY(person.displayName));
    return delay({ ok: true, value: { status: 'sent', conversationId } });
  }
  const g = guideByProfile(guideProfileId);
  if (!g) return delay({ ok: false, errors: ['That guide isn’t here.'] });
  if (!words) return delay({ ok: false, errors: ['Write a message first.'] });
  if (words.length > 2000) return delay({ ok: false, errors: ['Keep a message to 2,000 characters.'] });
  const s = guideState.get().settings;
  if (!guideChatOpen(guideProfileId)) return delay({ ok: true, value: { status: 'off' } });
  if (guideChatsToday(me.id) >= s.chatDailyLimit) return delay({ ok: true, value: { status: 'limit' } });
  if (s.monthlySpendLimitUsd <= 0) return delay({ ok: true, value: { status: 'spend_limit' } });
  const reply = PREVIEW_REPLY(g.name);
  const conversationId = appendGuideChat(me.id, guideProfileId, words, reply);
  const st = guideState.get();
  guideState.set({ log: [...st.log, { id: `gl-${Date.now().toString(36)}`, at: new Date().toISOString(), feature: 'guide', action: 'chat', trigger: 'chat', memberId: me.id, guideId: g.id, summary: reply.slice(0, 300) }] });
  return delay({ ok: true, value: { status: 'sent', conversationId } });
}

export const GUIDE_ADMIN_ONLY = ADMIN_ONLY;

// Guide memory (Joey, Dec 3, 2026). In the preview no AI writes back, so no notes are ever made; the list below is only
// filled by rememberDemoGuideNote (tests). Kept for this page load only.
let demoNotes: (GuideMemoryNote & { memberId: string; guideProfileId: string })[] = [];
let demoNoteId = 0;
/** Tests only: a note a guide keeps about a member. */
export function rememberDemoGuideNote(memberId: string, guideProfileId: string, note: string) {
  demoNotes = [{ id: ++demoNoteId, note, createdAt: new Date(Date.now() + demoNoteId).toISOString(), memberId, guideProfileId }, ...demoNotes];
}
/** The notes a guide keeps about you, newest first, and whether the switch is on (shown while it's off too). */
export function guideMemory(claimed: Viewer, guideProfileId: string): Promise<GuideMemory> {
  const me = trusted(claimed).member;
  const notes = me ? demoNotes.filter((n) => n.memberId === me.id && n.guideProfileId === guideProfileId).slice(0, 8) : [];
  return delay({ on: adminStore.isModuleOn('guide_memory'), notes: notes.map(({ id, note, createdAt }) => ({ id, note, createdAt })) });
}
/** Clears one of your notes ({ id }), or all of one guide's notes about you ({ guideProfileId }). */
export function forgetGuideMemory(claimed: Viewer, target: { id: number } | { guideProfileId: string }): Promise<WriteResult<number>> {
  const me = trusted(claimed).member;
  if (!me) return delay({ ok: false, errors: ['Sign in to chat with a guide.'] });
  const before = demoNotes.length;
  demoNotes = demoNotes.filter((n) => n.memberId !== me.id || ('id' in target ? n.id !== target.id : n.guideProfileId !== target.guideProfileId));
  return delay({ ok: true, value: before - demoNotes.length });
}
