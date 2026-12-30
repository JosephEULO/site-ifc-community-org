/**
 * Projects & Challenges (the team and asking to join), casting calls, the Job board, applications and saved listings on
 * the Cloudflare data service (piece 6 of App-Switch-Map.md), plus a project page's About. The data service follows the
 * rules in 20261113130000_community_features_two.sql, 20261116200000_casting_calls_module.sql and
 * 20261116210000_job_board_module.sql, tier words included; these only shape rows, as supabaseCollab.ts does.
 * cloudflareCollab.ts re-exports these for collab/index.ts.
 */
import type { Viewer } from '../types';
import type { WriteResult } from '../profile/schema';
import { pictureSrc } from '../api/supabaseApi';
import { call, type DataError } from '../api/cloudflareClient';
import { checkAbout, HAS_PICTURE_OVER_BANNER } from '../about';
import { GUIDE_PROFILE_ID } from '../guide/types';
import type * as Mock from './mockCollab';
import { applicationProblems, castingProblems, jobProblems } from './mockCollab';
import { listingKey, type Application, type CastingCall, type CastingRole, type Job, type JoinRequest, type MemberCard, type MyApplication, type TeamMember } from './types';
import { callRoles } from './opportunities';

const fail = <T,>(e: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e.errors });
const uid = (v: Viewer) => v.member?.id ?? null;
const enc = (s: string) => encodeURIComponent(s);
type Answer<T> = { ok: true; value: T } | { ok: false; error: DataError };
const done = (r: Answer<unknown>): WriteResult<true> => (r.ok ? { ok: true, value: true } : fail(r.error));
const value = <T,>(r: Answer<T>): WriteResult<T> => (r.ok ? { ok: true, value: r.value } : fail(r.error));
/** Reads the screens treat as "nothing yet" when they fail, as the Supabase reads did. */
async function quiet<T>(path: string, empty: T): Promise<T> {
  const r = await call<T>(path);
  return r.ok && r.value != null ? r.value : empty;
}
const target = (t: { castingCallId: string } | { jobId: string }) => ({ call: 'castingCallId' in t ? t.castingCallId : null, job: 'jobId' in t ? t.jobId : null });

// The rows carry supabaseCollab.ts's CARD columns (id, handle, display_name, avatar), so cards come out the same.
interface CardRow { id: string; handle: string; display_name?: string; displayName?: string; avatar: { url?: string; path?: string } | null; is_ai?: boolean; ai_tag?: boolean; is_demo?: boolean }
const toCard = (r: CardRow | null | undefined): MemberCard | null => {
  if (!r) return null;
  const name = r.display_name ?? r.displayName ?? '';
  const isAi = r.is_ai ?? r.id === GUIDE_PROFILE_ID;
  return { id: r.id, handle: r.handle, displayName: name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: name, src: pictureSrc(r.avatar) }, ...(isAi ? { isAi: true, ...(r.ai_tag === false ? { aiTagOff: true } : {}) } : {}), ...(r.is_demo ? { isDemo: true } : {}) };
};

// Projects & Challenges ----------------------------------------------------------------------------------------

interface TeamAnswer {
  project: { owner_id: string | null; status: string } | null;
  team: { role: string; joined_at: string; member: CardRow | null; name?: string }[];
  requests: { id: string; role: string; message: string; status: JoinRequest['status']; created_at: string; requester: CardRow }[];
}

