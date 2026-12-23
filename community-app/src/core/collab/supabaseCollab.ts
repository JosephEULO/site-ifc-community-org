/**
 * Community features II (milestone 9) on the real backend. Row-level security and the database functions in
 * supabase/migrations/20261113130000_community_features_two.sql do every check; these functions only shape rows
 * for the screens, the same as their demo twins in ./mockCollab.ts.
 */
import type { PostgrestError } from '@supabase/supabase-js';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { supabase } from '../api/supabaseClient';
import { adminStore } from '../api/adminStore';
import { findMentionCandidates, pictureSrc } from '../api/supabaseApi';
import { GUIDE_PROFILE_ID } from '../guide/types';
import type * as Mock from './mockCollab';
import { applicationProblems, castingProblems, cleanInsightConfig, customCategoryKey, filmProblems, insightProblems, jobProblems } from './mockCollab';
import { listingKey, type Application, type CastingCall, type CastingRole, type MyApplication, type ChatReportItem, type Conversation, type Film, type FilmFeedback, type FilmVersion, type InsightConfig, type InsightNote, type Job, type JoinRequest, type LoungeMessage, type MemberCard, type RecipientCard, type TeamMember } from './types';
import { callRoles } from './opportunities';

export { applicationProblems, castingProblems, cleanInsightConfig, customCategoryKey, filmProblems, insightProblems, jobProblems };

const fail = <T,>(e: PostgrestError | string | null | undefined): WriteResult<T> =>
  ({ ok: false, errors: [typeof e === 'string' ? e : e?.message ?? 'That didn’t work. Try again.'] });
const db = () => supabase();
const uid = (v: Viewer) => v.member?.id ?? null;
async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<WriteResult<T>> {
  const { data, error } = await db().rpc(name, args);
  return error ? fail<T>(error) : { ok: true, value: data as T };
}
const done = (r: WriteResult<unknown>): WriteResult<true> => (r.ok ? { ok: true, value: true } : r);

interface CardRow { id: string; handle: string; display_name?: string; displayName?: string; avatar: { url?: string; path?: string } | null; is_ai?: boolean; isAi?: boolean; ai_tag?: boolean; aiTag?: boolean; is_demo?: boolean; isDemo?: boolean }
const CARD = 'id, handle, display_name, avatar';
const toCard = (r: CardRow | null | undefined): MemberCard | null => {
  if (!r) return null;
  const name = r.display_name ?? r.displayName ?? '';
  // my_conversations() says isAi (custom guides); other rows carry is_ai; the default guide's id is fixed.
  const isAi = r.is_ai ?? r.isAi ?? r.id === GUIDE_PROFILE_ID;
  return { id: r.id, handle: r.handle, displayName: name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: name, src: pictureSrc(r.avatar) }, ...(isAi ? { isAi: true, ...((r.ai_tag ?? r.aiTag) === false ? { aiTagOff: true } : {}) } : {}), ...((r.is_demo ?? r.isDemo) ? { isDemo: true } : {}) };
};
const DELETED: MemberCard = { id: '', handle: '', displayName: 'Deleted member', avatar: { from: '#2a2118', to: '#0b0b0d', alt: '' } };

// Direct messages ---------------------------------------------------------------------------------------------

// The Messages switch turns messaging off everywhere: the dock tab, the top-bar panel and Message buttons (code check H5).
export const messageAccess: typeof Mock.messageAccess = (claimed) => ({ canUse: Boolean(uid(claimed)) && adminStore.isModuleOn('messages') });

export const canMessage: typeof Mock.canMessage = async (_claimed, memberId) => {
  const { data } = await db().rpc('can_message_member', { member: memberId });
  return Boolean(data);
};

/**
 * The New message box's search on Supabase (rollback only; no new Supabase changes): @ suggestions, kept to people
 * can_message_member lets you write to.
 */
export const findMessageRecipients: typeof Mock.findMessageRecipients = async (claimed, query) => {
  const q = query.trim().replace(/^@+/, '').trim();
  if (!uid(claimed) || !q) return [];
  const found = (await findMentionCandidates(claimed, q)).filter((m) => m.id !== uid(claimed) && !m.isAi && !m.deletedAt).slice(0, 12);
  const allowed = await Promise.all(found.map((m) => (m.isDemo ? Promise.resolve(true) : canMessage(claimed, m.id))));
  // Supabase keeps its earlier search (only people who take messages from you): no new Supabase work (Joey, 2026-11-27).
  return found.filter((_, i) => allowed[i]).slice(0, 8)
    .map((m): RecipientCard => ({ id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar, ...(m.isDemo ? { isDemo: true } : {}), canMessage: true }));
};

