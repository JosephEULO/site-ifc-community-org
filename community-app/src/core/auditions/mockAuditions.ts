/**
 * ifc auditions in the preview: the same rules as the data service (cloudflare/data/src/modules/auditions.js), kept in
 * this browser. Calls and applications themselves live in ../collab/mockCollab.ts.
 */
import { adminStore, type CommunityModuleId } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import { isSuperAdmin } from '../permissions';
import { demoApplicationInfo, demoCallInfo, demoMyApplicationIds, demoMyCastingApplications } from '../collab/mockCollab';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import {
  AUDITION_LIMITS, FAIR_PLAY_COMP, isTapeLink, stageOf, TAPE_LINK_PROBLEM, TAPE_SECONDS,
  type AuditionDetails, type MyAudition, type AuditionInput, type AuditionReview, type AuditionSwitches, type FairPlay, type MyCallback, type ReviewInput, type RoleExtras, type TapeConfirmations,
} from './types';

const KEY = 'ifc-demo-auditions-v1';
const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 80;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const len = (s: string) => [...s].length;

interface Extras { opensOn: string | null; rules: string; fairPlay: FairPlay | null; roles: Record<string, RoleExtras> }
interface Tape { slated: boolean; adult: boolean; agreedRules: boolean }
interface Review { stars: number; note: string; callbackAt: string | null }
interface State { extras: Record<string, Extras>; tapes: Record<string, Tape>; reviews: Record<string, Review> }

const blank = (): State => ({ extras: {}, tapes: {}, reviews: {} });
function load(): State {
  try { const raw = window.localStorage.getItem(KEY); if (raw) return { ...blank(), ...(JSON.parse(raw) as Partial<State>) }; } catch { /* fall through */ }
  return blank();
}
let state: State = load();
function save() { try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
export function resetDemoAuditions() { state = blank(); try { window.localStorage.removeItem(KEY); } catch { /* ignore */ } }

export function auditionSwitches(): AuditionSwitches {
  return {
    selfTapes: adminStore.isModuleOn('casting_self_tapes'), openWindow: adminStore.isModuleOn('casting_open_window'),
    rulesSides: adminStore.isModuleOn('casting_rules_sides'), fairPlay: adminStore.isModuleOn('casting_fair_play'),
    reviewRoom: adminStore.isModuleOn('casting_review_room'),
  };
}
const takes = (audition: string | null | undefined) => audition === 'self_tape' || audition === 'either';

export function getAudition(_claimed: Viewer, callId: string): Promise<AuditionDetails | null> {
  const call = demoCallInfo(callId);
  if (!call) return delay(null);
  const sw = auditionSwitches();
  const x = state.extras[callId];
  const roles: Record<string, RoleExtras> = {};
  for (const r of call.roleIds) {
    const s = x?.roles[r] ?? {};
    roles[r] = { ...(sw.selfTapes ? { tapeSeconds: (TAPE_SECONDS as readonly number[]).includes(s.tapeSeconds ?? 0) ? s.tapeSeconds : 30 } : {}), ...(sw.rulesSides ? { sides: s.sides ?? '' } : {}) };
  }
  return delay({
    switches: sw, takesTapes: sw.selfTapes && takes(call.audition), roles,
    ...(sw.openWindow ? { opensOn: x?.opensOn ?? null } : {}), ...(sw.rulesSides ? { rules: x?.rules ?? '' } : {}), ...(sw.fairPlay ? { fairPlay: x?.fairPlay ?? null } : {}),
  });
}

/** The problems in a poster's audition details (the same words as the data service). */
export function auditionProblems(input: AuditionInput, roleIds: string[], applyBy: string | null): string[] {
  const e: string[] = [];
  if (input.opensOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.opensOn)) e.push('Pick the day the open call opens.');
  else if (input.opensOn && applyBy && input.opensOn > applyBy) e.push('The open call has to open before it closes.');
  if (input.rules !== undefined && len(input.rules.trim()) > AUDITION_LIMITS.rules) e.push(`Keep the call rules to ${AUDITION_LIMITS.rules} characters.`);
  if (input.fairPlay) {
    if (input.fairPlay.comp.some((c) => !(FAIR_PLAY_COMP as readonly string[]).includes(c))) e.push('Pick how the role is paid from the list.');
    if ([input.fairPlay.rate, input.fairPlay.workCopy, input.fairPlay.credit].some((s) => len(s.trim()) > AUDITION_LIMITS.line)) e.push(`Keep each fair-play line to ${AUDITION_LIMITS.line} characters.`);
  }
  for (const [id, r] of Object.entries(input.roles ?? {})) {
    if (!roleIds.includes(id)) { e.push('One of those roles isn’t in this call.'); continue; }
    if (r.tapeSeconds !== undefined && !(TAPE_SECONDS as readonly number[]).includes(r.tapeSeconds)) e.push('Pick a tape length from the list.');
    if (r.sides !== undefined && len(r.sides.trim()) > AUDITION_LIMITS.sides) e.push(`Keep each role’s sides to ${AUDITION_LIMITS.sides} characters.`);
  }
  return e;
}

