/**
 * Independent Crews on the Cloudflare data service (cloudflare/data/src/modules/crews.js, migration 0030). The data
 * service decides who may see and change what; these only send the requests and shape rows into the objects the screens use.
 */
import type { WriteResult } from '../profile/schema';
import { call, type DataError } from '../api/cloudflareClient';
import { toMember, type ProfileRow } from '../api/supabaseApi';
import { toCard, type CardRow } from '../collab/cloudflareFilms';
import type { MemberCard } from '../collab/types';
import type * as Mock from './mock';
import {
  isCrewRole, type AreaKind, type CrewAreaItem, type CrewCard, type CrewDetail, type CrewEntry, type CrewGear, type CrewInvite, type CrewMatch,
  type CrewProject, type CrewRequest, type CrewRole, type CrewStanding, type CrewStatus, type OpenRole, type WorkMode,
} from './types';

const id = (s: string) => encodeURIComponent(s);
const fail = <T,>(e: DataError): WriteResult<T> => ({ ok: false, errors: e.errors?.length ? e.errors : [e.error] });
const done = (r: { ok: true; value: unknown } | { ok: false; error: DataError }): WriteResult<true> => (r.ok ? { ok: true, value: true } : fail(r.error));
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: DataError }): WriteResult<T> => (r.ok ? { ok: true, value: r.value } : fail(r.error));
const roles = (list: unknown): CrewRole[] => (Array.isArray(list) ? list.filter(isCrewRole) : []);

interface FaceRow extends CardRow { crew_role: string }
export interface CrewCardRow {
  id: string; slug: string; name: string; tagline: string | null; status: CrewStatus; now_working_on: string | null; created_at: string;
  home_base: string | null; work_mode: WorkMode | null; member_count: number; faces: FaceRow[]; open_roles: string[]; remote_roles: string[];
  work_count: number; saved: boolean; my_role: { crew_role: string; standing: CrewStanding } | null; created_by?: string; decision_note?: string | null;
}
interface MatchRow extends CrewCardRow { matched_roles: string[]; remote: boolean }
interface MemberRow { card: ProfileRow; crew_role: string; standing: CrewStanding; guest_for: string | null; joined_at: string }
interface GearRow { id: string; item: string; notes: string | null; owner: CardRow | null; out_to: CardRow | null; out_for: string | null; out_at: string | null; can_edit: boolean; can_sign_in: boolean }
interface AreaRow { id: string; kind: AreaKind; name: string; notes: string | null; added_by: CardRow | null; can_remove: boolean }
interface RequestRow { id: string; kind: 'join' | 'invite'; crew_role: string; standing: CrewStanding; guest_for: string | null; message: string | null; created_at: string; person: CardRow | null }
interface DetailRow extends CrewCardRow {
  about: string | null; space_slug: string | null; members: MemberRow[];
  projects: { id: string; title: string; kind: string; stage: string; created_at: string }[];
  entries: { id: string; title: string; created_at: string; challenge: { id: string; slug: string; title: string }; award: string | null; placement: number | null }[];
  viewer: { member: boolean; lead: boolean; producer: boolean; crew_role: string | null; standing: CrewStanding | null; request: { id: string; kind: 'join' | 'invite'; crew_role: string; standing: CrewStanding; guest_for: string | null; status: string } | null };
  gear?: GearRow[]; area?: AreaRow[]; requests?: RequestRow[];
  calendar?: { from: string; to: string; days: { profile_id: string; day: string; status: 'free' | 'busy' }[]; shoot_days: { day: string; note: string | null }[] };
}

const card = (r: CardRow | null | undefined): MemberCard | null => toCard(r);
const role = (r: string): CrewRole => (isCrewRole(r) ? r : 'production_assistant');

