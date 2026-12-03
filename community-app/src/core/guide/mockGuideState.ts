/**
 * DEMO state for the AI guides, for the claude.ai preview: the guides, the shared settings and the sample log. Kept apart
 * from ./mockGuide.ts so the demo Messages (../collab/mockCollab.ts) can show a guide in a conversation without a loop.
 * Guides aren't members: they're not in the member store, so they stay out of the directory and every count.
 * Saved to this browser only.
 */
import { LAB_SPACE_ID, LOUNGE_SPACE_ID } from '../api/seed';
import { spaceStore } from '../api/adminStore';
import { membershipStore } from '../api/membershipStore';
import type { MemberCard } from '../collab/types';
import { DEFAULT_GUIDE_SETTINGS, ENGAGEMENT_GUIDE_PROFILE_ID, GUIDE_PROFILE_ID, NEW_GUIDE, type Guide, type GuideLogEntry, type GuideSettings } from './types';

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

export type StoredGuide = Omit<Guide, 'live' | 'today'>;
export interface GuideState {
  settings: GuideSettings;
  guides: StoredGuide[];
  log: (Omit<GuideLogEntry, 'member' | 'guideName'> & { memberId: string | null; guideId: string | null })[];
}
const KEY = 'ifc-demo-guide-v2';

const still = (name: string, from: string) => ({ from, to: '#0b0b0d', alt: name });

function sample(): GuideState {
  return {
    settings: DEFAULT_GUIDE_SETTINGS,
    guides: [
      {
        ...(NEW_GUIDE as Required<typeof NEW_GUIDE>), id: 'guide-default', profileId: GUIDE_PROFILE_ID, isDefault: true, name: 'Community guide', handle: 'guide',
        avatar: still('Community guide', '#3a2f5c'),
        bio: 'The Collective’s AI community guide. It welcomes newcomers, introduces members and nudges unanswered questions. It is an AI and has no powers.',
        guideOn: true, scope: 'community', spaceIds: [LOUNGE_SPACE_ID], personality: 'Warm, encouraging and brief. Never pushy.',
        skills: ['Finding crew', 'Festival tips', 'Script feedback', 'Gear on a budget'],
        welcomeOn: true, introductionsOn: true, nudgesOn: true, milestonesOn: true, welcomeEmailOn: true, checkinEmailOn: true,
      },
      {
        ...(NEW_GUIDE as Required<typeof NEW_GUIDE>), id: 'guide-engagement', profileId: ENGAGEMENT_GUIDE_PROFILE_ID, isDefault: false, name: 'Engagement guide', handle: 'engagement-guide',
        avatar: still('Engagement guide', '#2f4a5c'),
        bio: 'An AI guide that keeps conversations going in the Rooms: open questions, a word on quiet posts and a welcome for new Room members. It is an AI and has no powers.',
        guideOn: false, scope: 'all_open', spaceIds: [],
        instructions: 'Keep conversations going in the Rooms. Ask open, easy questions about making films, give a friendly word on posts nobody has answered yet, and welcome people who just joined a Room.',
        quietRepliesOn: true, spaceWelcomeOn: true,
      },
    ],
    log: [
      { id: 'gl-1', at: ago(26 * HOUR), feature: 'support', action: 'support_reply', trigger: 'support_chat', memberId: 'm-theo', guideId: null, summary: 'Sample line: you can change your tier in Settings, Membership.' },
      { id: 'gl-2', at: ago(3 * HOUR), feature: 'guide', action: 'skipped', trigger: 'welcome', memberId: 'm-june', guideId: 'guide-default', summary: 'Sample line: member_switch (“Who can tag me” is set to nobody).' },
    ],
  };
}

function load(): GuideState {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) { const s = { ...sample(), ...(JSON.parse(raw) as Partial<GuideState>) }; return { ...s, settings: { ...DEFAULT_GUIDE_SETTINGS, ...s.settings } }; }
  } catch { /* fall through */ }
  return sample();
}
let state: GuideState = load();

export const guideState = {
  get: (): GuideState => state,
  set(next: Partial<GuideState>) {
    state = { ...state, ...next };
    try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
  },
  reset() { state = sample(); try { window.localStorage.removeItem(KEY); } catch { /* ignore */ } },
};

export const guideByProfile = (profileId: string) => state.guides.find((g) => g.profileId === profileId);
export const guideById = (id: string) => state.guides.find((g) => g.id === id);

/** The Spaces a guide acts in: never the Lab; given ones; for all_open, every public and members-only Space. */
export function guideSpaceIds(g: StoredGuide): string[] {
  if (g.scope === 'draft') return [];
  return spaceStore.all().filter((s) => s.id !== LAB_SPACE_ID && s.visibility !== 'application'
    && (g.spaceIds.includes(s.id) || (g.scope === 'all_open' && (s.visibility === 'public' || s.visibility === 'members')))).map((s) => s.id);
}

export const guideIsLive = (g: StoredGuide) => state.settings.guideOn && g.guideOn && g.scope !== 'draft';
export const guideChatOpen = (profileId: string) => { const g = guideByProfile(profileId); return Boolean(g && g.chatOn && guideIsLive(g)); };

/** A guide as it appears in a conversation: an AI account, with its tag unless switched off. */
export function guideCard(profileId: string): MemberCard | null {
  const g = guideByProfile(profileId);
  return g ? { id: g.profileId, handle: g.handle, displayName: g.name, avatar: g.avatar ?? still(g.name, '#3a2f5c'), isAi: true, ...(g.aiTagOn === false ? { aiTagOff: true } : {}) } : null;
}

/** Whether a member can see a Space (for a guide's page): open Spaces, or ones they belong to. */
export function memberSeesSpace(memberId: string, spaceId: string): boolean {
  const s = spaceStore.byId(spaceId);
  return Boolean(s && (s.visibility === 'public' || s.visibility === 'members' || membershipStore.has(memberId, spaceId)));
}
