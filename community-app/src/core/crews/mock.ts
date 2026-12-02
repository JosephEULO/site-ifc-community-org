/**
 * Independent Crews in the preview: three sample crews and one waiting for approval, kept in this tab, following the
 * data service's rules (cloudflare/data/src/modules/crews.js) so the screens behave the same. Sample crews: one based in
 * Elizabeth, New Jersey, one in Brooklyn, NY, and a Remote post house.
 */
import type { Viewer, Member } from '../types';
import type { WriteResult } from '../profile/schema';
import type { MemberCard } from '../collab/types';
import { adminStore } from '../api/adminStore';
import { store } from '../api/store';
import { projectStore } from '../api/projectStore';
import { communityStore } from '../api/communityStore';
import { isSuperAdmin } from '../permissions';
import { crewChallengeEntries } from '../challenges/mockChallenges';
import {
  CREW_LIMITS, CREW_ROLES, byRoleOrder, isCrewRole,
  type AreaKind, type CrewAreaItem, type CrewCard, type CrewDecision, type CrewDetail, type CrewDraft, type CrewEdit, type CrewInvite, type CrewList, type CrewMatch,
  type CrewRole, type CrewStanding, type CrewStatus, type GearAction, type InviteAsk, type JoinAsk, type OpenRole, type WorkMode,
} from './types';

interface Row {
  id: string; slug: string; name: string; tagline: string; about: string; homeBase: string; workMode: WorkMode; status: CrewStatus; nowWorkingOn: string;
  createdBy: string; createdAt: string; decisionNote: string; spaceSlug: string | null;
}
interface MemberRow { crewId: string; profileId: string; crewRole: CrewRole; standing: CrewStanding; guestFor: string; joinedAt: string }
interface OpenRow { crewId: string; crewRole: CrewRole; remoteOk: boolean }
interface RequestRow {
  id: string; crewId: string; profileId: string; kind: 'join' | 'invite'; crewRole: CrewRole; standing: CrewStanding; guestFor: string; message: string;
  status: 'waiting' | 'accepted' | 'declined' | 'withdrawn'; createdBy: string; createdAt: string;
}
interface GearRow { id: string; crewId: string; ownerId: string; item: string; notes: string; outTo: string | null; outFor: string; outAt: string | null; createdAt: string }
interface AreaRow { id: string; crewId: string; kind: AreaKind; name: string; notes: string; addedBy: string; createdAt: string }
interface State {
  crews: Row[]; members: MemberRow[]; open: OpenRow[]; requests: RequestRow[]; gear: GearRow[]; area: AreaRow[];
  availability: { crewId: string; profileId: string; day: string; status: 'free' | 'busy' }[];
  shootDays: { crewId: string; day: string; note: string }[];
  projects: { crewId: string; projectId: string; addedAt: string }[];
  saves: { profileId: string; crewId: string; at: string }[];
}

const DAY = 86_400_000;
const isoDay = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);
const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString();
const now = () => new Date().toISOString();
let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;
const ok = <T,>(value: T): WriteResult<T> => ({ ok: true, value });
const fail = <T,>(...errors: string[]): WriteResult<T> => ({ ok: false, errors });

function sample(): State {
  const crew = (id: string, slug: string, name: string, tagline: string, about: string, homeBase: string, workMode: WorkMode, createdBy: string, nowWorkingOn: string, status: CrewStatus = 'approved'): Row =>
    ({ id, slug, name, tagline, about, homeBase, workMode, status, nowWorkingOn, createdBy, createdAt: ago(40), decisionNote: '', spaceSlug: status === 'approved' ? `crew-${slug}` : null });
  const m = (crewId: string, profileId: string, crewRole: CrewRole, standing: CrewStanding = 'member', guestFor = ''): MemberRow => ({ crewId, profileId, crewRole, standing, guestFor, joinedAt: ago(30) });
  return {
    crews: [
      crew('crew-union-ave', 'union-avenue-crew', 'Union Avenue Crew', 'Night exteriors and street-level shorts, shot in our own backyard.',
        'We came together on a 48-hour challenge and kept going. Mostly weekend shoots around Elizabeth and the Port, with a lighting kit we pool between us.',
        'Elizabeth, New Jersey', 'in_person', 'm-luis', 'A short for the One Location, One Light challenge'),
      crew('crew-kings-county', 'kings-county-shorts', 'Kings County Shorts', 'Character-driven shorts, written and shot in Brooklyn.',
        'Writers and directors who trade roles from film to film. We shoot one short every season and screen it at the Collective.',
        'Brooklyn, NY', 'both', 'm-joseph', 'Rehearsals for a winter short'),
      crew('crew-anywhere-post', 'anywhere-post', 'Anywhere Post', 'A remote post house: edit, color, sound and music from wherever we are.',
        'We finish other members’ films. Editors, a colorist and a composer in different cities, working in shared projects.',
        '', 'remote', 'm-dev', 'Finishing two challenge entries'),
      crew('crew-hudson-line', 'hudson-line-films', 'Hudson Line Films', 'Documentary shorts along the river.', 'A small documentary crew asking to join.',
        'Philadelphia, PA', 'in_person', 'm-theo', '', 'pending'),
    ],
    members: [
      m('crew-union-ave', 'm-luis', 'producer'), m('crew-union-ave', 'm-sam', 'assistant_director', 'co_lead'), m('crew-union-ave', 'm-nia', 'hair_makeup'),
      m('crew-kings-county', 'm-joseph', 'producer'), m('crew-kings-county', 'm-amara', 'writer'), m('crew-kings-county', 'm-rosa', 'editor'),
      m('crew-kings-county', 'm-june', 'actor', 'guest', 'Winter short'),
      m('crew-anywhere-post', 'm-dev', 'producer'), m('crew-anywhere-post', 'm-rosa', 'colorist', 'co_lead'),
      m('crew-hudson-line', 'm-theo', 'producer'),
    ],
    open: [
      { crewId: 'crew-union-ave', crewRole: 'cinematographer', remoteOk: false }, { crewId: 'crew-union-ave', crewRole: 'editor', remoteOk: true },
      { crewId: 'crew-kings-county', crewRole: 'production_sound_mixer', remoteOk: false }, { crewId: 'crew-kings-county', crewRole: 'boom_operator', remoteOk: false },
      { crewId: 'crew-anywhere-post', crewRole: 'editor', remoteOk: true }, { crewId: 'crew-anywhere-post', crewRole: 'vfx_designer', remoteOk: true },
    ],
    requests: [],
    gear: [
      { id: 'gear-1', crewId: 'crew-union-ave', ownerId: 'm-luis', item: 'Aputure 300d with light dome', notes: 'Bring your own sandbags.', outTo: null, outFor: '', outAt: null, createdAt: ago(20) },
      { id: 'gear-2', crewId: 'crew-union-ave', ownerId: 'm-sam', item: 'Zoom F6 recorder', notes: '', outTo: 'm-luis', outFor: 'One Location, One Light', outAt: ago(2), createdAt: ago(18) },
      { id: 'gear-3', crewId: 'crew-kings-county', ownerId: 'm-joseph', item: 'Blackmagic Pocket 6K', notes: 'Two batteries, one 256 GB card.', outTo: null, outFor: '', outAt: null, createdAt: ago(25) },
    ],
    area: [
      { id: 'area-1', crewId: 'crew-union-ave', kind: 'location', name: 'Luis’s garage on Union Ave', notes: 'Weekends after noon.', addedBy: 'm-luis', createdAt: ago(20) },
      { id: 'area-2', crewId: 'crew-union-ave', kind: 'prop', name: '1970s rotary phone', notes: '', addedBy: 'm-nia', createdAt: ago(10) },
      { id: 'area-3', crewId: 'crew-kings-county', kind: 'resource', name: 'Shared script folder', notes: 'Ask Amara for access.', addedBy: 'm-amara', createdAt: ago(15) },
    ],
    availability: [
      { crewId: 'crew-union-ave', profileId: 'm-luis', day: isoDay(3), status: 'free' },
      { crewId: 'crew-union-ave', profileId: 'm-sam', day: isoDay(3), status: 'busy' },
    ],
    shootDays: [{ crewId: 'crew-union-ave', day: isoDay(5), note: 'Garage night shoot' }],
    projects: [],
    saves: [],
  };
}