export const getProjectDetail: typeof Mock.getProjectDetail = async (claimed, projectId) => {
  const me = uid(claimed);
  const { project, team, requests } = await quiet<TeamAnswer>(`/projects/${enc(projectId)}/team`, { project: null, team: [], requests: [] });
  const members: TeamMember[] = team.filter((t) => t.member).map((t) => ({ member: toCard(t.member!)!, role: t.role, joinedAt: t.joined_at }));
  // A deleted member's credit: the name only (member: null), never a card or a link.
  const formerCredits = team.filter((t) => !t.member && t.name).map((t) => ({ name: t.name!, role: t.role }));
  const reqs: JoinRequest[] = requests.map((r) => ({ id: r.id, projectId, requester: toCard(r.requester)!, role: r.role, message: r.message, status: r.status, createdAt: r.created_at }));
  const isOwner = Boolean(me) && (project?.owner_id === me || claimed.member?.platformRole === 'super_admin');
  const isOnTeam = Boolean(me) && (project?.owner_id === me || members.some((t) => t.member.id === me));
  const pending = reqs.some((r) => r.requester.id === me && r.status === 'pending');
  const reason = !me ? 'Sign in to ask to join.' : !project || project.status === 'closed' ? 'This project isn’t taking people right now.' : pending ? 'You asked to join. The owner will answer.' : null;
  return { team: members, ...(formerCredits.length ? { formerCredits } : {}), requests: reqs, isOwner, isOnTeam, canAskToJoin: !isOnTeam && !reason, joinBlockedReason: isOnTeam ? null : reason };
};
export const requestToJoin: typeof Mock.requestToJoin = async (_claimed, projectId, role, message) =>
  value(await call<string>(`/projects/${enc(projectId)}/join-requests`, { body: { role, message } }));
export const answerJoinRequest: typeof Mock.answerJoinRequest = async (_claimed, requestId, accept) =>
  done(await call(`/join-requests/${enc(requestId)}/answer`, { body: { accept } }));
export const withdrawJoinRequest: typeof Mock.withdrawJoinRequest = async (_claimed, requestId) =>
  done(await call(`/join-requests/${enc(requestId)}/withdraw`, { body: {} }));
export const leaveProject: typeof Mock.leaveProject = async (_claimed, projectId, memberId) =>
  done(await call(`/projects/${enc(projectId)}/leave`, { body: { member: memberId } }));

// A project page's About (cloudflareApi.ts setPageAbout and setPageShowAvatar hand projects over to these) -------------

export async function setProjectAbout(projectId: string, about: string): Promise<WriteResult<string>> {
  const checked = checkAbout('project', about);
  if (!checked.ok) return checked;
  const r = await call<{ description: string }>(`/projects/${enc(projectId)}/about`, { body: { text: checked.value } });
  return r.ok ? { ok: true, value: r.value.description } : fail(r.error);
}

/** Projects draw no picture over their banner, so this refuses with the app's words, as setPageShowAvatar does. */
export async function setProjectShowAvatar(projectId: string, on: boolean): Promise<WriteResult<boolean>> {
  if (!HAS_PICTURE_OVER_BANNER.project) return fail('This page has no picture over its banner.');
  const r = await call<{ show_avatar: boolean }>(`/projects/${enc(projectId)}/show-avatar`, { body: { on } });
  return r.ok ? { ok: true, value: r.value.show_avatar } : fail(r.error);
}

// Casting calls, the Job board and applications -------------------------------------------------------------------

/** The tier checks run in the data service, which answers with the tier needed; the screens offer each action to members. */
export const postingAccess: typeof Mock.postingAccess = (claimed) => {
  const m = Boolean(claimed.member);
  return { canPostCasting: m, canApplyCasting: m, canPostJob: m, canApplyJob: m, canShareRoughCut: m, canSubmitScreening: m };
};

interface CallRow {
  id: string; project_id: string | null; title: string; role_name: string; description: string; paid: boolean; pay: string; shoot_dates: string; location: string; remote: boolean;
  apply_by: string | null; status: CastingCall['status']; created_at: string; poster: CardRow | null;
  roles: CastingRole[] | null; union_status: CastingCall['unionStatus']; production_type: CastingCall['productionType']; audition: CastingCall['audition']; audition_notes: string | null; featured_at: string | null; archived_at?: string | null;
}
const toCall = (r: CallRow): CastingCall => {
  const base = { id: r.id, projectId: r.project_id, title: r.title, roleName: r.role_name, description: r.description, paid: r.paid, pay: r.pay, shootDates: r.shoot_dates, location: r.location, remote: r.remote, applyBy: r.apply_by, status: r.status, postedBy: toCard(r.poster), createdAt: r.created_at };
  return { ...base, roles: callRoles({ roles: r.roles ?? [], roleName: r.role_name }), unionStatus: r.union_status, productionType: r.production_type, audition: r.audition, auditionNotes: r.audition_notes ?? '', featured: Boolean(r.featured_at), ...(r.archived_at ? { archived: true } : {}) };
};