interface ConversationRow { conversation_id: string; member: CardRow; last_body: string | null; last_sender: string | null; last_message_at: string; unread: number; archived: boolean; can_reply: boolean }
const toConversation = (r: ConversationRow, me: string | null): Conversation => ({
  id: r.conversation_id, member: toCard(r.member)!, lastBody: r.last_body, lastFromMe: r.last_sender === me, lastMessageAt: r.last_message_at,
  unread: Number(r.unread), archived: r.archived, canReply: r.can_reply,
});

export const listConversations: typeof Mock.listConversations = async (claimed, includeArchived = false) => {
  if (!uid(claimed)) return [];
  const { data } = await db().rpc('my_conversations', { include_archived: includeArchived });
  return ((data ?? []) as ConversationRow[]).map((r) => toConversation(r, uid(claimed)));
};

export const unreadMessageCount: typeof Mock.unreadMessageCount = async (claimed) => (await listConversations(claimed)).reduce((n, c) => n + c.unread, 0);

export const getConversation: typeof Mock.getConversation = async (claimed, id) => {
  const all = await listConversations(claimed, true);
  const conversation = all.find((c) => c.id === id);
  if (!conversation) return null;
  const { data } = await db().from('direct_messages').select('id, sender_id, body, created_at').eq('conversation_id', id).order('created_at').limit(500);
  return { conversation, messages: ((data ?? []) as { id: string; sender_id: string | null; body: string; created_at: string }[]).map((m) => ({ id: m.id, senderId: m.sender_id, body: m.body, createdAt: m.created_at })) };
};

export const conversationWith: typeof Mock.conversationWith = async (claimed, memberId) =>
  (await listConversations(claimed, true)).find((c) => c.member.id === memberId)?.id ?? null;

// Photos and reactions aren't on Supabase: no new Supabase work while the community moves to Cloudflare (Joey, 2026-11-27).
export const sendMessage: typeof Mock.sendMessage = async (_claimed, memberId, body, image) => (image ? fail<string>('Photos in messages aren’t available here.') : rpc<string>('send_direct_message', { member: memberId, body }));
export const sendCallMessage: typeof Mock.sendCallMessage = async () => fail<string>('Voice and video messages aren’t available here.');
export const reactToMessage: typeof Mock.reactToMessage = async () => fail<true>('Reactions aren’t available here.');
export const markConversationRead: typeof Mock.markConversationRead = async (_claimed, id) => { await db().rpc('mark_conversation_read', { conversation: id }); };
export const archiveConversation: typeof Mock.archiveConversation = async (_claimed, id, archived) => done(await rpc('archive_conversation', { conversation: id, archived }));
// Not on Supabase: no new Supabase changes while the community moves to Cloudflare (Joey, 2026-11-27).
export const deleteMessageForMe: typeof Mock.deleteMessageForMe = async () => fail('Deleting messages isn’t available here.');
export const deleteConversationForMe: typeof Mock.deleteConversationForMe = async () => fail('Deleting messages isn’t available here.');

export const blockedMembers: typeof Mock.blockedMembers = async (claimed) => {
  if (!uid(claimed)) return [];
  const { data } = await db().from('member_blocks').select(`blocked:profiles!member_blocks_blocked_id_fkey(${CARD})`);
  return ((data ?? []) as unknown as { blocked: CardRow }[]).map((r) => toCard(r.blocked)).filter((c): c is MemberCard => Boolean(c));
};
export const setBlocked: typeof Mock.setBlocked = async (_claimed, memberId, blocked) => done(await rpc('block_member', { member: memberId, blocked }));

// The Lounge chat -------------------------------------------------------------------------------------------------