let state: State = sample();
/** Tests and the preview start from the samples again. */
export function resetDemoCrews() { state = sample(); seq = 0; }

const on = () => adminStore.isModuleOn('independent_crews');
const me = (v: Viewer) => v.member?.id ?? null;
const admin = (v: Viewer) => isSuperAdmin(v);
const OFF = 'Independent Crews are switched off right now.';
const NOT_HERE = "That crew isn't here.";
const LINK = (slug: string) => `/crews/${slug}`;

const person = (id: string | null): Member | undefined => (id ? store.byId(id) : undefined);
const cardOf = (id: string | null): MemberCard | null => {
  const p = person(id);
  return p && !p.deletedAt ? { id: p.id, handle: p.handle, displayName: p.displayName, avatar: p.avatar, ...(p.isAi ? { isAi: true } : {}), ...(p.isDemo ? { isDemo: true } : {}) } : null;
};
const membership = (crewId: string, pid: string | null) => (pid ? state.members.find((m) => m.crewId === crewId && m.profileId === pid) : undefined);
const isProducer = (m?: MemberRow) => m?.crewRole === 'producer';
const leads = (v: Viewer, m?: MemberRow) => Boolean(v.member && (admin(v) || isProducer(m) || m?.standing === 'co_lead'));
const leadIds = (crewId: string) => state.members.filter((m) => m.crewId === crewId && (m.crewRole === 'producer' || m.standing === 'co_lead')).map((m) => m.profileId);
function notify(to: string, actorId: string | null, c: Row, detail: string) {
  if (to === actorId || !person(to)) return;
  communityStore.addNotification({ memberId: to, kind: 'crew', ...(actorId ? { actorId } : {}), link: LINK(c.slug), detail });
}
const log = (v: Viewer, summary: string) => adminStore.log({ actorId: v.member!.id, area: 'content', summary });

function maySee(v: Viewer, c: Row | undefined): c is Row {
  if (!c) return false;
  if (v.member && admin(v)) return true;
  if (!v.member || !on()) return false;
  if (c.status === 'approved') return true;
  return Boolean(membership(c.id, me(v))) || c.createdBy === me(v);
}
const find = (key: string) => state.crews.find((c) => c.id === key || c.slug.toLowerCase() === key.toLowerCase());
/** A crew a member can act in: it exists, they may see it, it's approved and the switch is on. */
function open(v: Viewer, key: string): { c: Row; m?: MemberRow } | string {
  if (!on() && !admin(v)) return OFF;
  const c = find(key);
  if (!maySee(v, c)) return NOT_HERE;
  if (c.status !== 'approved') return 'This crew is waiting for approval.';
  return { c, m: membership(c.id, me(v)) };
}
const needActive = (v: Viewer) => (!v.member || v.member.isAi ? 'Join the Collective to take part in crews.' : null);
const len = (s: string) => [...s.trim()].length;

