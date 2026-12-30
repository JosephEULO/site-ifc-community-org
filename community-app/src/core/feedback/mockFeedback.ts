/**
 * The preview's Report a bug (upgrade) and Suggest a feature, as cloudflare/data/src/modules/feedback.js answers them.
 * Kept for this visit only: nothing about members is written to the browser's storage. The preview sends no
 * notifications (the data service does).
 */
import { adminStore } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import { canModerate } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { MAX_ATTACHMENTS } from './attachments';
import { builderBugTriaged, builderIdeaChanged } from '../builder/mockBuilder';
import { BUG_CATEGORIES, BUG_SEVERITIES, BUG_TRIAGE, IDEA_AREAS, IDEA_STATUSES, IDEA_TRIAGE, type Attachment, type BugTriage, type BugV2Input, type FeedbackBug, type Idea, type IdeaInput, type IdeaStatus, type IdeaTriage } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 80;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(message: string): Promise<WriteResult<T>> => delay({ ok: false, errors: [message] });
const id = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);

interface StoredIdea extends Omit<Idea, 'mine' | 'votes' | 'voted' | 'authorName'> { voters: string[] }
let bugs: FeedbackBug[] = [];
let ideas: StoredIdea[] = [];
/** The team's triage and status changes, oldest first (the preview's audit lines). */
let audit: { actorId: string; action: string; target: string; before: unknown; after: unknown }[] = [];

/** Forget everything (between tests). */
export function resetDemoFeedback(): void { bugs = []; ideas = []; audit = []; }
export const demoFeedbackAudit = () => audit;
/** A member's own feedback, counted, for the preview's Beta Builder scorecard. */
export function demoFeedbackCounts(memberId: string) {
  const mineBugs = bugs.filter((b) => b.reporterId === memberId);
  const mineIdeas = ideas.filter((i) => i.authorId === memberId && i.triage !== 'spam' && i.triage !== 'duplicate');
  return { reportsSent: mineBugs.length, confirmed: mineBugs.filter((b) => b.triage === 'confirmed').length, fixed: mineBugs.filter((b) => b.status === 'fixed').length,
    ideasPlanned: mineIdeas.filter((i) => ['planned', 'building', 'done'].includes(i.status)).length, ideasBuilt: mineIdeas.filter((i) => i.status === 'done').length };
}
const ideaPoints = (ideaId: string, by: string) => { const i = ideas.find((x) => x.id === ideaId); if (i) builderIdeaChanged(i, by); };

const me = (claimed: Viewer) => buildViewer(claimed.member?.id ?? null);
const v2On = () => adminStore.isModuleOn('report_bug') && adminStore.isModuleOn('bug_report_v2');
const ideasOn = () => adminStore.isModuleOn('feature_suggestions');

function attachmentsOk(memberId: string, list: Attachment[]): string | null {
  if (list.length > MAX_ATTACHMENTS) return `Add up to ${MAX_ATTACHMENTS} screenshots or files.`;
  if (list.some((a) => !a.path.startsWith(`${memberId}/`) && !a.path.startsWith('blob:') && !a.path.startsWith('data:'))) return 'That attachment isn’t yours.';
  return null;
}

export function fileBugV2(claimed: Viewer, input: BugV2Input): Promise<WriteResult<{ id: string }>> {
  const v = me(claimed);
  if (!v.member) return fail('Sign in to report a bug.');
  if (!v2On()) return fail('The new bug report form is switched off right now.');
  if (!BUG_CATEGORIES.includes(input.category)) return fail('Choose what kind of problem it is.');
  if (!BUG_SEVERITIES.includes(input.severity)) return fail('Choose how much it gets in your way.');
  if (!input.whatHappened.trim()) return fail('Say what happened.');
  const bad = attachmentsOk(v.member.id, input.attachments);
  if (bad) return fail(bad);
  const bug: FeedbackBug = {
    id: id(), reporterId: v.member.id, reporterName: v.member.displayName, whatHappened: input.whatHappened.trim().slice(0, 2000),
    whereSeen: input.whereSeen.slice(0, 300), device: input.device.slice(0, 300), steps: input.steps.slice(0, 2000), status: 'new',
    category: input.category, severity: input.severity, triage: null, duplicateOf: null, createdAt: new Date().toISOString(), attachments: input.attachments,
  };
  bugs = [bug, ...bugs];
  return delay({ ok: true, value: { id: bug.id } });
}

