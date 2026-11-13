/**
 * DEMO AI Community Guide (milestone 9b), for the claude.ai preview. Follows the database's rules
 * (supabase/migrations/20261113140000_ai_guide_live.sql): only the Super Admin sees and changes the settings and reads
 * the log; the guide never acts in the Lab; a note respects the member's "Let the guide email me" switch. The guide
 * writes nothing here: Claude isn't connected, and the log holds a few sample lines. Saved to this browser only.
 */
import { store } from '../api/store';
import { buildViewer } from '../api/mockApi';
import { spaceStore } from '../api/adminStore';
import { LOUNGE_SPACE_ID, LAB_SPACE_ID } from '../api/seed';
import { isSuperAdmin } from '../permissions';
import { settingsFor, useSettingsStore } from '../settings/settingsStore';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import type { MemberCard } from '../collab/types';
import { DEFAULT_GUIDE_SETTINGS, type GuideLogEntry, type GuideOverview, type GuideSettings, type GuideSettingsPatch, guideSettingsProblems } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 120;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const card = (id: string): MemberCard | null => { const m = store.byId(id); return m ? { id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar } : null; };

interface State { settings: GuideSettings; name: string; spaceIds: string[]; log: (Omit<GuideLogEntry, 'member'> & { memberId: string | null })[] }
const KEY = 'ifc-demo-guide-v1';

function sample(): State {
  return {
    settings: DEFAULT_GUIDE_SETTINGS,
    name: 'Community guide',
    spaceIds: [LOUNGE_SPACE_ID],
    log: [
      { id: 'gl-1', at: ago(26 * HOUR), feature: 'support', action: 'support_reply', trigger: 'support_chat', memberId: 'm-theo', summary: 'Sample line: you can change your tier in Settings, Membership.' },
      { id: 'gl-2', at: ago(3 * HOUR), feature: 'guide', action: 'skipped', trigger: 'welcome', memberId: 'm-june', summary: 'Sample line: member_switch (they turned off “Let the guide mention me”).' },
    ],
  };
}
function load(): State {
  try { const raw = window.localStorage.getItem(KEY); if (raw) return { ...sample(), ...(JSON.parse(raw) as Partial<State>) }; } catch { /* fall through */ }
  return sample();
}
let state: State = load();
function save() { try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }

export function resetDemoGuide() { state = sample(); try { window.localStorage.removeItem(KEY); } catch { /* ignore */ } }

const ADMIN_ONLY = 'Only the Super Admin sees the guide’s settings.';

export function guideOverview(claimed: Viewer): Promise<GuideOverview | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  return delay({ settings: state.settings, name: state.name, handle: 'guide', spaceIds: state.spaceIds, today: { posts: 0, messages: 0, emails: 0 }, queued: 0, spendThisMonth: 0 });
}

export function saveGuideSettings(claimed: Viewer, patch: GuideSettingsPatch): Promise<WriteResult<GuideOverview>> {
  const v = trusted(claimed);
  if (!isSuperAdmin(v) || v.member?.isAi) return delay({ ok: false, errors: ['Only the Super Admin changes the guide’s settings.'] });
  const problems = guideSettingsProblems(patch);
  if (problems.length) return delay({ ok: false, errors: problems });
  if (patch.spaceIds?.includes(LAB_SPACE_ID)) return delay({ ok: false, errors: ['The guide never acts in Indie Film Lab.'] });
  const { name, spaceIds, ...settings } = patch;
  state = {
    ...state,
    settings: { ...state.settings, ...settings },
    name: name?.trim() || state.name,
    spaceIds: spaceIds ? spaceIds.filter((id) => spaceStore.byId(id)) : state.spaceIds,
  };
  save();
  return guideOverview(v).then((o) => ({ ok: true as const, value: o! }));
}

export function guideLog(claimed: Viewer, limit = 100): Promise<GuideLogEntry[] | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  return delay([...state.log].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit).map(({ memberId, ...e }) => ({ ...e, member: memberId ? card(memberId) : null })));
}

export function requestGuideNote(claimed: Viewer, memberId: string, note: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (!isSuperAdmin(v)) return delay({ ok: false, errors: ['Only the Super Admin can ask the guide to write to a member.'] });
  const words = note.trim();
  if (words.length < 5 || words.length > 1000) return delay({ ok: false, errors: ['Say what the note is about in 5 to 1,000 characters.'] });
  const m = store.byId(memberId);
  if (!m || m.deletedAt || m.isAi) return delay({ ok: false, errors: ['That member isn’t here.'] });
  if (!settingsFor(useSettingsStore.getState().byMember, memberId).guide.email) return delay({ ok: false, errors: ['This member has turned off emails from the guide.'] });
  state = { ...state, log: [...state.log, { id: `gl-${Date.now().toString(36)}`, at: new Date().toISOString(), feature: 'guide', action: 'note_requested', trigger: 'note_email', memberId, summary: words.slice(0, 300) }] };
  save();
  return delay({ ok: true, value: true });
}

/** The one-click unsubscribe link from a guide email. In the preview no emails go out, so any link “works”. */
export function unsubscribeGuideEmails(token: string): Promise<boolean> {
  return delay(token.trim().length >= 8);
}

export const GUIDE_ADMIN_ONLY = ADMIN_ONLY;