export const listLounge: typeof Mock.listLounge = async (claimed) => {
  if (!uid(claimed)) return [];
  const { data } = await db().from('lounge_messages').select(`id, body, created_at, hidden_at, author:profiles!lounge_messages_author_id_fkey(${CARD})`).order('created_at', { ascending: false }).limit(100);
  // A message whose author can't be read is a demo person's while Demo content is off (deleted accounts take their
  // messages with them), so it isn't shown, as in the feed.
  return ((data ?? []) as unknown as { id: string; body: string; created_at: string; hidden_at: string | null; author: CardRow | null }[]).reverse()
    .filter((m) => m.author)
    .map((m): LoungeMessage => ({ id: m.id, author: toCard(m.author) ?? DELETED, body: m.body, createdAt: m.created_at, hidden: Boolean(m.hidden_at) }));
};
export const postLounge: typeof Mock.postLounge = (_claimed, body) => rpc<string>('post_lounge_message', { body });
export const hideLounge: typeof Mock.hideLounge = async (_claimed, id, hidden) => done(await rpc('hide_lounge_message', { message: id, hidden }));

export const reportMessage: typeof Mock.reportMessage = async (_claimed, input) =>
  done(await rpc('report_message', { lounge_message: input.loungeMessageId ?? null, direct_message: input.directMessageId ?? null, reason: input.reason, note: input.note ?? '' }));

export const chatReportQueue: typeof Mock.chatReportQueue = async () => {
  const { data, error } = await db().rpc('chat_report_queue');
  if (error) return [];
  return ((data ?? []) as (Omit<ChatReportItem, 'author'> & { author: CardRow | null })[]).map((i) => ({ ...i, author: toCard(i.author) }));
};
export const resolveChatReport: typeof Mock.resolveChatReport = (_claimed, item, action) =>
  rpc<number>('resolve_chat_report', { lounge_message: item.loungeMessageId, direct_message: item.directMessageId, action });

// Projects & Challenges ----------------------------------------------------------------------------------------

export const getProjectDetail: typeof Mock.getProjectDetail = async (claimed, projectId) => {
  const me = uid(claimed);
  const [{ data: project }, { data: team }, { data: requests }] = await Promise.all([
    db().from('projects').select('owner_id, status').eq('id', projectId).maybeSingle(),
    db().from('project_members').select(`role, joined_at, member:profiles!project_members_profile_id_fkey(${CARD})`).eq('project_id', projectId),
    db().from('project_requests').select(`id, role, message, status, created_at, requester:profiles!project_requests_requester_id_fkey(${CARD})`).eq('project_id', projectId).order('created_at', { ascending: false }),
  ]);
  const members: TeamMember[] = ((team ?? []) as unknown as { role: string; joined_at: string; member: CardRow }[]).map((t) => ({ member: toCard(t.member)!, role: t.role, joinedAt: t.joined_at }));
  const reqs: JoinRequest[] = ((requests ?? []) as unknown as { id: string; role: string; message: string; status: JoinRequest['status']; created_at: string; requester: CardRow }[])
    .map((r) => ({ id: r.id, projectId, requester: toCard(r.requester)!, role: r.role, message: r.message, status: r.status, createdAt: r.created_at }));
  const isOwner = Boolean(me) && (project?.owner_id === me || claimed.member?.platformRole === 'super_admin');
  const isOnTeam = Boolean(me) && (project?.owner_id === me || members.some((t) => t.member.id === me));
  const pending = reqs.some((r) => r.requester.id === me && r.status === 'pending');
  const reason = !me ? 'Sign in to ask to join.' : !project || project.status === 'closed' ? 'This project isn’t taking people right now.' : pending ? 'You asked to join. The owner will answer.' : null;
  return { team: members, requests: reqs, isOwner, isOnTeam, canAskToJoin: !isOnTeam && !reason, joinBlockedReason: isOnTeam ? null : reason };
};
export const requestToJoin: typeof Mock.requestToJoin = (_claimed, projectId, role, message) => rpc<string>('request_to_join', { project: projectId, role, message });
export const answerJoinRequest: typeof Mock.answerJoinRequest = async (_claimed, requestId, accept) => done(await rpc('answer_join_request', { request: requestId, accept }));
export const withdrawJoinRequest: typeof Mock.withdrawJoinRequest = async (_claimed, requestId) => done(await rpc('withdraw_join_request', { request: requestId }));
export const leaveProject: typeof Mock.leaveProject = async (_claimed, projectId, memberId) => done(await rpc('leave_project', { project: projectId, member: memberId }));