export function listTeamBugs(claimed: Viewer): Promise<FeedbackBug[] | null> {
  return delay(canModerate(me(claimed)) ? bugs : null);
}

export function triageBug(claimed: Viewer, bugId: string, triage: BugTriage, duplicateOf?: string | null, helpful?: boolean): Promise<WriteResult<FeedbackBug>> {
  const v = me(claimed);
  if (!canModerate(v)) return fail('Only the support team can do that.');
  if (!v2On()) return fail('The new bug report form is switched off right now.');
  if (!BUG_TRIAGE.includes(triage)) return fail('Choose confirmed, duplicate, not a bug or spam.');
  const b = bugs.find((x) => x.id === bugId);
  if (!b) return fail('Bug report not found.');
  const dup = triage === 'duplicate' ? bugs.find((x) => x.id === duplicateOf && x.id !== bugId)?.id ?? null : null;
  if (triage === 'duplicate' && !dup) return fail('Choose the report this one repeats.');
  const next = { ...b, triage, duplicateOf: dup };
  bugs = bugs.map((x) => (x.id === bugId ? next : x));
  audit = [...audit, { actorId: v.member!.id, action: `bug_triage_${triage}`, target: bugId, before: { triage: b.triage }, after: { triage, duplicate_of: dup } }];
  builderBugTriaged(next, triage, helpful === true, v.member!.id);
  return delay({ ok: true, value: next });
}

export function setTeamBugStatus(claimed: Viewer, bugId: string, status: FeedbackBug['status']): Promise<WriteResult<{ status: FeedbackBug['status'] }>> {
  const v = me(claimed);
  if (!canModerate(v)) return fail('Only the support team can do that.');
  const b = bugs.find((x) => x.id === bugId);
  if (!b) return fail('Bug report not found.');
  const next = { ...b, status };
  bugs = bugs.map((x) => (x.id === bugId ? next : x));
  audit = [...audit, { actorId: v.member!.id, action: 'bug_status', target: bugId, before: { status: b.status }, after: { status } }];
  return delay({ ok: true, value: { status } });
}

const ideaOut = (i: StoredIdea, memberId: string, team: boolean): Idea => {
  const { voters, ...rest } = i;
  return { ...rest, authorName: rest.authorId ? buildViewer(rest.authorId).member?.displayName ?? null : null, mine: i.authorId === memberId,
    votes: voters.length, voted: voters.includes(memberId), attachments: team || i.authorId === memberId ? i.attachments : [] };
};

export function listIdeas(claimed: Viewer): Promise<Idea[]> {
  const v = me(claimed);
  if (!v.member) return delay([]);
  const team = canModerate(v);
  if (!ideasOn() && !team) return delay([]);
  return delay(ideas.filter((i) => team || i.triage !== 'spam').map((i) => ideaOut(i, v.member!.id, team)));
}

/**
 * The Send Feedback card's bug or idea in the preview (FEEDBACK-001), as the data service files it: a bug report with no
 * category, or an idea about "other" titled by its first line. The card checks the switch and the member.
 */
export function addCardItem(kind: 'bug' | 'idea', member: { id: string; displayName: string }, message: string, page: string, shot: Attachment | null): string {
  const at = new Date().toISOString();
  const newId = id();
  if (kind === 'bug') {
    bugs = [{ id: newId, reporterId: member.id, reporterName: member.displayName, whatHappened: message, whereSeen: page, device: '', steps: '', status: 'new',
      category: null, severity: null, triage: null, duplicateOf: null, createdAt: at, attachments: shot ? [shot] : [] }, ...bugs];
  } else {
    const title = (message.split('\n').find((l) => l.trim()) ?? message).trim().slice(0, 120);
    ideas = [{ id: newId, area: 'other', title, body: message, status: 'new', triage: null, duplicateOf: null, authorId: member.id, createdAt: at,
      attachments: shot ? [shot] : [], voters: [] }, ...ideas];
  }
  return newId;
}