/** "Elizabeth, New Jersey" and "elizabeth, nj" are the same city and state (as the data service compares them). */
const STATES: Record<string, string> = { nj: 'new jersey', ny: 'new york', pa: 'pennsylvania', ca: 'california', ct: 'connecticut', fl: 'florida', il: 'illinois', ma: 'massachusetts', nv: 'nevada', tx: 'texas', ga: 'georgia', md: 'maryland', de: 'delaware', dc: 'district of columbia' };
export function placeParts(s: string | null | undefined): { city: string; state: string } {
  const bits = String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().split(',').map((x) => x.replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!bits.length) return { city: '', state: '' };
  const st = bits[1] ?? '';
  return { city: bits[0]!, state: STATES[st] ?? st };
}
/** The community's member roles that fit each crew role, for "Crews looking for you" (the data service's PROFILE_ROLES_FOR). */
const PROFILE_ROLES_FOR: Record<CrewRole, string[]> = {
  producer: ['producer', 'executive-producer', 'line-producer'], writer: ['screenwriter', 'writer', 'story-editor', 'showrunner'], director: ['director'],
  assistant_director: ['assistant-director'], production_assistant: ['production-assistant', 'production-coordinator'],
  cinematographer: ['cinematographer', 'dop', 'camera-operator'], assistant_camera: ['first-ac', 'second-ac', 'camera-operator'],
  gaffer_grip: ['gaffer', 'best-boy', 'key-grip', 'grip'], production_sound_mixer: ['production-sound-mixer'], boom_operator: ['boom-operator'],
  production_designer: ['production-designer', 'art-director', 'set-decorator', 'props'], hair_makeup: ['makeup-artist', 'sfx-makeup'],
  wardrobe: ['wardrobe', 'costume-designer'], editor: ['editor', 'assistant-editor'], colorist: ['colorist'], sound_designer: ['sound', 're-recording-mixer'],
  vfx_designer: ['vfx-artist', 'motion-graphics'], music_composer: ['composer', 'musician'],
  actor: ['actor', 'voice-actor', 'stunt-performer', 'dancer', 'movement-artist', 'background'],
};

/** English names of the crew roles, to match the skills a member typed (the data service's ROLE_WORDS). */
const ROLE_WORDS: Record<CrewRole, string> = {
  producer: 'producer', writer: 'writer', director: 'director', assistant_director: 'assistant director', production_assistant: 'production assistant',
  cinematographer: 'cinematographer', assistant_camera: 'assistant camera', gaffer_grip: 'gaffer', production_sound_mixer: 'sound mixer', boom_operator: 'boom operator',
  production_designer: 'production designer', hair_makeup: 'makeup', wardrobe: 'wardrobe', editor: 'editor', colorist: 'colorist', sound_designer: 'sound designer',
  vfx_designer: 'vfx', music_composer: 'composer', actor: 'actor',
};

function toCard(v: Viewer, c: Row): CrewCard {
  const ms = state.members.filter((m) => m.crewId === c.id && person(m.profileId)).sort((a, b) => Number(isProducer(b)) - Number(isProducer(a)) || a.joinedAt.localeCompare(b.joinedAt));
  const roles = state.open.filter((o) => o.crewId === c.id);
  const my = membership(c.id, me(v));
  return {
    id: c.id, slug: c.slug, name: c.name, tagline: c.tagline, status: c.status, nowWorkingOn: c.nowWorkingOn, createdAt: c.createdAt,
    homeBase: c.homeBase, workMode: c.workMode, memberCount: ms.length,
    faces: ms.slice(0, 6).flatMap((m) => { const p = cardOf(m.profileId); return p ? [{ ...p, crewRole: m.crewRole }] : []; }),
    openRoles: byRoleOrder(roles.map((o) => o.crewRole)), remoteRoles: byRoleOrder(roles.filter((o) => o.remoteOk).map((o) => o.crewRole)),
    workCount: state.projects.filter((p) => p.crewId === c.id).length + crewChallengeEntries(c.id).length,
    saved: state.saves.some((s) => s.crewId === c.id && s.profileId === me(v)),
    myRole: my ? { crewRole: my.crewRole, standing: my.standing } : null,
    ...(admin(v) ? { createdBy: c.createdBy, decisionNote: c.decisionNote } : c.createdBy === me(v) ? { decisionNote: c.decisionNote } : {}),
  };
}
const byName = (a: Row, b: Row) => a.name.localeCompare(b.name);

export async function listCrews(claimed: Viewer, list: CrewList = 'all'): Promise<CrewCard[]> {
  const v = claimed;
  const pid = me(v);
  if (!pid || (!on() && !admin(v))) return [];
  let rows: Row[];
  if (list === 'pending' || list === 'declined' || list === 'archived') {
    rows = admin(v) ? state.crews.filter((c) => c.status === list).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : [];
  } else if (list === 'saved') {
    rows = state.saves.filter((s) => s.profileId === pid).sort((a, b) => b.at.localeCompare(a.at)).flatMap((s) => state.crews.filter((c) => c.id === s.crewId && c.status === 'approved'));
  } else if (list === 'mine') {
    rows = state.crews.filter((c) => ['approved', 'pending', 'declined'].includes(c.status) && (membership(c.id, pid) || c.createdBy === pid)).sort(byName);
  } else if (list === 'remote') {
    rows = state.crews.filter((c) => c.status === 'approved' && (c.workMode !== 'in_person' || state.open.some((o) => o.crewId === c.id && o.remoteOk))).sort(byName);
  } else if (list === 'near') {
    rows = near(pid);
  } else {
    rows = state.crews.filter((c) => c.status === 'approved' || ((c.status === 'pending' || c.status === 'declined') && c.createdBy === pid)).sort(byName);
  }
  return rows.map((c) => toCard(v, c));
}

/** Approved crews based in the reader's city first, then their state, from the city on their profile (never device location). */
function near(pid: string): Row[] {
  const mine = placeParts(person(pid)?.location);
  if (!mine.city) return [];
  return state.crews.filter((c) => c.status === 'approved' && c.homeBase && c.workMode !== 'remote').sort(byName)
    .map((c) => { const p = placeParts(c.homeBase); return { c, s: p.city === mine.city && (!p.state || !mine.state || p.state === mine.state) ? 2 : mine.state && p.state === mine.state ? 1 : 0 }; })
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 12).map((x) => x.c);
}