// Casting calls, the Job board and applications -------------------------------------------------------------------

/** The tier checks run in the database, which answers with the tier needed; the screens offer each action to members. */
export const postingAccess: typeof Mock.postingAccess = (claimed) => {
  const m = Boolean(claimed.member);
  return { canPostCasting: m, canApplyCasting: m, canPostJob: m, canApplyJob: m, canShareRoughCut: m, canSubmitScreening: m };
};

interface CallRow {
  id: string; project_id: string | null; title: string; role_name: string; description: string; paid: boolean; pay: string; shoot_dates: string; location: string; remote: boolean;
  apply_by: string | null; status: CastingCall['status']; created_at: string; poster: CardRow | null;
  // Casting Calls module (SQL file 20).
  roles: CastingRole[] | null; union_status: CastingCall['unionStatus']; production_type: CastingCall['productionType']; audition: CastingCall['audition']; audition_notes: string | null; featured_at: string | null;
}
const CALL = `id, project_id, title, role_name, description, paid, pay, shoot_dates, location, remote, apply_by, status, created_at, roles, union_status, production_type, audition, audition_notes, featured_at, poster:profiles!casting_calls_created_by_fkey(${CARD})`;
const toCall = (r: CallRow): CastingCall => {
  const base = { id: r.id, projectId: r.project_id, title: r.title, roleName: r.role_name, description: r.description, paid: r.paid, pay: r.pay, shootDates: r.shoot_dates, location: r.location, remote: r.remote, applyBy: r.apply_by, status: r.status, postedBy: toCard(r.poster), createdAt: r.created_at };
  return { ...base, roles: callRoles({ roles: r.roles ?? [], roleName: r.role_name }), unionStatus: r.union_status, productionType: r.production_type, audition: r.audition, auditionNotes: r.audition_notes ?? '', featured: Boolean(r.featured_at) };
};

export const listCastingCalls: typeof Mock.listCastingCalls = async (_claimed, opts = {}) => {
  let q = db().from('casting_calls').select(CALL).order('created_at', { ascending: false }).limit(100);
  if (!opts.includeClosed) q = q.eq('status', 'open');
  if (opts.projectId) q = q.eq('project_id', opts.projectId);
  const { data } = await q;
  return ((data ?? []) as unknown as CallRow[]).map(toCall);
};
export const getCastingCall: typeof Mock.getCastingCall = async (_claimed, id) => {
  const { data } = await db().from('casting_calls').select(CALL).eq('id', id).maybeSingle();
  return data ? toCall(data as unknown as CallRow) : null;
};
export const saveCastingCall: typeof Mock.saveCastingCall = async (_claimed, id, input) => {
  const errors = castingProblems(input);
  if (errors.length) return { ok: false, errors };
  return rpc<string>('save_casting_call', { call: id, d: input });
};

interface JobRow {
  id: string; title: string; kind: Job['kind']; department: string; rate: string; dates: string; location: string; remote: boolean; description: string;
  apply_by: string | null; status: Job['status']; created_at: string; poster: CardRow | null;
  // Job Board module (SQL file 21).
  positions: number | null; experience: Job['experience']; pay_type: Job['payType']; union_status: Job['unionStatus']; featured_at: string | null;
}
const JOB = `id, title, kind, department, rate, dates, location, remote, description, apply_by, status, created_at, positions, experience, pay_type, union_status, featured_at, poster:profiles!jobs_created_by_fkey(${CARD})`;
const toJob = (r: JobRow): Job => ({
  id: r.id, title: r.title, kind: r.kind, department: r.department, rate: r.rate, dates: r.dates, location: r.location, remote: r.remote, description: r.description,
  applyBy: r.apply_by, status: r.status, postedBy: toCard(r.poster), createdAt: r.created_at,
  positions: r.positions ?? 1, experience: r.experience, payType: r.pay_type, unionStatus: r.union_status, featured: Boolean(r.featured_at),
  // Images on jobs are built on the Cloudflare data service only (no new Supabase changes while the community moves).
  images: [],
});