export function saveAudition(claimed: Viewer, callId: string, input: AuditionInput): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (!v.member) return fail('Sign in first.');
  const call = demoCallInfo(callId);
  if (!call || (call.postedById !== v.member.id && !isSuperAdmin(v))) return fail('That casting call isn’t yours to edit.');
  const sw = auditionSwitches();
  const e = auditionProblems(input, call.roleIds, call.applyBy);
  if (e.length) return fail(...e);
  const cur: Extras = state.extras[callId] ?? { opensOn: null, rules: '', fairPlay: null, roles: {} };
  const next: Extras = { ...cur, roles: { ...cur.roles } };
  if (sw.openWindow && input.opensOn !== undefined) next.opensOn = input.opensOn || null;
  if (sw.rulesSides && input.rules !== undefined) next.rules = input.rules.trim();
  if (sw.fairPlay && input.fairPlay !== undefined) next.fairPlay = input.fairPlay ? { ...input.fairPlay, comp: [...new Set(input.fairPlay.comp)], rate: input.fairPlay.rate.trim(), workCopy: input.fairPlay.workCopy.trim(), credit: input.fairPlay.credit.trim() } : null;
  for (const [id, r] of Object.entries(input.roles ?? {})) {
    const one = { ...(next.roles[id] ?? {}) };
    if (sw.selfTapes && r.tapeSeconds !== undefined) one.tapeSeconds = r.tapeSeconds;
    if (sw.rulesSides && r.sides !== undefined) one.sides = r.sides.trim();
    next.roles[id] = one;
  }
  state = { ...state, extras: { ...state.extras, [callId]: next } };
  save();
  return ok(true);
}

/** Applying to a casting call (mockCollab.apply): the refusal, or null, and a recorder for the confirmations. */
export function auditionApplyCheck(callId: string, audition: string | null | undefined, input: TapeConfirmations & { link: string }): { problem: string | null; record: (applicationId: string) => void; tapeLink?: boolean } {
  const sw = auditionSwitches();
  const x = state.extras[callId];
  const none = { problem: null, record: () => undefined };
  if (sw.openWindow && x?.opensOn && x.opensOn > today()) return { ...none, problem: `This open call opens on ${x.opensOn}.` };
  const tapes = sw.selfTapes && takes(audition);
  const rules = sw.rulesSides && Boolean(x?.rules.trim());
  if (tapes) {
    // self_tape_upload (CAST-001): while it is on, the tape may come after, as an upload.
    const uploadLater = !input.link && Boolean(input.tapeUpload) && adminStore.isModuleOn('self_tape_upload' as CommunityModuleId);
    if (!uploadLater && !isTapeLink(input.link)) return { ...none, problem: TAPE_LINK_PROBLEM };
    if (!input.slated) return { ...none, problem: 'Slate your name and the role at the start of your tape.' };
    if (!input.adult) return { ...none, problem: 'Auditions are for members 18 and over.' };
  }
  if (rules && !input.agreedRules) return { ...none, problem: 'Agree to this call’s rules to send your tape.' };
  if (!tapes && !rules) return none;
  return {
    problem: null, tapeLink: tapes,
    record: (applicationId) => { state = { ...state, tapes: { ...state.tapes, [applicationId]: { slated: tapes && Boolean(input.slated), adult: tapes && Boolean(input.adult), agreedRules: rules } } }; save(); },
  };
}