export function fileIdea(claimed: Viewer, input: IdeaInput): Promise<WriteResult<{ id: string }>> {
  const v = me(claimed);
  if (!v.member) return fail('Sign in to suggest a feature.');
  if (!ideasOn()) return fail('Suggestions are switched off right now.');
  if (!IDEA_AREAS.includes(input.area)) return fail('Choose which part of the community it’s about.');
  if (!input.title.trim()) return fail('Give your idea a short title.');
  if (!input.body.trim()) return fail('Say what you’d like and why.');
  const bad = attachmentsOk(v.member.id, input.attachments);
  if (bad) return fail(bad);
  const idea: StoredIdea = { id: id(), area: input.area, title: input.title.trim().slice(0, 200), body: input.body.trim().slice(0, 4000), status: 'new',
    triage: null, duplicateOf: null, authorId: v.member.id, createdAt: new Date().toISOString(), attachments: input.attachments, voters: [] };
  ideas = [idea, ...ideas];
  return delay({ ok: true, value: { id: idea.id } });
}

export function voteIdea(claimed: Viewer, ideaId: string, on: boolean): Promise<WriteResult<{ votes: number; voted: boolean }>> {
  const v = me(claimed);
  if (!v.member) return fail('Sign in first.');
  if (!ideasOn()) return fail('Suggestions are switched off right now.');
  const i = ideas.find((x) => x.id === ideaId && x.triage !== 'spam');
  if (!i) return fail('That idea isn’t here.');
  if (i.authorId === v.member.id) return fail('You can’t upvote your own idea.');
  const voters = on ? [...new Set([...i.voters, v.member.id])] : i.voters.filter((x) => x !== v.member!.id);
  ideas = ideas.map((x) => (x.id === ideaId ? { ...x, voters } : x));
  ideaPoints(ideaId, v.member.id);
  return delay({ ok: true, value: { votes: voters.length, voted: on } });
}

export function setIdeaStatus(claimed: Viewer, ideaId: string, status: IdeaStatus): Promise<WriteResult<{ status: IdeaStatus }>> {
  const v = me(claimed);
  if (!canModerate(v)) return fail('Only the support team can do that.');
  if (!ideasOn()) return fail('Suggestions are switched off right now.');
  if (!IDEA_STATUSES.includes(status)) return fail('Choose a status.');
  const i = ideas.find((x) => x.id === ideaId);
  if (!i) return fail('That idea isn’t here.');
  ideas = ideas.map((x) => (x.id === ideaId ? { ...x, status } : x));
  audit = [...audit, { actorId: v.member!.id, action: 'idea_status', target: ideaId, before: { status: i.status }, after: { status } }];
  ideaPoints(ideaId, v.member!.id);
  return delay({ ok: true, value: { status } });
}

export function triageIdea(claimed: Viewer, ideaId: string, triage: IdeaTriage | null, duplicateOf?: string | null): Promise<WriteResult<{ triage: IdeaTriage | null }>> {
  const v = me(claimed);
  if (!canModerate(v)) return fail('Only the support team can do that.');
  if (!ideasOn()) return fail('Suggestions are switched off right now.');
  if (triage !== null && !IDEA_TRIAGE.includes(triage)) return fail('Choose duplicate, spam, or clear it.');
  const i = ideas.find((x) => x.id === ideaId);
  if (!i) return fail('That idea isn’t here.');
  const dup = triage === 'duplicate' ? ideas.find((x) => x.id === duplicateOf && x.id !== ideaId)?.id ?? null : null;
  if (triage === 'duplicate' && !dup) return fail('Choose the idea this one repeats.');
  ideas = ideas.map((x) => (x.id === ideaId ? { ...x, triage, duplicateOf: dup } : x));
  audit = [...audit, { actorId: v.member!.id, action: `idea_triage_${triage ?? 'clear'}`, target: ideaId, before: { triage: i.triage }, after: { triage, duplicate_of: dup } }];
  ideaPoints(ideaId, v.member!.id);
  return delay({ ok: true, value: { triage } });
}

/** A file for a bug report or an idea: the preview keeps none, and names it as the data service would. */
export async function uploadFeedbackFile(claimed: Viewer, file: File, ext: string): Promise<WriteResult<Attachment>> {
  const v = me(claimed);
  if (!v.member) return fail('Sign in first.');
  return delay({ ok: true, value: { bucket: 'feedback-files', path: `${v.member.id}/${id().replace(/-/g, '').slice(0, 16)}.${ext}`, name: file.name.slice(0, 160), mime: file.type, size: file.size } });
}

/** A short-lived link to open an attachment: the preview keeps no files, so there is none. */
export async function attachmentLink(_a: Attachment): Promise<string | null> { return null; }