export const listCastingCalls: typeof Mock.listCastingCalls = async (_claimed, opts = {}) => {
  const q = new URLSearchParams();
  if (opts.includeClosed) q.set('closed', '1');
  if (opts.projectId) q.set('project', opts.projectId);
  const qs = q.toString();
  return (await quiet<CallRow[]>(`/casting-calls${qs ? `?${qs}` : ''}`, [])).map(toCall);
};
export const getCastingCall: typeof Mock.getCastingCall = async (_claimed, callId) => {
  const row = await quiet<CallRow | null>(`/casting-calls/${enc(callId)}`, null);
  return row ? toCall(row) : null;
};
export const saveCastingCall: typeof Mock.saveCastingCall = async (_claimed, callId, input) => {
  const errors = castingProblems(input);
  if (errors.length) return { ok: false, errors };
  return value(await call<string>('/casting-calls/save', { body: { call: callId, d: input } }));
};

interface JobRow {
  id: string; title: string; kind: Job['kind']; department: string; rate: string; dates: string; location: string; remote: boolean; description: string;
  apply_by: string | null; status: Job['status']; created_at: string; poster: CardRow | null;
  positions: number | null; experience: Job['experience']; pay_type: Job['payType']; union_status: Job['unionStatus']; featured_at: string | null; archived_at?: string | null;
  /** Images on jobs: stored paths in the 'post-images' bucket, in order (empty when none or the switch is off). */
  images?: string[] | null;
}
const toJob = (r: JobRow): Job => ({
  id: r.id, title: r.title, kind: r.kind, department: r.department, rate: r.rate, dates: r.dates, location: r.location, remote: r.remote, description: r.description,
  applyBy: r.apply_by, status: r.status, postedBy: toCard(r.poster), createdAt: r.created_at,
  positions: r.positions ?? 1, experience: r.experience, payType: r.pay_type, unionStatus: r.union_status, featured: Boolean(r.featured_at), ...(r.archived_at ? { archived: true } : {}),
  images: Array.isArray(r.images) ? r.images.filter((p): p is string => typeof p === 'string' && p.length > 0) : [],
});

export const listJobs: typeof Mock.listJobs = async (_claimed, opts = {}) => (await quiet<JobRow[]>(`/jobs${opts.includeClosed ? '?closed=1' : ''}`, [])).map(toJob);
export const getJob: typeof Mock.getJob = async (_claimed, jobId) => {
  const row = await quiet<JobRow | null>(`/jobs/${enc(jobId)}`, null);
  return row ? toJob(row) : null;
};
export const saveJob: typeof Mock.saveJob = async (_claimed, jobId, input) => {
  const errors = jobProblems(input);
  if (errors.length) return { ok: false, errors };
  // d.images is the full ordered list; leaving it out keeps the job's images as they are.
  return value(await call<string>('/jobs/save', { body: { job: jobId, d: input } }));
};

export const apply: typeof Mock.apply = async (_claimed, input) => {
  const errors = applicationProblems(input.castingCallId ? 'casting' : 'job', input.message, input.link);
  if (errors.length) return { ok: false, errors };
  return value(await call<string>('/applications', { body: { call: input.castingCallId ?? null, job: input.jobId ?? null, message: input.message, link: input.link || null, role: input.roleId ?? null,
    // ifc auditions: the self-tape confirmations, only when the apply dialog asked for them.
    ...(input.slated !== undefined ? { slated: input.slated } : {}), ...(input.adult !== undefined ? { adult: input.adult } : {}),
    ...(input.agreedRules !== undefined ? { agreedRules: input.agreedRules } : {}),
    // self_tape_upload (CAST-001): no link, the video comes after, through the module.
    ...(input.tapeUpload ? { tapeUpload: true } : {}) } }));
};