export function toCrew(r: CrewCardRow): CrewCard {
  return {
    id: r.id, slug: r.slug, name: r.name, tagline: r.tagline ?? '', status: r.status, nowWorkingOn: r.now_working_on ?? '', createdAt: r.created_at,
    homeBase: r.home_base ?? '', workMode: r.work_mode ?? 'in_person', memberCount: Number(r.member_count ?? 0),
    faces: (r.faces ?? []).flatMap((f) => { const c = card(f); return c ? [{ ...c, crewRole: role(f.crew_role) }] : []; }),
    openRoles: roles(r.open_roles), remoteRoles: roles(r.remote_roles), workCount: Number(r.work_count ?? 0), saved: Boolean(r.saved),
    myRole: r.my_role ? { crewRole: role(r.my_role.crew_role), standing: r.my_role.standing } : null,
    ...(r.decision_note != null ? { decisionNote: r.decision_note } : {}),
    ...(r.created_by ? { createdBy: r.created_by } : {}),
  };
}
const toGear = (g: GearRow): CrewGear => ({
  id: g.id, item: g.item, notes: g.notes ?? '', owner: card(g.owner), outTo: card(g.out_to), outFor: g.out_for ?? '', outAt: g.out_at, canEdit: Boolean(g.can_edit), canSignIn: Boolean(g.can_sign_in),
});
const toArea = (a: AreaRow): CrewAreaItem => ({ id: a.id, kind: a.kind, name: a.name, notes: a.notes ?? '', addedBy: card(a.added_by), canRemove: Boolean(a.can_remove) });
const toRequest = (r: RequestRow): CrewRequest => ({
  id: r.id, kind: r.kind, crewRole: role(r.crew_role), standing: r.standing, guestFor: r.guest_for ?? '', message: r.message ?? '', createdAt: r.created_at, person: card(r.person),
});
const openRolesBody = (list: OpenRole[]) => list.map((o) => (o.remoteOk ? { crewRole: o.crewRole, remoteOk: true } : o.crewRole));

export const listCrews: typeof Mock.listCrews = async (_claimed, list = 'all') => {
  const q = list === 'all' ? '' : ['pending', 'declined', 'archived'].includes(list) ? `?status=${list}` : `?${list}=1`;
  const r = await call<CrewCardRow[]>(`/crews${q}`);
  return r.ok && Array.isArray(r.value) ? r.value.map(toCrew) : [];
};

export const crewsLookingFor: typeof Mock.crewsLookingFor = async () => {
  const r = await call<MatchRow[]>('/crews?for_me=1');
  return r.ok && Array.isArray(r.value) ? r.value.map((m): CrewMatch => ({ ...toCrew(m), matchedRoles: roles(m.matched_roles), remote: Boolean(m.remote) })) : [];
};

export const getCrew: typeof Mock.getCrew = async (_claimed, key, from) => {
  const r = await call<DetailRow | null>(`/crews/${id(key)}${from ? `?from=${id(from)}` : ''}`);
  if (!r.ok || !r.value) return null;
  const d = r.value;
  const v = d.viewer;
  const out: CrewDetail = {
    ...toCrew(d), about: d.about ?? '', spaceSlug: d.space_slug ?? null,
    members: (d.members ?? []).map((m) => ({ member: toMember(m.card), crewRole: role(m.crew_role), standing: m.standing, guestFor: m.guest_for ?? '', joinedAt: m.joined_at })),
    projects: (d.projects ?? []).map((p): CrewProject => ({ id: p.id, title: p.title, kind: p.kind, stage: p.stage, createdAt: p.created_at })),
    entries: (d.entries ?? []).map((e): CrewEntry => ({ id: e.id, title: e.title, createdAt: e.created_at, challenge: e.challenge, award: e.award ?? '', placement: e.placement ?? null })),
    viewer: {
      member: Boolean(v?.member), lead: Boolean(v?.lead), producer: Boolean(v?.producer), crewRole: v?.crew_role && isCrewRole(v.crew_role) ? v.crew_role : null, standing: v?.standing ?? null,
      request: v?.request ? { id: v.request.id, kind: v.request.kind, crewRole: role(v.request.crew_role), standing: v.request.standing, guestFor: v.request.guest_for ?? '', status: v.request.status } : null,
    },
    ...(d.gear ? { gear: d.gear.map(toGear) } : {}),
    ...(d.area ? { area: d.area.map(toArea) } : {}),
    ...(d.calendar ? { calendar: { from: d.calendar.from, to: d.calendar.to, days: d.calendar.days.map((x) => ({ profileId: x.profile_id, day: x.day, status: x.status })), shootDays: d.calendar.shoot_days.map((s) => ({ day: s.day, note: s.note ?? '' })) } } : {}),
    ...(d.requests ? { requests: d.requests.map(toRequest) } : {}),
  };
  return out;
};

export const myCrewInvites: typeof Mock.myCrewInvites = async () => {
  const r = await call<{ id: string; crew_role: string; standing: CrewStanding; guest_for: string | null; message: string | null; created_at: string; crew: { slug: string; name: string } }[]>('/crew-invites');
  return r.ok && Array.isArray(r.value)
    ? r.value.map((i): CrewInvite => ({ id: i.id, crewRole: role(i.crew_role), standing: i.standing, guestFor: i.guest_for ?? '', message: i.message ?? '', createdAt: i.created_at, crew: i.crew }))
    : [];
};