export const listJobs: typeof Mock.listJobs = async (_claimed, opts = {}) => {
  let q = db().from('jobs').select(JOB).order('created_at', { ascending: false }).limit(100);
  if (!opts.includeClosed) q = q.eq('status', 'open');
  const { data } = await q;
  return ((data ?? []) as unknown as JobRow[]).map(toJob);
};
export const getJob: typeof Mock.getJob = async (_claimed, id) => {
  const { data } = await db().from('jobs').select(JOB).eq('id', id).maybeSingle();
  return data ? toJob(data as unknown as JobRow) : null;
};
export const saveJob: typeof Mock.saveJob = async (_claimed, id, input) => {
  const errors = jobProblems(input);
  if (errors.length) return { ok: false, errors };
  // Images on jobs are on the Cloudflare data service only: the database has no column for them.
  const { images, ...d } = input;
  if (images?.length) return { ok: false, errors: ['Job images aren’t available here yet.'] };
  return rpc<string>('save_job', { job: id, d });
};

export const apply: typeof Mock.apply = async (_claimed, input) => {
  const errors = applicationProblems(input.castingCallId ? 'casting' : 'job', input.message, input.link);
  if (errors.length) return { ok: false, errors };
  return rpc<string>('apply', { call: input.castingCallId ?? null, job: input.jobId ?? null, message: input.message, link: input.link || null, role: input.roleId ?? null });
};
export const listApplications: typeof Mock.listApplications = async (_claimed, target) => {
  let q = db().from('applications').select(`id, casting_call_id, job_id, message, link, status, created_at, role_key, applicant:profiles!applications_applicant_id_fkey(${CARD})`).order('created_at');
  q = target.castingCallId ? q.eq('casting_call_id', target.castingCallId) : q.eq('job_id', target.jobId!);
  const { data } = await q;
  return ((data ?? []) as unknown as { id: string; casting_call_id: string | null; job_id: string | null; message: string; link: string | null; status: Application['status']; created_at: string; role_key: string | null; applicant: CardRow }[])
    .map((a) => ({ id: a.id, castingCallId: a.casting_call_id, jobId: a.job_id, applicant: toCard(a.applicant)!, message: a.message, link: a.link, status: a.status, createdAt: a.created_at, roleId: a.role_key }));
};

/** Staff pick listings for the Spotlight; the database checks who may (moderators and the Super Admin) and logs it. */
export const setListingFeatured: typeof Mock.setListingFeatured = async (_claimed, target, featured) =>
  done(await rpc('set_listing_featured', { call: 'castingCallId' in target ? target.castingCallId : null, job: 'jobId' in target ? target.jobId : null, featured }));

/** Deleting listings is built on the Cloudflare data service only (no new Supabase changes while the community moves). */
export const deleteListing: typeof Mock.deleteListing = async () => ({ ok: false, errors: ['Deleting listings isn’t available here yet.'] });
export const listSavedListings: typeof Mock.listSavedListings = async (claimed) => {
  if (!uid(claimed)) return [];
  const { data } = await db().from('saved_listings').select('casting_call_id, job_id');
  return ((data ?? []) as { casting_call_id: string | null; job_id: string | null }[]).map((r) => (r.casting_call_id ? listingKey({ castingCallId: r.casting_call_id }) : listingKey({ jobId: r.job_id! })));
};
export const toggleSavedListing: typeof Mock.toggleSavedListing = async (_claimed, target) =>
  rpc<boolean>('toggle_saved_listing', { call: 'castingCallId' in target ? target.castingCallId : null, job: 'jobId' in target ? target.jobId : null });

export const listMyApplications: typeof Mock.listMyApplications = async (claimed) => {
  const me = uid(claimed);
  if (!me) return [];
  const { data } = await db().from('applications').select('id, status, created_at, role_key, call:casting_calls(id, title, role_name, roles), job:jobs(id, title)')
    .eq('applicant_id', me).order('created_at', { ascending: false }).limit(200);
  type Row = { id: string; status: Application['status']; created_at: string; role_key: string | null; call: { id: string; title: string; role_name: string; roles: CastingRole[] | null } | null; job: { id: string; title: string } | null };
  return ((data ?? []) as unknown as Row[]).flatMap((a): MyApplication[] => {
    if (a.call) {
      const role = callRoles({ roles: a.call.roles ?? [], roleName: a.call.role_name }).find((r) => r.id === a.role_key) ?? null;
      return [{ id: a.id, kind: 'casting', listingId: a.call.id, title: a.call.title, roleName: role?.name ?? null, status: a.status, createdAt: a.created_at }];
    }
    return a.job ? [{ id: a.id, kind: 'job', listingId: a.job.id, title: a.job.title, roleName: null, status: a.status, createdAt: a.created_at }] : [];
  });
};

