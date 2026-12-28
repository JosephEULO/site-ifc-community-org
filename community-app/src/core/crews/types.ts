/**
 * Independent Crews (Joey, Dec 2, 2026). A crew is a standing team of members who make projects and film challenges
 * together. Members are listed by the role they take on in the crew; the Producer leads (Crew Lead), a Co-lead has the
 * same powers, a Guest joins for one project or challenge. Each member lists gear the crew can use; the crew area holds
 * locations, resources and props; a shared calendar holds free and busy days and the shoot days the leads plan. Any
 * member asks to start a crew and it shows once the Super Admin approves it ("With my approval"), which makes the crew's
 * private group (a Room). A crew has no chapter: it types where it's based, or works remotely ("editors can edit from
 * around the world"). No device or browser location anywhere: "Crews near you" uses only the city on the member's profile.
 *
 * The data service (cloudflare/data/src/modules/crews.js, migration 0030) is the contract and checks every rule;
 * switch independent_crews, off at first.
 */
import type { Member } from '../types';
import type { MemberCard } from '../collab/types';

/** Joey's crew roles, in his order. The data service has the same keys (CREW_ROLES). */
export const CREW_ROLES = [
  'producer', 'writer', 'director', 'assistant_director', 'production_assistant',
  'cinematographer', 'assistant_camera', 'gaffer_grip',
  'production_sound_mixer', 'boom_operator',
  'production_designer', 'hair_makeup', 'wardrobe',
  'editor', 'colorist', 'sound_designer', 'vfx_designer', 'music_composer',
  'actor',
] as const;
export type CrewRole = (typeof CREW_ROLES)[number];

/** Joey's six groups for showing a crew's members; screens translate the names (crews: Groups.<id>). */
export const CREW_ROLE_GROUPS: readonly { id: CrewGroupId; roles: readonly CrewRole[] }[] = [
  { id: 'story', roles: ['producer', 'writer', 'director', 'assistant_director', 'production_assistant'] },
  { id: 'camera', roles: ['cinematographer', 'assistant_camera', 'gaffer_grip'] },
  { id: 'sound', roles: ['production_sound_mixer', 'boom_operator'] },
  { id: 'art', roles: ['production_designer', 'hair_makeup', 'wardrobe'] },
  { id: 'post', roles: ['editor', 'colorist', 'sound_designer', 'vfx_designer', 'music_composer'] },
  { id: 'cast', roles: ['actor'] },
];
export type CrewGroupId = 'story' | 'camera' | 'sound' | 'art' | 'post' | 'cast';

/** Member, Co-lead (the Producer's powers) or Guest (one project or challenge). The Producer is a crew role, not a standing. */
export const CREW_STANDINGS = ['member', 'co_lead', 'guest'] as const;
export type CrewStanding = (typeof CREW_STANDINGS)[number];
/** "How we work": In person, Remote or Both. */
export const WORK_MODES = ['in_person', 'remote', 'both'] as const;
export type WorkMode = (typeof WORK_MODES)[number];
export type CrewStatus = 'pending' | 'approved' | 'declined' | 'archived';
export const AREA_KINDS = ['location', 'resource', 'prop'] as const;
export type AreaKind = (typeof AREA_KINDS)[number];

/** The data service's limits (CREW_LIMITS), so forms stop at the same length. */
export const CREW_LIMITS = { homeBase: 80, name: 80, tagline: 160, about: 2000, note: 500, message: 500, item: 120, notes: 300, guestFor: 120, nowWorkingOn: 120, openRoles: 12, pending: 3 } as const;

export const isCrewRole = (s: unknown): s is CrewRole => typeof s === 'string' && (CREW_ROLES as readonly string[]).includes(s);
export const byRoleOrder = (roles: readonly CrewRole[]): CrewRole[] => [...roles].sort((a, b) => CREW_ROLES.indexOf(a) - CREW_ROLES.indexOf(b));
export const groupOfRole = (r: CrewRole): CrewGroupId => CREW_ROLE_GROUPS.find((g) => g.roles.includes(r))!.id;

export interface CrewFace extends MemberCard { crewRole: CrewRole }
export interface MyCrewRole { crewRole: CrewRole; standing: CrewStanding }

/** A crew's card in the directory, on Discover and on Saved. */
export interface CrewCard {
  id: string; slug: string; name: string; tagline: string; status: CrewStatus; nowWorkingOn: string; createdAt: string;
  /** Typed freely ("Elizabeth, New Jersey"); may be empty for a Remote crew. */
  homeBase: string;
  workMode: WorkMode;
  memberCount: number;
  /** Up to six members, the Producer first. */
  faces: CrewFace[];
  openRoles: CrewRole[];
  /** The open roles anyone anywhere can fill (Remote OK). */
  remoteRoles: CrewRole[];
  /** Linked projects plus challenge entries. */
  workCount: number;
  saved: boolean;
  myRole: MyCrewRole | null;
  /** The Super Admin's note when deciding (shown to the Super Admin and the member who asked). */
  decisionNote?: string;
  /** The Super Admin only: who asked for the crew. */
  createdBy?: string;
}