interface ApplicationRow { id: string; casting_call_id: string | null; job_id: string | null; message: string; link: string | null; status: Application['status']; created_at: string; role_key: string | null; applicant: CardRow }
export const listApplications: typeof Mock.listApplications = async (_claimed, t) => {
  const path = t.castingCallId ? `/applications?call=${enc(t.castingCallId)}` : `/applications?job=${enc(t.jobId ?? '')}`;
  return (await quiet<ApplicationRow[]>(path, []))
    .map((a) => ({ id: a.id, castingCallId: a.casting_call_id, jobId: a.job_id, applicant: toCard(a.applicant)!, message: a.message, link: a.link, status: a.status, createdAt: a.created_at, roleId: a.role_key }));
};
export const setApplicationStatus: typeof Mock.setApplicationStatus = async (_claimed, applicationId, status) =>
  done(await call(`/applications/${enc(applicationId)}/status`, { body: { status } }));

/** Staff pick listings for the Spotlight; the data service checks who may (moderators and the Super Admin) and logs it. */
export const setListingFeatured: typeof Mock.setListingFeatured = async (_claimed, t, featured) =>
  done(await call('/listings/featured', { body: { ...target(t), featured } }));

/** Listing archive module: the owner or the Super Admin deletes a casting call or job for good (the data service checks
 *  who may, and takes its applications and saved copies with it). */
export const deleteListing: typeof Mock.deleteListing = async (_claimed, t) =>
  done(await call('castingCallId' in t ? `/casting-calls/${enc(t.castingCallId)}/delete` : `/jobs/${enc(t.jobId)}/delete`, { body: {} }));
export const listSavedListings: typeof Mock.listSavedListings = async (claimed) => {
  if (!uid(claimed)) return [];
  return (await quiet<{ casting_call_id: string | null; job_id: string | null }[]>('/saved-listings', []))
    .map((r) => (r.casting_call_id ? listingKey({ castingCallId: r.casting_call_id }) : listingKey({ jobId: r.job_id! })));
};
export const toggleSavedListing: typeof Mock.toggleSavedListing = async (_claimed, t) =>
  value(await call<boolean>('/saved-listings/toggle', { body: target(t) }));

export const listMyApplications: typeof Mock.listMyApplications = async (claimed) => {
  if (!uid(claimed)) return [];
  type Row = { id: string; status: Application['status']; created_at: string; role_key: string | null; call: { id: string; title: string; role_name: string; roles: CastingRole[] | null } | null; job: { id: string; title: string } | null };
  return (await quiet<Row[]>('/applications/mine', [])).flatMap((a): MyApplication[] => {
    if (a.call) {
      const role = callRoles({ roles: a.call.roles ?? [], roleName: a.call.role_name }).find((r) => r.id === a.role_key) ?? null;
      return [{ id: a.id, kind: 'casting', listingId: a.call.id, title: a.call.title, roleName: role?.name ?? null, status: a.status, createdAt: a.created_at }];
    }
    return a.job ? [{ id: a.id, kind: 'job', listingId: a.job.id, title: a.job.title, roleName: null, status: a.status, createdAt: a.created_at }] : [];
  });
};

export const listMyPostings: typeof Mock.listMyPostings = async (claimed) => {
  if (!uid(claimed)) return { calls: [], jobs: [], applicants: {} };
  const r = await quiet<{ calls: CallRow[]; jobs: JobRow[]; applicants: Record<string, number> }>('/my-postings', { calls: [], jobs: [], applicants: {} });
  return { calls: r.calls.map(toCall), jobs: r.jobs.map(toJob), applicants: r.applicants ?? {} };
};
