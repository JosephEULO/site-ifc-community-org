/** Report a bug (upgrade) and Suggest a feature on the Cloudflare data service (cloudflare/data/src/modules/feedback.js). */
import { call } from '../api/cloudflareClient';
import { feedbackFileLink, uploadFeedbackFileToMedia } from '../api/cloudflareMedia';
import type * as Mock from './mockFeedback';
import type { Attachment, FeedbackBug, Idea } from './types';

const errs = (e: { errors: string[] }) => ({ ok: false as const, errors: e.errors.length ? e.errors : ['That didn’t work. Try again.'] });

type BugRow = {
  id: string; reporter_id: string | null; reporter_name: string | null; what_happened: string; where_seen: string; device: string; steps: string;
  status: FeedbackBug['status']; category: FeedbackBug['category']; severity: FeedbackBug['severity']; triage: FeedbackBug['triage'];
  duplicate_of: string | null; created_at: string; attachments: Attachment[];
};
const toBug = (r: BugRow): FeedbackBug => ({
  id: r.id, reporterId: r.reporter_id, reporterName: r.reporter_name, whatHappened: r.what_happened, whereSeen: r.where_seen, device: r.device,
  steps: r.steps, status: r.status, category: r.category, severity: r.severity, triage: r.triage, duplicateOf: r.duplicate_of, createdAt: r.created_at,
  attachments: r.attachments ?? [],
});
type IdeaRow = {
  id: string; area: Idea['area']; title: string; body: string; status: Idea['status']; triage: Idea['triage']; duplicate_of: string | null;
  author_id: string | null; author_name: string | null; mine: boolean; votes: number; voted: boolean; created_at: string; attachments: Attachment[];
};
const toIdea = (r: IdeaRow): Idea => ({
  id: r.id, area: r.area, title: r.title, body: r.body, status: r.status, triage: r.triage, duplicateOf: r.duplicate_of, authorId: r.author_id,
  authorName: r.author_name, mine: r.mine, votes: r.votes, voted: r.voted, createdAt: r.created_at, attachments: r.attachments ?? [],
});

export const fileBugV2: typeof Mock.fileBugV2 = async (_c, i) => {
  const r = await call<{ id: string }>('/feedback/bugs', { body: { category: i.category, severity: i.severity, what_happened: i.whatHappened, where_seen: i.whereSeen, device: i.device, steps: i.steps, attachments: i.attachments } });
  return r.ok ? { ok: true, value: { id: r.value.id } } : errs(r.error);
};
export const listTeamBugs: typeof Mock.listTeamBugs = async () => {
  const r = await call<BugRow[]>('/feedback/bugs');
  return r.ok ? (r.value ?? []).map(toBug) : null;
};
export const triageBug: typeof Mock.triageBug = async (_c, id, triage, duplicateOf, helpful) => {
  const r = await call<BugRow>(`/feedback/bugs/${encodeURIComponent(id)}/triage`, { body: { triage, duplicate_of: duplicateOf ?? null, helpful: helpful === true } });
  return r.ok ? { ok: true, value: toBug(r.value) } : errs(r.error);
};
export const setTeamBugStatus: typeof Mock.setTeamBugStatus = async (_c, id, status) => {
  const r = await call<null>(`/bug-reports/${encodeURIComponent(id)}/status`, { body: { status, note: null } });
  return r.ok ? { ok: true, value: { status } } : errs(r.error);
};
export const listIdeas: typeof Mock.listIdeas = async () => {
  const r = await call<IdeaRow[]>('/suggestions');
  return r.ok ? (r.value ?? []).map(toIdea) : [];
};
export const fileIdea: typeof Mock.fileIdea = async (_c, i) => {
  const r = await call<{ id: string }>('/suggestions', { body: { area: i.area, title: i.title, body: i.body, attachments: i.attachments } });
  return r.ok ? { ok: true, value: { id: r.value.id } } : errs(r.error);
};
export const voteIdea: typeof Mock.voteIdea = async (_c, id, on) => {
  const r = await call<{ votes: number; voted: boolean }>(`/suggestions/${encodeURIComponent(id)}/vote`, { body: { on } });
  return r.ok ? { ok: true, value: r.value } : errs(r.error);
};
export const setIdeaStatus: typeof Mock.setIdeaStatus = async (_c, id, status) => {
  const r = await call<{ status: Idea['status'] }>(`/suggestions/${encodeURIComponent(id)}/status`, { body: { status } });
  return r.ok ? { ok: true, value: { status: r.value.status } } : errs(r.error);
};
export const triageIdea: typeof Mock.triageIdea = async (_c, id, triage, duplicateOf) => {
  const r = await call<{ triage: Idea['triage'] }>(`/suggestions/${encodeURIComponent(id)}/triage`, { body: { triage, duplicate_of: duplicateOf ?? null } });
  return r.ok ? { ok: true, value: { triage: r.value.triage } } : errs(r.error);
};
export const uploadFeedbackFile: typeof Mock.uploadFeedbackFile = async (_c, file, ext) => uploadFeedbackFileToMedia(file, ext);
export const attachmentLink: typeof Mock.attachmentLink = async (a) => feedbackFileLink(a.bucket, a.path, a.name);