export function listReviews(claimed: Viewer, callId: string): Promise<AuditionReview[]> {
  const v = trusted(claimed);
  const call = demoCallInfo(callId);
  if (!v.member || !auditionSwitches().reviewRoom || !call || (call.postedById !== v.member.id && !isSuperAdmin(v))) return delay([]);
  return delay(call.applicationIds.filter((id) => state.reviews[id] || state.tapes[id]).map((id) => {
    const r = state.reviews[id]; const t = state.tapes[id];
    return { applicationId: id, stars: r?.stars ?? 0, note: r?.note ?? '', callbackAt: r?.callbackAt ?? null, slated: Boolean(t?.slated), adult: Boolean(t?.adult), agreedRules: Boolean(t?.agreedRules) };
  }));
}

export function saveReview(claimed: Viewer, applicationId: string, input: ReviewInput): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (!v.member) return fail('Sign in first.');
  if (!auditionSwitches().reviewRoom) return fail('The review room is switched off right now.');
  const a = demoApplicationInfo(applicationId);
  const call = a?.castingCallId ? demoCallInfo(a.castingCallId) : null;
  if (!a || !call || (call.postedById !== v.member.id && !isSuperAdmin(v))) return fail('That tape isn’t yours to review.');
  const e: string[] = [];
  if (input.stars !== undefined && (!Number.isInteger(input.stars) || input.stars < 0 || input.stars > 5)) e.push('Rate from 0 to 5 stars.');
  if (input.note !== undefined && len(input.note.trim()) > AUDITION_LIMITS.note) e.push(`Keep your note to ${AUDITION_LIMITS.note} characters.`);
  if (input.callbackAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input.callbackAt)) e.push('Pick a day and time for the callback.');
  if (e.length) return fail(...e);
  const cur = state.reviews[applicationId] ?? { stars: 0, note: '', callbackAt: null };
  const next: Review = {
    stars: input.stars ?? cur.stars, note: input.note !== undefined ? input.note.trim() : cur.note,
    callbackAt: input.callbackAt !== undefined ? input.callbackAt || null : cur.callbackAt,
  };
  state = { ...state, reviews: { ...state.reviews, [applicationId]: next } };
  save();
  return ok(true);
}

export function myCallbacks(claimed: Viewer): Promise<MyCallback[]> {
  const v = trusted(claimed);
  if (!v.member || !auditionSwitches().reviewRoom) return delay([]);
  return delay(demoMyApplicationIds(v.member.id).flatMap((id) => (state.reviews[id]?.callbackAt ? [{ applicationId: id, callbackAt: state.reviews[id]!.callbackAt! }] : [])));
}

/** audition_tracker: the switch as this browser has it (Admin > Modules, under Casting calls). */
export const auditionTrackerOn = (): boolean => adminStore.isModuleOn('audition_tracker');

/** audition_tracker: my own casting applications, newest first (the same shape as GET /auditions/me). */
export function myAuditions(claimed: Viewer): Promise<MyAudition[]> {
  const v = trusted(claimed);
  if (!v.member || !auditionTrackerOn()) return delay([]);
  const reviewOn = auditionSwitches().reviewRoom;
  return delay(demoMyCastingApplications(v.member.id).map((a): MyAudition => {
    const callbackAt = reviewOn && a.status !== 'withdrawn' ? state.reviews[a.id]?.callbackAt ?? null : null;
    return {
      id: a.id, callId: a.callId, title: a.title, roleName: a.roleName, tapeLink: a.link && isTapeLink(a.link) ? a.link : null,
      stage: stageOf(a.status, callbackAt), sentAt: a.createdAt, updatedAt: a.createdAt, closesOn: a.applyBy, callbackAt,
    };
  }));
}