export async function crewsLookingFor(claimed: Viewer): Promise<CrewMatch[]> {
  const pid = me(claimed);
  if (!pid || (!on() && !admin(claimed))) return [];
  const p = person(pid);
  const mine = new Set((p?.roles ?? []).map((r) => r.roleId));
  const skills = (p?.skills ?? []).map((s) => s.toLowerCase());
  const fits = new Set(CREW_ROLES.filter((k) => PROFILE_ROLES_FOR[k].some((r) => mine.has(r)) || skills.some((x) => x.includes(ROLE_WORDS[k]))));
  if (!fits.size) return [];
  const matched = new Map<string, CrewRole[]>();
  const remoteRole = new Set<string>();
  for (const o of state.open) {
    const c = state.crews.find((x) => x.id === o.crewId);
    if (!c || c.status !== 'approved' || membership(c.id, pid) || state.requests.some((r) => r.crewId === c.id && r.profileId === pid && r.status === 'waiting')) continue;
    if (!fits.has(o.crewRole)) continue;
    matched.set(c.id, [...(matched.get(c.id) ?? []), o.crewRole]);
    if (o.remoteOk) remoteRole.add(c.id);
  }
  const here = placeParts(p?.location);
  const closeness = (c: Row) => { if (c.workMode === 'remote') return 0; const x = placeParts(c.homeBase); return !here.city ? 0 : x.city === here.city ? 2 : here.state && x.state === here.state ? 1 : 0; };
  return state.crews.filter((c) => matched.has(c.id)).sort((a, b) => closeness(b) - closeness(a) || byName(a, b)).slice(0, 12)
    .map((c) => ({ ...toCard(claimed, c), matchedRoles: byRoleOrder(matched.get(c.id)!), remote: c.workMode !== 'in_person' || remoteRole.has(c.id) }));
}