export const listMyPostings: typeof Mock.listMyPostings = async (claimed) => {
  const me = uid(claimed);
  if (!me) return { calls: [], jobs: [], applicants: {} };
  const [calls, jobs] = await Promise.all([
    db().from('casting_calls').select(CALL).eq('created_by', me).order('created_at', { ascending: false }).limit(100),
    db().from('jobs').select(JOB).eq('created_by', me).order('created_at', { ascending: false }).limit(100),
  ]);
  const callRows = ((calls.data ?? []) as unknown as CallRow[]).map(toCall);
  const jobRows = ((jobs.data ?? []) as unknown as JobRow[]).map(toJob);
  const applicants: Record<string, number> = {};
  const ids = { calls: callRows.map((c) => c.id), jobs: jobRows.map((j) => j.id) };
  if (ids.calls.length || ids.jobs.length) {
    // Row-level security lets a poster read the applications to their own listings.
    const filters = [ids.calls.length ? `casting_call_id.in.(${ids.calls.join(',')})` : '', ids.jobs.length ? `job_id.in.(${ids.jobs.join(',')})` : ''].filter(Boolean).join(',');
    const { data } = await db().from('applications').select('casting_call_id, job_id').neq('status', 'withdrawn').or(filters);
    for (const a of (data ?? []) as { casting_call_id: string | null; job_id: string | null }[]) {
      const key = a.casting_call_id ?? a.job_id;
      if (key) applicants[key] = (applicants[key] ?? 0) + 1;
    }
  }
  return { calls: callRows, jobs: jobRows, applicants };
};
export const setApplicationStatus: typeof Mock.setApplicationStatus = async (_claimed, applicationId, status) => done(await rpc('set_application_status', { application: applicationId, status }));

// Rough Cuts and the Screening room ---------------------------------------------------------------------------

interface FilmRow {
  id: string; kind: Film['kind']; title: string; logline: string; video_url: string; runtime_minutes: number | null; credits: string; feedback_wanted: string;
  audience: Film['audience']; challenge_id: string | null; status: Film['status']; review_note: string | null; created_at: string; listed_at: string | null;
  owner: CardRow | null; awards: { id: string; title: string }[]; insight?: boolean;
}
const FILM = `id, kind, title, logline, video_url, runtime_minutes, credits, feedback_wanted, audience, challenge_id, status, review_note, created_at, listed_at, insight, owner:profiles!films_owner_id_fkey(${CARD}), awards:film_awards(id, title)`;
async function withVotes(rows: FilmRow[]): Promise<Film[]> {
  if (!rows.length) return [];
  const { data } = await db().rpc('film_vote_counts', { films: rows.map((r) => r.id) });
  const votes = new Map(((data ?? []) as { film_id: string; votes: number; mine: boolean }[]).map((v) => [v.film_id, v]));
  return rows.map((r) => ({
    id: r.id, kind: r.kind, owner: toCard(r.owner) ?? DELETED, title: r.title, logline: r.logline, videoUrl: r.video_url, runtimeMinutes: r.runtime_minutes, credits: r.credits,
    feedbackWanted: r.feedback_wanted, audience: r.audience, challengeId: r.challenge_id, status: r.status, reviewNote: r.review_note, createdAt: r.created_at, listedAt: r.listed_at,
    votes: Number(votes.get(r.id)?.votes ?? 0), votedByMe: Boolean(votes.get(r.id)?.mine), awards: r.awards ?? [],
    ...(r.insight ? { insight: true } : {}),
  }));
}

