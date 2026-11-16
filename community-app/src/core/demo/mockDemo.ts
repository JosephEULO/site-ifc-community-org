/** The preview's Demo Content clean-up: the demo lives in the app, so removing it switches it off and clears its chats. */
import { adminStore } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import { forgetConversationsWith } from '../collab/mockCollab';
import { forgetConnectionsWith } from '../connections/mockConnections';
import { isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { DEMO_CASTING_CALLS, DEMO_EVENTS, DEMO_MEMBERS, DEMO_PROJECTS, DEMO_SPACES } from './content';

export interface DemoRemoved {
  people: number; projects: number; spaces: number; events: number; castingCalls: number;
  /** Real members' work that sat inside demo items and was kept (the site's database only). */
  keptPosts?: number; keptResources?: number; keptCastingCalls?: number;
  /** Real members' activity that only made sense with the demo items, removed with them. */
  removedChats?: number; removedRsvps?: number; removedApplications?: number;
}

export function removeDemoContent(claimed: Viewer): Promise<WriteResult<DemoRemoved>> {
  const v = buildViewer(claimed.member?.id ?? null);
  if (!isSuperAdmin(v)) return Promise.resolve({ ok: false, errors: ['Only the Super Admin can remove demo content.'] });
  forgetConversationsWith(DEMO_MEMBERS.map((m) => m.id));
  forgetConnectionsWith(DEMO_MEMBERS.map((m) => m.id));
  adminStore.setModule('demo_content', false);
  adminStore.log({ actorId: v.member!.id, area: 'module', summary: 'Removed demo content' });
  return Promise.resolve({ ok: true, value: {
    people: DEMO_MEMBERS.length, projects: DEMO_PROJECTS.length, spaces: DEMO_SPACES.length, events: DEMO_EVENTS.length, castingCalls: DEMO_CASTING_CALLS.length,
  } });
}