export async function getCrew(claimed: Viewer, key: string, from?: string): Promise<CrewDetail | null> {
  const v = claimed;
  const c = find(key);
  const m = c ? membership(c.id, me(v)) : undefined;
  if (!maySee(v, c)) return null;
  const isLead = leads(v, m);
  const inside = Boolean(m) || admin(v);
  const out: CrewDetail = {
    ...toCard(v, c), about: c.about, spaceSlug: null,
    members: state.members.filter((x) => x.crewId === c.id).sort((a, b) => a.joinedAt.localeCompare(b.joinedAt))
      .flatMap((x) => { const p = person(x.profileId); return p && !p.deletedAt ? [{ member: p, crewRole: x.crewRole, standing: x.standing, guestFor: x.guestFor, joinedAt: x.joinedAt }] : []; }),
    projects: state.projects.filter((p) => p.crewId === c.id).sort((a, b) => b.addedAt.localeCompare(a.addedAt))
      .flatMap((p) => { const pr = projectStore.byId(p.projectId); return pr ? [{ id: pr.id, title: pr.title, kind: pr.kind, stage: pr.stage, createdAt: p.addedAt }] : []; }),
    entries: crewChallengeEntries(c.id),
    viewer: { member: Boolean(m), lead: isLead, producer: isProducer(m), crewRole: m?.crewRole ?? null, standing: m?.standing ?? null, request: null },
  };
  if (v.member && !m) {
    const r = state.requests.find((x) => x.crewId === c.id && x.profileId === me(v) && x.status === 'waiting');
    out.viewer.request = r ? { id: r.id, kind: r.kind, crewRole: r.crewRole, standing: r.standing, guestFor: r.guestFor, status: r.status } : null;
  }
  if (inside) {
    const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : isoDay(0);
    const end = new Date(Date.parse(`${start}T00:00:00Z`) + 13 * DAY).toISOString().slice(0, 10);
    const within = (d: string) => d >= start && d <= end;
    out.spaceSlug = c.spaceSlug;
    out.gear = state.gear.filter((g) => g.crewId === c.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((g) => ({
      id: g.id, item: g.item, notes: g.notes, owner: cardOf(g.ownerId), outTo: g.outTo ? cardOf(g.outTo) : null, outFor: g.outFor, outAt: g.outAt,
      canEdit: isLead || g.ownerId === me(v), canSignIn: Boolean(g.outTo) && (isLead || g.ownerId === me(v) || g.outTo === me(v)),
    }));
    out.area = state.area.filter((a) => a.crewId === c.id).sort((a, b) => a.kind.localeCompare(b.kind) || a.createdAt.localeCompare(b.createdAt))
      .map((a): CrewAreaItem => ({ id: a.id, kind: a.kind, name: a.name, notes: a.notes, addedBy: cardOf(a.addedBy), canRemove: isLead || a.addedBy === me(v) }));
    out.calendar = {
      from: start, to: end,
      days: state.availability.filter((a) => a.crewId === c.id && within(a.day)).map((a) => ({ profileId: a.profileId, day: a.day, status: a.status })),
      shootDays: state.shootDays.filter((s) => s.crewId === c.id && within(s.day)).sort((a, b) => a.day.localeCompare(b.day)).map((s) => ({ day: s.day, note: s.note })),
    };
  }
  if (isLead) {
    out.requests = state.requests.filter((r) => r.crewId === c.id && r.status === 'waiting').sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((r) => ({ id: r.id, kind: r.kind, crewRole: r.crewRole, standing: r.standing, guestFor: r.guestFor, message: r.message, createdAt: r.createdAt, person: cardOf(r.profileId) }));
  }
  return out;
}

export async function myCrewInvites(claimed: Viewer): Promise<CrewInvite[]> {
  const pid = me(claimed);
  if (!pid || !on()) return [];
  return state.requests.filter((r) => r.profileId === pid && r.kind === 'invite' && r.status === 'waiting').sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap((r) => { const c = state.crews.find((x) => x.id === r.crewId && x.status === 'approved'); return c ? [{ id: r.id, crewRole: r.crewRole, standing: r.standing, guestFor: r.guestFor, message: r.message, createdAt: r.createdAt, crew: { slug: c.slug, name: c.name } }] : []; });
}

export async function myLinkableProjects(claimed: Viewer): Promise<{ id: string; title: string }[]> {
  const pid = me(claimed);
  return pid ? projectStore.all().filter((p) => p.ownerId === pid).slice(0, 50).map((p) => ({ id: p.id, title: p.title })) : [];
}

// Checks shared by starting and editing a crew.
function roleProblem(r: unknown, producer = false): string | null { return isCrewRole(r) && (producer || r !== 'producer') ? null : 'Pick a crew role from the list.'; }
function openProblem(list: OpenRole[]): string | null {
  if (list.length > CREW_LIMITS.openRoles) return `Pick up to ${CREW_LIMITS.openRoles} open roles.`;
  return list.map((o) => roleProblem(o.crewRole)).find(Boolean) ?? null;
}
function textProblem(e: CrewEdit): string | null {
  if (e.name !== undefined && (len(e.name) < 2 || len(e.name) > CREW_LIMITS.name)) return `Give the crew a name of 2 to ${CREW_LIMITS.name} characters.`;
  if (e.tagline !== undefined && len(e.tagline) > CREW_LIMITS.tagline) return `Keep the tagline to ${CREW_LIMITS.tagline} characters.`;
  if (e.about !== undefined && len(e.about) > CREW_LIMITS.about) return `Keep the about to ${CREW_LIMITS.about} characters.`;
  if (e.homeBase !== undefined && len(e.homeBase) > CREW_LIMITS.homeBase) return `Keep the home base to ${CREW_LIMITS.homeBase} characters.`;
  if (e.nowWorkingOn !== undefined && len(e.nowWorkingOn) > CREW_LIMITS.nowWorkingOn) return `Keep the line about what the crew is working on to ${CREW_LIMITS.nowWorkingOn} characters.`;
  return null;
}
const guestProblem = (standing: CrewStanding, g: string) => (standing === 'guest' && (len(g) < 2 || len(g) > CREW_LIMITS.guestFor) ? 'Say which project or challenge a guest joins for.' : null);
function slugFor(name: string) {
  const base = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'crew';
  let s = base; let n = 1;
  while (['new', 'saved', 'mine'].includes(s) || state.crews.some((c) => c.slug === s)) { n += 1; s = `${base}-${n}`; }
  return s;
}

export async function createCrew(claimed: Viewer, d: CrewDraft): Promise<WriteResult<{ id: string; slug: string; status: CrewStatus }>> {
  const v = claimed;
  const no = needActive(v);
  if (no) return fail(no);
  if (!on() && !admin(v)) return fail(OFF);
  const p = textProblem(d) ?? openProblem(d.openRoles);
  if (p) return fail(p);
  const name = d.name.trim();
  if (state.crews.some((c) => c.name.toLowerCase() === name.toLowerCase() && ['pending', 'approved'].includes(c.status))) return fail('A crew with that name already exists.');
  if (state.crews.filter((c) => c.createdBy === me(v) && c.status === 'pending').length >= CREW_LIMITS.pending) return fail(`You have ${CREW_LIMITS.pending} crews waiting for approval already.`);
  if (d.invites.length > 20) return fail('Invite up to 20 people at first.');
  for (const i of d.invites) {
    if (!person(i.profileId) || i.profileId === me(v)) return fail('Pick the people to invite from the list.');
    const q = roleProblem(i.crewRole) ?? guestProblem(i.standing, i.guestFor);
    if (q) return fail(q);
  }
  if (new Set(d.invites.map((i) => i.profileId)).size !== d.invites.length) return fail('Invite each person once.');
  const id = newId('crew');
  const slug = slugFor(name);
  const at = now();
  state.crews.push({ id, slug, name, tagline: d.tagline.trim(), about: d.about.trim(), homeBase: d.homeBase.trim(), workMode: d.workMode, status: 'pending', nowWorkingOn: '', createdBy: me(v)!, createdAt: at, decisionNote: '', spaceSlug: null });
  state.members.push({ crewId: id, profileId: me(v)!, crewRole: 'producer', standing: 'member', guestFor: '', joinedAt: at });
  const seen = new Map(d.openRoles.map((o) => [o.crewRole, o.remoteOk] as const));
  for (const [crewRole, remoteOk] of seen) state.open.push({ crewId: id, crewRole, remoteOk });
  for (const i of d.invites) state.requests.push({ id: newId('creq'), crewId: id, profileId: i.profileId, kind: 'invite', crewRole: i.crewRole, standing: i.standing, guestFor: i.standing === 'guest' ? i.guestFor.trim() : '', message: '', status: 'waiting', createdBy: me(v)!, createdAt: at });
  log(v, `Asked to start the crew ${name}`);
  return ok({ id, slug, status: 'pending' as CrewStatus });
}

export async function decideCrew(claimed: Viewer, crewId: string, decision: CrewDecision, note = ''): Promise<WriteResult<true>> {
  const v = claimed;
  if (!admin(v)) return fail('Only the Super Admin decides on crews.');
  const c = find(crewId);
  if (!c) return fail(NOT_HERE);
  if (len(note) > CREW_LIMITS.note) return fail(`Keep the note to ${CREW_LIMITS.note} characters.`);
  if (decision === 'archived') {
    if (c.status !== 'approved') return fail('Only an approved crew can be archived.');
    c.status = 'archived'; log(v, `Archived the crew ${c.name}`); return ok(true);
  }
  if (decision === 'restored') {
    if (c.status !== 'archived') return fail('Only an archived crew can be brought back.');
    c.status = 'approved'; log(v, `Brought back the crew ${c.name}`); return ok(true);
  }
  if (c.status !== 'pending') return fail('This crew has been decided already.');
  c.decisionNote = note.trim();
  if (decision === 'declined') {
    c.status = 'declined';
    state.requests.filter((r) => r.crewId === c.id && r.status === 'waiting').forEach((r) => { r.status = 'withdrawn'; });
    notify(c.createdBy, me(v), c, 'declined');
    log(v, `Declined the crew ${c.name}`);
    return ok(true);
  }
  c.status = 'approved';
  c.spaceSlug = `crew-${c.slug}`;
  notify(c.createdBy, me(v), c, 'approved');
  state.requests.filter((r) => r.crewId === c.id && r.kind === 'invite' && r.status === 'waiting').forEach((r) => notify(r.profileId, c.createdBy, c, 'invite'));
  log(v, `Approved the crew ${c.name}`);
  return ok(true);
}

export async function editCrew(claimed: Viewer, crewId: string, e: CrewEdit): Promise<WriteResult<true>> {
  const o = open(claimed, crewId);
  if (typeof o === 'string') return fail(o);
  const { c, m } = o;
  if (!leads(claimed, m)) return fail('Only the Producer or a Co-lead can do that.');
  const p = textProblem(e) ?? (e.openRoles ? openProblem(e.openRoles) : null);
  if (p) return fail(p);
  if (e.name !== undefined && e.name.trim().toLowerCase() !== c.name.toLowerCase() && state.crews.some((x) => x.id !== c.id && x.name.toLowerCase() === e.name!.trim().toLowerCase() && ['pending', 'approved'].includes(x.status))) {
    return fail('A crew with that name already exists.');
  }
  Object.assign(c, {
    ...(e.name !== undefined ? { name: e.name.trim() } : {}), ...(e.tagline !== undefined ? { tagline: e.tagline.trim() } : {}), ...(e.about !== undefined ? { about: e.about.trim() } : {}),
    ...(e.homeBase !== undefined ? { homeBase: e.homeBase.trim() } : {}), ...(e.workMode ? { workMode: e.workMode } : {}), ...(e.nowWorkingOn !== undefined ? { nowWorkingOn: e.nowWorkingOn.trim() } : {}),
  });
  if (e.openRoles) {
    state.open = state.open.filter((x) => x.crewId !== c.id);
    for (const [crewRole, remoteOk] of new Map(e.openRoles.map((x) => [x.crewRole, x.remoteOk] as const))) state.open.push({ crewId: c.id, crewRole, remoteOk });
  }
  log(claimed, `Edited the crew ${c.name}`);
  return ok(true);
}

export async function askToJoin(claimed: Viewer, crewId: string, a: JoinAsk): Promise<WriteResult<string>> {
  const no = needActive(claimed);
  if (no) return fail(no);
  const o = open(claimed, crewId);
  if (typeof o === 'string') return fail(o);
  const { c, m } = o;
  if (m) return fail("You're in this crew already.");
  if (state.requests.some((r) => r.crewId === c.id && r.profileId === me(claimed) && r.status === 'waiting')) return fail('You have a request or invite waiting for this crew already.');
  const p = roleProblem(a.crewRole) ?? guestProblem(a.standing, a.guestFor) ?? (len(a.message) > CREW_LIMITS.message ? `Keep the message to ${CREW_LIMITS.message} characters.` : null);
  if (p) return fail(p);
  const id = newId('creq');
  state.requests.push({ id, crewId: c.id, profileId: me(claimed)!, kind: 'join', crewRole: a.crewRole, standing: a.standing, guestFor: a.standing === 'guest' ? a.guestFor.trim() : '', message: a.message.trim(), status: 'waiting', createdBy: me(claimed)!, createdAt: now() });
  leadIds(c.id).forEach((to) => notify(to, me(claimed), c, 'request'));
  return ok(id);
}

export async function inviteToCrew(claimed: Viewer, crewId: string, a: InviteAsk): Promise<WriteResult<string>> {
  const o = open(claimed, crewId);
  if (typeof o === 'string') return fail(o);
  const { c, m } = o;
  if (!leads(claimed, m)) return fail('Only the Producer or a Co-lead can do that.');
  if (!person(a.profileId)) return fail('Pick a member to invite.');
  if (membership(c.id, a.profileId)) return fail("They're in this crew already.");
  if (state.requests.some((r) => r.crewId === c.id && r.profileId === a.profileId && r.status === 'waiting')) return fail('They have a request or invite waiting for this crew already.');
  if (a.standing === 'co_lead' && !isProducer(m) && !admin(claimed)) return fail('Only the Producer can make someone a Co-lead.');
  const p = roleProblem(a.crewRole) ?? guestProblem(a.standing, a.guestFor);
  if (p) return fail(p);
  const id = newId('creq');
  state.requests.push({ id, crewId: c.id, profileId: a.profileId, kind: 'invite', crewRole: a.crewRole, standing: a.standing, guestFor: a.standing === 'guest' ? a.guestFor.trim() : '', message: a.message.trim(), status: 'waiting', createdBy: me(claimed)!, createdAt: now() });
  notify(a.profileId, me(claimed), c, 'invite');
  return ok(id);
}

export async function answerCrewRequest(claimed: Viewer, requestId: string, decision: 'accepted' | 'declined' | 'withdrawn'): Promise<WriteResult<true>> {
  const r = state.requests.find((x) => x.id === requestId);
  if (!r || r.status !== 'waiting') return fail('That request has been answered already.');
  const o = open(claimed, r.crewId);
  if (typeof o === 'string') return fail(o);
  const { c, m } = o;
  if (decision === 'withdrawn') {
    if (!(r.kind === 'join' ? r.profileId === me(claimed) : leads(claimed, m))) return fail("You can't withdraw that.");
    r.status = 'withdrawn';
    return ok(true);
  }
  const mayAnswer = r.kind === 'join' ? leads(claimed, m) : r.profileId === me(claimed);
  if (!mayAnswer) return fail(r.kind === 'join' ? 'Only the Producer or a Co-lead can answer join requests.' : 'Only the person invited can answer an invite.');
  if (decision === 'declined') {
    r.status = 'declined';
    if (r.kind === 'join') notify(r.profileId, me(claimed), c, 'request_declined');
    return ok(true);
  }
  if (membership(c.id, r.profileId)) return fail("They're in this crew already.");
  r.status = 'accepted';
  state.members.push({ crewId: c.id, profileId: r.profileId, crewRole: r.crewRole, standing: r.standing, guestFor: r.guestFor, joinedAt: now() });
  state.open = state.open.filter((x) => !(x.crewId === c.id && x.crewRole === r.crewRole));
  if (r.kind === 'join') notify(r.profileId, me(claimed), c, 'request_accepted');
  else leadIds(c.id).forEach((to) => notify(to, me(claimed), c, 'invite_accepted'));
  return ok(true);
}

export async function setCrewMemberRole(claimed: Viewer, crewId: string, profileId: string, change: { crewRole?: CrewRole; standing?: CrewStanding; guestFor?: string }): Promise<WriteResult<true>> {
  const o = open(claimed, crewId);
  if (typeof o === 'string') return fail(o);
  if (!leads(claimed, o.m)) return fail('Only the Producer or a Co-lead can do that.');
  const t = membership(o.c.id, profileId);
  if (!t) return fail("They're not in this crew.");
  if (isProducer(t)) return fail('The Producer changes by handing the crew over.');
  const crewRole = change.crewRole ?? t.crewRole;
  const standing = change.standing ?? t.standing;
  if ((t.standing === 'co_lead' || standing === 'co_lead') && standing !== t.standing && !isProducer(o.m) && !admin(claimed)) return fail('Only the Producer can make or unmake a Co-lead.');
  const guestFor = standing === 'guest' ? (change.guestFor ?? t.guestFor) : '';
  const p = roleProblem(crewRole) ?? guestProblem(standing, guestFor);
  if (p) return fail(p);
  Object.assign(t, { crewRole, standing, guestFor: guestFor.trim() });
  log(claimed, `Changed a member's crew role in ${o.c.name}`);
  return ok(true);
}

export async function removeCrewMember(claimed: Viewer, crewId: string, profileId: string): Promise<WriteResult<true>> {
  const o = open(claimed, crewId);
  if (typeof o === 'string') return fail(o);
  const { c, m } = o;
  const t = membership(c.id, profileId);
  if (!t) return fail("They're not in this crew.");
  const self = profileId === me(claimed);
  if (!self && !leads(claimed, m)) return fail('Only the Producer or a Co-lead can do that.');
  if (isProducer(t)) return fail(self ? 'Hand the crew to another member before you leave.' : "The Producer can't be taken out of the crew.");
  if (!self && t.standing === 'co_lead' && !isProducer(m) && !admin(claimed)) return fail('Only the Producer can take a Co-lead out.');
  state.members = state.members.filter((x) => x !== t);
  state.gear.filter((g) => g.crewId === c.id && g.outTo === profileId).forEach((g) => Object.assign(g, { outTo: null, outFor: '', outAt: null }));
  state.gear = state.gear.filter((g) => !(g.crewId === c.id && g.ownerId === profileId));
  state.availability = state.availability.filter((a) => !(a.crewId === c.id && a.profileId === profileId));
  log(claimed, self ? `Left the crew ${c.name}` : `Took a member out of the crew ${c.name}`);
  return ok(true);
}

export async function handOverCrew(claimed: Viewer, crewId: string, profileId: string, oldProducerRole: CrewRole = 'director'): Promise<WriteResult<true>> {
  const o = open(claimed, crewId);
  if (typeof o === 'string') return fail(o);
  const { c, m } = o;
  if (!isProducer(m) && !admin(claimed)) return fail('Only the Producer can hand the crew over.');
  const to = membership(c.id, profileId);
  if (!to || isProducer(to)) return fail('Pick a crew member to hand the crew to.');
  const p = roleProblem(oldProducerRole);
  if (p) return fail(p);
  const old = state.members.find((x) => x.crewId === c.id && x.crewRole === 'producer');
  if (old) Object.assign(old, { crewRole: oldProducerRole, standing: 'co_lead', guestFor: '' });
  Object.assign(to, { crewRole: 'producer', standing: 'member', guestFor: '' });
  notify(profileId, me(claimed), c, 'producer');
  log(claimed, `Handed the crew ${c.name} to a new Producer`);
  return ok(true);
}

export async function addCrewGear(claimed: Viewer, crewId: string, g: { item: string; notes: string }): Promise<WriteResult<string>> {
  const o = open(claimed, crewId);
  if (typeof o === 'string') return fail(o);
  if (!o.m) return fail('Only crew members can offer gear to the crew.');
  if (len(g.item) < 1 || len(g.item) > CREW_LIMITS.item) return fail(`Name the gear in up to ${CREW_LIMITS.item} characters.`);
  if (len(g.notes) > CREW_LIMITS.notes) return fail(`Keep the notes to ${CREW_LIMITS.notes} characters.`);
  const id = newId('gear');
  state.gear.push({ id, crewId: o.c.id, ownerId: me(claimed)!, item: g.item.trim(), notes: g.notes.trim(), outTo: null, outFor: '', outAt: null, createdAt: now() });
  return ok(id);
}

export async function changeCrewGear(claimed: Viewer, gearId: string, a: GearAction): Promise<WriteResult<true>> {
  const g = state.gear.find((x) => x.id === gearId);
  if (!g) return fail("That gear isn't listed any more.");
  const o = open(claimed, g.crewId);
  if (typeof o === 'string') return fail(o);
  const { m } = o;
  if (!m && !admin(claimed)) return fail('Only crew members can do that.');
  const pid = me(claimed);
  if (a.action === 'remove') {
    if (!(leads(claimed, m) || g.ownerId === pid)) return fail('Only whoever offered the gear, the Producer or a Co-lead can take it off the list.');
    state.gear = state.gear.filter((x) => x !== g);
  } else if (a.action === 'sign_out') {
    if (!m) return fail('Only crew members can sign gear out.');
    if (g.outTo) return fail('Someone has that signed out already.');
    if (len(a.outFor) < 2) return fail('Say which project or challenge the gear is for.');
    if (len(a.outFor) > CREW_LIMITS.guestFor) return fail(`Keep the project or challenge to ${CREW_LIMITS.guestFor} characters.`);
    Object.assign(g, { outTo: pid, outFor: a.outFor.trim(), outAt: now() });
  } else if (a.action === 'sign_in') {
    if (!g.outTo) return fail("That gear isn't signed out.");
    if (!(leads(claimed, m) || g.ownerId === pid || g.outTo === pid)) return fail('Only whoever has it, its owner, the Producer or a Co-lead can sign it back in.');
    Object.assign(g, { outTo: null, outFor: '', outAt: null });
  } else {
    if (g.ownerId !== pid) return fail('Only whoever offered the gear can change it.');
    if (len(a.item) < 1 || len(a.item) > CREW_LIMITS.item) return fail(`Name the gear in up to ${CREW_LIMITS.item} characters.`);
    Object.assign(g, { item: a.item.trim(), notes: a.notes.trim() });
  }
  return ok(true);
}

export async function addCrewAreaItem(claimed: Viewer, crewId: string, a: { kind: AreaKind; name: string; notes: string }): Promise<WriteResult<string>> {
  const o = open(claimed, crewId);
  if (typeof o === 'string') return fail(o);
  if (!o.m) return fail('Only crew members can add to the crew area.');
  if (!['location', 'resource', 'prop'].includes(a.kind)) return fail('Pick location, resource or prop.');
  if (len(a.name) < 1 || len(a.name) > CREW_LIMITS.item) return fail(`Name it in up to ${CREW_LIMITS.item} characters.`);
  if (len(a.notes) > CREW_LIMITS.notes) return fail(`Keep the notes to ${CREW_LIMITS.notes} characters.`);
  const id = newId('area');
  state.area.push({ id, crewId: o.c.id, kind: a.kind, name: a.name.trim(), notes: a.notes.trim(), addedBy: me(claimed)!, createdAt: now() });
  return ok(id);
}

export async function removeCrewAreaItem(claimed: Viewer, itemId: string): Promise<WriteResult<true>> {
  const a = state.area.find((x) => x.id === itemId);
  if (!a) return fail("That isn't in the crew area any more.");
  const o = open(claimed, a.crewId);
  if (typeof o === 'string') return fail(o);
  if (!(leads(claimed, o.m) || (o.m && a.addedBy === me(claimed)))) return fail('Only whoever added it, the Producer or a Co-lead can take it out.');
  state.area = state.area.filter((x) => x !== a);
  return ok(true);
}

const dayProblem = (d: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) return 'Pick a date.';
  const off = Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${isoDay(0)}T00:00:00Z`)) / DAY);
  return off < -30 || off > 366 ? 'Pick a date within the next year.' : null;
};

export async function setCrewAvailability(claimed: Viewer, crewId: string, day: string, status: 'free' | 'busy' | null): Promise<WriteResult<true>> {
  const o = open(claimed, crewId);
  if (typeof o === 'string') return fail(o);
  if (!o.m) return fail('Only crew members mark their days.');
  const p = dayProblem(day);
  if (p) return fail(p);
  const pid = me(claimed)!;
  state.availability = state.availability.filter((a) => !(a.crewId === o.c.id && a.profileId === pid && a.day === day));
  if (status) state.availability.push({ crewId: o.c.id, profileId: pid, day, status });
  return ok(true);
}

export async function setCrewShootDay(claimed: Viewer, crewId: string, day: string, onDay: boolean, note = ''): Promise<WriteResult<true>> {
  const o = open(claimed, crewId);
  if (typeof o === 'string') return fail(o);
  if (!leads(claimed, o.m)) return fail('Only the Producer or a Co-lead can do that.');
  const p = dayProblem(day);
  if (p) return fail(p);
  state.shootDays = state.shootDays.filter((s) => !(s.crewId === o.c.id && s.day === day));
  if (onDay) {
    if (len(note) > CREW_LIMITS.guestFor) return fail(`Keep the note to ${CREW_LIMITS.guestFor} characters.`);
    state.shootDays.push({ crewId: o.c.id, day, note: note.trim() });
  }
  return ok(true);
}

export async function linkCrewProject(claimed: Viewer, crewId: string, projectId: string, onLink: boolean): Promise<WriteResult<true>> {
  const o = open(claimed, crewId);
  if (typeof o === 'string') return fail(o);
  if (!leads(claimed, o.m)) return fail('Only the Producer or a Co-lead can do that.');
  state.projects = state.projects.filter((p) => !(p.crewId === o.c.id && p.projectId === projectId));
  if (!onLink) return ok(true);
  const p = projectStore.byId(projectId);
  if (!p) return fail("That project isn't here.");
  if (p.ownerId !== me(claimed) && !admin(claimed)) return fail('Link a project you own or work on.');
  state.projects.push({ crewId: o.c.id, projectId, addedAt: now() });
  return ok(true);
}

export async function saveCrew(claimed: Viewer, crewId: string, onSave: boolean): Promise<WriteResult<true>> {
  const o = open(claimed, crewId);
  if (typeof o === 'string') return fail(o);
  const pid = me(claimed)!;
  state.saves = state.saves.filter((s) => !(s.crewId === o.c.id && s.profileId === pid));
  if (onSave) state.saves.push({ profileId: pid, crewId: o.c.id, at: now() });
  return ok(true);
}

// Challenges ---------------------------------------------------------------------------------------------------------

/** For the preview's challenges: whether this member may enter for this crew (null when they may, else the reason). */
export function crewEntryRefusal(v: Viewer, crewId: string): string | null {
  if (!on()) return OFF;
  const c = state.crews.find((x) => x.id === crewId);
  if (!c || c.status !== 'approved') return NOT_HERE;
  const m = membership(c.id, me(v));
  if (!m || !(isProducer(m) || m.standing === 'co_lead')) return 'Only the Producer or a Co-lead can enter for the crew.';
  return null;
}
/** The crew named on a challenge entry. */
export function crewRef(crewId: string | null | undefined): { id: string; slug: string; name: string } | null {
  const c = crewId ? state.crews.find((x) => x.id === crewId) : undefined;
  return c ? { id: c.id, slug: c.slug, name: c.name } : null;
}