export const listFilms: typeof Mock.listFilms = async (_claimed, kind) => {
  const { data } = await db().from('films').select(FILM).eq('kind', kind).neq('status', 'withdrawn').order('created_at', { ascending: false }).limit(100);
  return withVotes((data ?? []) as unknown as FilmRow[]);
};
export const getFilm: typeof Mock.getFilm = async (_claimed, id) => {
  const { data } = await db().from('films').select(FILM).eq('id', id).neq('status', 'withdrawn').maybeSingle();
  return data ? (await withVotes([data as unknown as FilmRow]))[0]! : null;
};
export const challengeEntries: typeof Mock.challengeEntries = async (_claimed, challengeId) => {
  const { data } = await db().from('films').select(FILM).eq('challenge_id', challengeId).eq('status', 'listed').order('listed_at', { ascending: false });
  return withVotes((data ?? []) as unknown as FilmRow[]);
};
export const submitFilm: typeof Mock.submitFilm = async (_claimed, input) => {
  const errors = filmProblems(input);
  if (errors.length) return { ok: false, errors };
  return rpc<string>('submit_film', { d: input });
};
export const reviewFilm: typeof Mock.reviewFilm = async (_claimed, id, decision, note) => done(await rpc('review_film', { film: id, decision, note }));
export const withdrawFilm: typeof Mock.withdrawFilm = async (_claimed, id) => done(await rpc('withdraw_film', { film: id }));
/** The owner, community moderators and the Super Admin; update_film() checks again and logs a staff edit. */
export const updateFilm: typeof Mock.updateFilm = async (_claimed, id, input) => done(await rpc('update_film', { film: id, d: input }));

export const listFeedback: typeof Mock.listFeedback = async (_claimed, filmId) => {
  const { data } = await db().from('film_feedback').select(`id, body, at_seconds, created_at, hidden_at, author:profiles!film_feedback_author_id_fkey(${CARD})`).eq('film_id', filmId).order('created_at');
  return ((data ?? []) as unknown as { id: string; body: string; at_seconds: number | null; created_at: string; hidden_at: string | null; author: CardRow | null }[])
    .map((f): FilmFeedback => ({ id: f.id, author: toCard(f.author) ?? DELETED, body: f.body, atSeconds: f.at_seconds, createdAt: f.created_at, hidden: Boolean(f.hidden_at) }));
};
export const addFeedback: typeof Mock.addFeedback = (_claimed, filmId, body, atSeconds) => rpc<string>('add_film_feedback', { film: filmId, body, at_seconds: atSeconds });
export const hideFeedback: typeof Mock.hideFeedback = async (_claimed, id, hidden) => done(await rpc('hide_film_feedback', { feedback: id, hidden }));
export const voteForFilm: typeof Mock.voteForFilm = (_claimed, filmId, voted) => rpc<number>('vote_for_film', { film: filmId, voted });
export const giveAward: typeof Mock.giveAward = (_claimed, filmId, title) => rpc<string>('give_film_award', { film: filmId, title });
export const removeAward: typeof Mock.removeAward = async (_claimed, awardId) => done(await rpc('remove_film_award', { award: awardId }));

export const resetDemoCollab: typeof Mock.resetDemoCollab = () => {};

// Rough Cuts Insight: the database keeps notes private (each viewer reads only their own; the filmmaker reads all).

interface ConfigRow { id: string; revision: number; categories: InsightConfig['categories']; questions: InsightConfig['questions']; created_at: string }
interface VersionRow { id: string; label: string; video_url: string; runtime_seconds: number | null; is_current: boolean; created_at: string }
interface NoteRow {
  id: string; version_id: string; config_id: string; category_key: string; sentiment: InsightNote['sentiment']; rating: number | null; question_id: string | null;
  body: string; at_seconds: number | null; created_at: string; updated_at: string; hidden_at: string | null; viewer: CardRow | null;
}
const toConfig = (c: ConfigRow): InsightConfig => ({ id: c.id, revision: c.revision, categories: c.categories, questions: c.questions, createdAt: c.created_at });
const toVersion = (v: VersionRow): FilmVersion => ({ id: v.id, label: v.label, videoUrl: v.video_url, runtimeSeconds: v.runtime_seconds, current: v.is_current, createdAt: v.created_at });
const toNote = (n: NoteRow): InsightNote => ({
  id: n.id, versionId: n.version_id, configId: n.config_id, viewer: toCard(n.viewer) ?? DELETED, categoryKey: n.category_key, sentiment: n.sentiment,
  rating: n.rating, questionId: n.question_id, body: n.body, atSeconds: n.at_seconds, createdAt: n.created_at, updatedAt: n.updated_at, hidden: Boolean(n.hidden_at),
});
const NOTE = `id, version_id, config_id, category_key, sentiment, rating, question_id, body, at_seconds, created_at, updated_at, hidden_at, viewer:profiles!insight_notes_viewer_id_fkey(${CARD})`;

