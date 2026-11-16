/** The Events page's extras in the preview (Joey's mockup 09, 2026-11-16). The live twin is ./supabaseEventsDir.ts. */
import { adminStore } from '../api/adminStore';
import { eventStore } from '../api/eventStore';
import { buildViewer, eventHostMode } from '../api/mockApi';
import { LAB_SPACE_ID } from '../api/seed';
import { getAttendance } from '../community/mockCommunity';
import { DEMO_FEATURED_EVENTS } from '../demo/content';
import { canModerate } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { CommunityEvent, Viewer } from '../types';
import { eventsDirState, saveEventsDirState } from './mockStore';
import { FEATURED_EVENT_LIMIT, type EventDirEntry, type HostMode } from './types';

const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 60));
const fail = <T,>(msg: string): Promise<WriteResult<T>> => delay({ ok: false, errors: [msg] });
const trusted = (claimed: Viewer): Viewer => (claimed.member ? buildViewer(claimed.member.id) : claimed);

function featuredIds(): string[] {
  return eventsDirState().featured ?? DEMO_FEATURED_EVENTS.filter((id) => eventStore.byId(id));
}

/** Every event this viewer may see: published ones, plus their own submissions (and all of them for the team). */
export async function getEventDirectory(claimed: Viewer): Promise<EventDirEntry[]> {
  const v = trusted(claimed);
  if (!adminStore.isModuleOn('events')) return delay([]);
  const me = v.member?.id;
  const staff = canModerate(v);
  const picks = featuredIds();
  const events = eventStore.all()
    .filter((e) => (!e.spaceId || adminStore.isSpaceModuleOn(e.spaceId, 'events'))
      && ((e.approval ?? 'approved') === 'approved' || staff || (me && e.createdBy === me)))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  // Like the live site: events that ended more than 30 days ago stay out.
  const since = Date.now() - 30 * 864e5;
  return Promise.all(events.filter((e) => Date.parse(e.endsAt ?? e.startsAt) >= since).map(async (event) => {
    const a = await getAttendance(v, event.id);
    const lab = event.spaceId === LAB_SPACE_ID;
    const locked = lab && !(staff || v.spaceIds.includes(LAB_SPACE_ID));
    const rank = picks.indexOf(event.id);
    const { description: _d, ...rest } = event;
    return {
      // A locked Lab event keeps its description to the Lab.
      event: locked ? rest : event, featuredRank: rank >= 0 ? rank + 1 : null, going: a?.going ?? 0, interested: a?.interested ?? 0, myRsvp: a?.mine ?? null,
      lab, locked,
    };
  }));
}

export function myEventHostMode(claimed: Viewer): Promise<HostMode> {
  return delay(eventHostMode(trusted(claimed)));
}

/** The team approves or declines a member's submitted event, with a note for its host. */
export function reviewEvent(claimed: Viewer, eventId: string, approve: boolean, note = ''): Promise<WriteResult<CommunityEvent>> {
  const v = trusted(claimed);
  if (!canModerate(v)) return fail('Only the team can approve events.');
  const event = eventStore.byId(eventId);
  if (!event) return fail('That event isn’t here.');
  if (note.trim().length > 300) return fail('Keep the note to 300 characters.');
  const { approval: _a, approvalNote: _n, ...rest } = event;
  const next: CommunityEvent = { ...rest, ...(approve ? {} : { approval: 'declined' as const }), ...(note.trim() ? { approvalNote: note.trim() } : {}) };
  eventStore.upsert(next);
  adminStore.log({ actorId: v.member!.id, area: 'event', summary: `${approve ? 'Approved' : 'Declined'} the event ${event.title}`, ...(note.trim() ? { detail: note.trim() } : {}) });
  return delay({ ok: true, value: next });
}

export function saveFeaturedEvents(claimed: Viewer, ids: string[]): Promise<WriteResult<string[]>> {
  const v = trusted(claimed);
  if (!canModerate(v)) return fail('Only the team can pick featured events.');
  const picked = [...new Set(ids)];
  if (picked.length > FEATURED_EVENT_LIMIT) return fail(`Feature up to ${FEATURED_EVENT_LIMIT} events.`);
  if (picked.some((id) => { const e = eventStore.byId(id); return !e || (e.approval ?? 'approved') !== 'approved'; })) return fail('Only published events can be featured.');
  saveEventsDirState({ ...eventsDirState(), featured: picked });
  adminStore.log({ actorId: v.member!.id, area: 'event', summary: 'Changed featured events', detail: `${picked.length} featured` });
  return delay({ ok: true, value: picked });
}