/** "Crews looking for you": a crew with an open role that fits the member's own roles. */
export interface CrewMatch extends CrewCard {
  matchedRoles: CrewRole[];
  /** The crew works remotely, or wants a matched role filled from anywhere. */
  remote: boolean;
}

export interface CrewMember { member: Member; crewRole: CrewRole; standing: CrewStanding; guestFor: string; joinedAt: string }
export interface CrewProject { id: string; title: string; kind: string; stage: string; createdAt: string }
export interface CrewEntry {
  id: string; title: string; createdAt: string; challenge: { id: string; slug: string; title: string };
  /** Shown once the challenge's results are published. */
  award: string; placement: number | null;
}
export interface CrewRequestMine { id: string; kind: 'join' | 'invite'; crewRole: CrewRole; standing: CrewStanding; guestFor: string; status: string }
export interface CrewViewerState { member: boolean; lead: boolean; producer: boolean; crewRole: CrewRole | null; standing: CrewStanding | null; request: CrewRequestMine | null }
export interface CrewGear {
  id: string; item: string; notes: string; owner: MemberCard | null;
  outTo: MemberCard | null; outFor: string; outAt: string | null;
  canEdit: boolean; canSignIn: boolean;
}
export interface CrewAreaItem { id: string; kind: AreaKind; name: string; notes: string; addedBy: MemberCard | null; canRemove: boolean }
export interface CrewDay { profileId: string; day: string; status: 'free' | 'busy' }
export interface CrewShootDay { day: string; note: string }
export interface CrewCalendar { from: string; to: string; days: CrewDay[]; shootDays: CrewShootDay[] }
export interface CrewRequest {
  id: string; kind: 'join' | 'invite'; crewRole: CrewRole; standing: CrewStanding; guestFor: string; message: string; createdAt: string;
  person: MemberCard | null;
}

/** A crew's page. Gear, the area, the calendar and the group are for its members; requests for its leads. */
export interface CrewDetail extends CrewCard {
  about: string;
  /** The crew's private Room, once approved (members only). */
  spaceSlug: string | null;
  members: CrewMember[];
  projects: CrewProject[];
  entries: CrewEntry[];
  viewer: CrewViewerState;
  gear?: CrewGear[];
  area?: CrewAreaItem[];
  calendar?: CrewCalendar;
  requests?: CrewRequest[];
}

/** An invite waiting for the reader. */
export interface CrewInvite { id: string; crewRole: CrewRole; standing: CrewStanding; guestFor: string; message: string; createdAt: string; crew: { slug: string; name: string } }

export interface OpenRole { crewRole: CrewRole; remoteOk: boolean }
export interface CrewInviteDraft { profileId: string; crewRole: CrewRole; standing: CrewStanding; guestFor: string }
export interface CrewDraft {
  name: string; tagline: string; about: string; homeBase: string; workMode: WorkMode; openRoles: OpenRole[];
  invites: CrewInviteDraft[];
}
export interface CrewEdit {
  name?: string; tagline?: string; about?: string; homeBase?: string; workMode?: WorkMode; nowWorkingOn?: string; openRoles?: OpenRole[];
}
export interface JoinAsk { crewRole: CrewRole; standing: 'member' | 'guest'; guestFor: string; message: string }
export interface InviteAsk { profileId: string; crewRole: CrewRole; standing: CrewStanding; guestFor: string; message: string }

/** Which list: the directory, or one of its filters, Discover's "Crews near you", or the Super Admin's queues. */
export type CrewList = 'all' | 'mine' | 'saved' | 'remote' | 'near' | 'pending' | 'declined' | 'archived';
export type CrewDecision = 'approved' | 'declined' | 'archived' | 'restored';
export type GearAction = { action: 'remove' } | { action: 'sign_in' } | { action: 'sign_out'; outFor: string } | { action: 'edit'; item: string; notes: string };

/** The open roles a crew's card and page show, each with its Remote OK tick. */
export const openRolesOf = (c: Pick<CrewCard, 'openRoles' | 'remoteRoles'>): OpenRole[] =>
  c.openRoles.map((r) => ({ crewRole: r, remoteOk: c.remoteRoles.includes(r) }));
/** Whether a crew works from anywhere: Remote, or a Remote crew with no home base. */
export const isRemoteCrew = (c: Pick<CrewCard, 'workMode'>) => c.workMode === 'remote';
/** Whether the reader runs this crew: its Producer or a Co-lead (the data service also lets the Super Admin). */
export const leadsCrew = (r: MyCrewRole | null | undefined) => Boolean(r && (r.crewRole === 'producer' || r.standing === 'co_lead'));

/** The 14 days of a crew's calendar from a day ("YYYY-MM-DD"), in order. */
export function fourteenDays(from: string): string[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  return Array.from({ length: 14 }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
}
export const todayIso = () => new Date().toISOString().slice(0, 10);