export const submitInsightFilm: typeof Mock.submitInsightFilm = async (_claimed, input) => {
  const errors = insightProblems(input);
  if (errors.length) return { ok: false, errors };
  return rpc<string>('submit_insight_film', { d: input });
};
export const getInsightFilm: typeof Mock.getInsightFilm = async (claimed, filmId) => {
  const { data: f } = await db().from('films').select('id, owner_id, status, insight, genre, film_format, stage, director, statement, feedback_opens_at, feedback_closes_at')
    .eq('id', filmId).neq('status', 'withdrawn').maybeSingle();
  if (!f || !f.insight) return null;
  const [{ data: versions }, { data: configs }, { data: open }] = await Promise.all([
    db().from('film_versions').select('id, label, video_url, runtime_seconds, is_current, created_at').eq('film_id', filmId).order('created_at'),
    db().from('insight_configs').select('id, revision, categories, questions, created_at').eq('film_id', filmId).order('revision'),
    db().rpc('insight_film_open', { film: filmId }),
  ]);
  const cfgs = ((configs ?? []) as ConfigRow[]).map(toConfig);
  if (!cfgs.length) return null;
  return {
    filmId, genre: f.genre, format: f.film_format, stage: f.stage, director: f.director, statement: f.statement, opensAt: f.feedback_opens_at, closesAt: f.feedback_closes_at,
    open: Boolean(open), isOwner: f.owner_id === uid(claimed), versions: ((versions ?? []) as VersionRow[]).map(toVersion), config: cfgs[cfgs.length - 1]!, configs: cfgs,
  };
};
export const listInsightNotes: typeof Mock.listInsightNotes = async (_claimed, filmId) => {
  const { data } = await db().from('insight_notes').select(NOTE).eq('film_id', filmId).order('at_seconds', { ascending: true, nullsFirst: true }).order('created_at');
  return ((data ?? []) as unknown as NoteRow[]).map(toNote);
};
export const markInsightViewed: typeof Mock.markInsightViewed = async (_claimed, filmId, versionId) => {
  await db().rpc('mark_insight_viewed', { film: filmId, version: versionId });
};
export const insightViewCounts: typeof Mock.insightViewCounts = async (_claimed, filmId) => {
  const { data, error } = await db().rpc('insight_view_counts', { film: filmId });
  return error ? null : (data as Record<string, number>);
};
export const saveInsightNote: typeof Mock.saveInsightNote = (_claimed, filmId, input) => rpc<string>('save_insight_note', { film: filmId, note: input });
export const deleteInsightNote: typeof Mock.deleteInsightNote = async (_claimed, noteId) => done(await rpc('delete_insight_note', { note: noteId }));
export const setInsightConfig: typeof Mock.setInsightConfig = (_claimed, filmId, categories, questions) => {
  const cfg = cleanInsightConfig(categories, questions);
  if (!cfg.ok) return Promise.resolve({ ok: false, errors: cfg.errors });
  return rpc<number>('set_insight_config', { film: filmId, categories, questions });
};
export const addFilmVersion: typeof Mock.addFilmVersion = (_claimed, filmId, label, url, minutes) => rpc<string>('add_film_version', { film: filmId, label, url, minutes });
export const moderateInsightNotes: typeof Mock.moderateInsightNotes = async (_claimed, filmId) => {
  const { data, error } = await db().rpc('moderate_insight_notes', { film: filmId });
  if (error) return fail(error);
  const rows = (data ?? []) as Omit<NoteRow, 'viewer'>[] & { viewer_id: string }[];
  // The cards come from profiles, which members may read anyway.
  const ids = [...new Set((rows as unknown as { viewer_id: string }[]).map((r) => r.viewer_id))];
  const { data: cards } = ids.length ? await db().from('profiles').select(CARD).in('id', ids) : { data: [] };
  const byId = new Map(((cards ?? []) as CardRow[]).map((c) => [c.id, c]));
  return { ok: true, value: (rows as unknown as (NoteRow & { viewer_id: string })[]).map((r) => toNote({ ...r, viewer: byId.get(r.viewer_id) ?? null })) };
};
export const hideInsightNote: typeof Mock.hideInsightNote = async (_claimed, noteId, hidden) => done(await rpc('hide_insight_note', { note: noteId, hidden }));