export const myLinkableProjects: typeof Mock.myLinkableProjects = async () => {
  const r = await call<{ id: string; title: string }[]>('/crew-projects/mine');
  return r.ok && Array.isArray(r.value) ? r.value : [];
};

export const createCrew: typeof Mock.createCrew = async (_claimed, d) => value(await call<{ id: string; slug: string; status: CrewStatus }>('/crews', {
  body: {
    name: d.name.trim(), tagline: d.tagline.trim(), about: d.about.trim(), homeBase: d.homeBase.trim(), workMode: d.workMode, openRoles: openRolesBody(d.openRoles),
    invites: d.invites.map((i) => ({ profileId: i.profileId, crewRole: i.crewRole, standing: i.standing, guestFor: i.standing === 'guest' ? i.guestFor.trim() : '' })),
  },
}));

export const decideCrew: typeof Mock.decideCrew = async (_claimed, crewId, decision, note = '') =>
  done(await call(`/crews/${id(crewId)}/decide`, { body: { decision, note } }));

export const editCrew: typeof Mock.editCrew = async (_claimed, crewId, e) => done(await call(`/crews/${id(crewId)}/edit`, {
  body: { ...e, ...(e.openRoles ? { openRoles: openRolesBody(e.openRoles) } : {}) },
}));

export const askToJoin: typeof Mock.askToJoin = async (_claimed, crewId, a) =>
  value(await call<string>(`/crews/${id(crewId)}/join`, { body: { crewRole: a.crewRole, standing: a.standing, guestFor: a.standing === 'guest' ? a.guestFor : '', message: a.message } }));

export const inviteToCrew: typeof Mock.inviteToCrew = async (_claimed, crewId, a) =>
  value(await call<string>(`/crews/${id(crewId)}/invite`, { body: { profileId: a.profileId, crewRole: a.crewRole, standing: a.standing, guestFor: a.standing === 'guest' ? a.guestFor : '', message: a.message } }));

export const answerCrewRequest: typeof Mock.answerCrewRequest = async (_claimed, requestId, decision) =>
  done(await call(`/crew-requests/${id(requestId)}/answer`, { body: { decision } }));

export const setCrewMemberRole: typeof Mock.setCrewMemberRole = async (_claimed, crewId, profileId, change) =>
  done(await call(`/crews/${id(crewId)}/members/${id(profileId)}`, { body: change }));

export const removeCrewMember: typeof Mock.removeCrewMember = async (_claimed, crewId, profileId) =>
  done(await call(`/crews/${id(crewId)}/members/${id(profileId)}/remove`, { body: {} }));

export const handOverCrew: typeof Mock.handOverCrew = async (_claimed, crewId, profileId, oldProducerRole) =>
  done(await call(`/crews/${id(crewId)}/producer`, { body: { profileId, oldProducerRole } }));

export const addCrewGear: typeof Mock.addCrewGear = async (_claimed, crewId, g) => value(await call<string>(`/crews/${id(crewId)}/gear`, { body: { item: g.item, notes: g.notes } }));
export const changeCrewGear: typeof Mock.changeCrewGear = async (_claimed, gearId, a) => done(await call(`/crew-gear/${id(gearId)}`, { body: a }));
export const addCrewAreaItem: typeof Mock.addCrewAreaItem = async (_claimed, crewId, a) =>
  value(await call<string>(`/crews/${id(crewId)}/area`, { body: { kind: a.kind, name: a.name, notes: a.notes } }));
export const removeCrewAreaItem: typeof Mock.removeCrewAreaItem = async (_claimed, itemId) => done(await call(`/crew-area/${id(itemId)}/remove`, { body: {} }));
export const setCrewAvailability: typeof Mock.setCrewAvailability = async (_claimed, crewId, day, status) =>
  done(await call(`/crews/${id(crewId)}/availability`, { body: { day, status } }));
export const setCrewShootDay: typeof Mock.setCrewShootDay = async (_claimed, crewId, day, on, note = '') =>
  done(await call(`/crews/${id(crewId)}/shoot-days`, { body: on ? { day, note } : { day, on: false } }));
export const linkCrewProject: typeof Mock.linkCrewProject = async (_claimed, crewId, projectId, on) =>
  done(await call(`/crews/${id(crewId)}/projects`, { body: on ? { projectId } : { projectId, on: false } }));
export const saveCrew: typeof Mock.saveCrew = async (_claimed, crewId, on) => done(await call(`/crews/${id(crewId)}/save`, { body: { on } }));
