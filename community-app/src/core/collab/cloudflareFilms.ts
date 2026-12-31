/**
 * Rough Cuts, the Screening room, challenge entries, feedback, votes, awards and Rough Cuts Insight on the Cloudflare
 * data service (piece 6 of App-Switch-Map.md, films part). The data service follows the rules in
 * supabase/migrations/20261113130000_community_features_two.sql, 20261114130000_rough_cuts_insight.sql and later changes;
 * these only shape rows, as supabaseCollab.ts does, so the screens get the same objects. cloudflareCollab.ts re-exports them.
 */
import type { Viewer } from '../types';
import type { WriteResult } from '../profile/schema';
import { pictureSrc } from '../api/supabaseApi';
import { call, type DataError } from '../api/cloudflareClient';
import { GUIDE_PROFILE_ID } from '../guide/types';
import type * as Mock from './mockCollab';
import { cleanInsightConfig, filmProblems, insightProblems } from './mockCollab';
import { cleanFilmDetails, filmDetailsProblems } from './filmDetails';
import type { CreditRole, Film, FilmDetails, FilmFeedback, FilmVersion, InsightConfig, InsightNote, MemberCard } from './types';

const fail = <T,>(e: DataError): WriteResult<T> => ({ ok: false, errors: e.errors });
const uid = (v: Viewer) => v.member?.id ?? null;
const id = (s: string) => encodeURIComponent(s);
const done = (r: { ok: true; value: unknown } | { ok: false; error: DataError }): WriteResult<true> => (r.ok ? { ok: true, value: true } : fail(r.error));
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: DataError }): WriteResult<T> => (r.ok ? { ok: true, value: r.value } : fail(r.error));
/** Reads the screens treat as "nothing yet" when they fail, as the Supabase reads did. */
async function quiet<T>(path: string, empty: T): Promise<T> {
  const r = await call<T>(path);
  return r.ok && r.value != null ? r.value : empty;
}

export interface CardRow { id: string; handle: string; display_name?: string; displayName?: string; avatar: { url?: string; path?: string } | null }
export const toCard = (r: CardRow | null | undefined): MemberCard | null => {
  if (!r) return null;
  const name = r.display_name ?? r.displayName ?? '';
  return { id: r.id, handle: r.handle, displayName: name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: name, src: pictureSrc(r.avatar) }, ...(r.id === GUIDE_PROFILE_ID ? { isAi: true } : {}) };
};
const DELETED: MemberCard = { id: '', handle: '', displayName: 'Deleted member', avatar: { from: '#2a2118', to: '#0b0b0d', alt: '' } };

// Rough Cuts and the Screening room ---------------------------------------------------------------------------

/** A film row as supabaseCollab.ts reads it (FILM), with film_vote_counts folded in as votes and mine. */
export interface FilmRow {
  id: string; kind: Film['kind']; title: string; logline: string; video_url: string; runtime_minutes: number | null; credits: string; feedback_wanted: string;
  audience: Film['audience']; challenge_id: string | null; status: Film['status']; review_note: string | null; created_at: string; listed_at: string | null;
  owner: CardRow | null; awards: { id: string; title: string }[]; insight?: boolean; votes: number; mine: boolean; synopsis?: string;
  /** screening_film_details: a Screening Room film's details, only while the switch is on. */
  details?: DetailsRow;
  awards_waiting?: boolean;
}
interface DetailsRow {
  poster: { bucket: 'post-images'; path: string } | null; genre: string; format: string; release_year: number | null;
  people: { role: CreditRole; name: string; member: CardRow | null }[]; laurels: FilmDetails['laurels'];
  trailer_url: string; language: string; subtitles: string; content_advisory: string;
}
const toDetails = (d: DetailsRow): FilmDetails => ({
  poster: d.poster ?? null, genre: d.genre ?? '', format: d.format ?? '', releaseYear: d.release_year ?? null,
  people: (d.people ?? []).map((p) => ({ role: p.role, name: p.name, member: toCard(p.member) })), laurels: d.laurels ?? [],
  trailerUrl: d.trailer_url ?? '', language: d.language ?? '', subtitles: d.subtitles ?? '', contentAdvisory: d.content_advisory ?? '',
});
export const toFilm = (r: FilmRow): Film => ({
  id: r.id, kind: r.kind, owner: toCard(r.owner) ?? DELETED, title: r.title, logline: r.logline, videoUrl: r.video_url, runtimeMinutes: r.runtime_minutes, credits: r.credits,
  feedbackWanted: r.feedback_wanted, audience: r.audience, challengeId: r.challenge_id, status: r.status, reviewNote: r.review_note, createdAt: r.created_at, listedAt: r.listed_at,
  votes: Number(r.votes ?? 0), votedByMe: Boolean(r.mine), awards: r.awards ?? [],
  ...(r.insight ? { insight: true } : {}),
  synopsis: r.synopsis ?? '',
  ...(r.details ? { details: toDetails(r.details) } : {}),
  ...(r.awards_waiting ? { awardsWaiting: true } : {}),
});

export const listFilms: typeof Mock.listFilms = async (_claimed, kind) => (await quiet<FilmRow[]>(`/films?kind=${id(kind)}`, [])).map(toFilm);
export const getFilm: typeof Mock.getFilm = async (_claimed, filmId) => {
  const r = await quiet<FilmRow | null>(`/films/${id(filmId)}`, null);
  return r ? toFilm(r) : null;
};
export const challengeEntries: typeof Mock.challengeEntries = async (_claimed, challengeId) => (await quiet<FilmRow[]>(`/challenge-films/${id(challengeId)}`, [])).map(toFilm);
export const submitFilm: typeof Mock.submitFilm = async (_claimed, input) => {
  const details = cleanFilmDetails(input);
  const errors = [...filmProblems(input), ...filmDetailsProblems(details)];
  if (errors.length) return { ok: false, errors };
  return value(await call<string>('/films', { body: { ...input, ...details } }));
};
export const reviewFilm: typeof Mock.reviewFilm = async (_claimed, filmId, decision, note) => done(await call(`/films/${id(filmId)}/review`, { body: { decision, note } }));
export const withdrawFilm: typeof Mock.withdrawFilm = async (_claimed, filmId) => done(await call(`/films/${id(filmId)}/withdraw`, { body: {} }));
/** The owner, community moderators and the Super Admin; the data service checks again and logs a staff edit. */
export const updateFilm: typeof Mock.updateFilm = async (_claimed, filmId, input) => done(await call(`/films/${id(filmId)}/edit`, { body: { ...input, ...cleanFilmDetails(input) } }));

interface FeedbackRow { id: string; body: string; at_seconds: number | null; created_at: string; hidden_at: string | null; author: CardRow | null }
export const listFeedback: typeof Mock.listFeedback = async (_claimed, filmId) =>
  (await quiet<FeedbackRow[]>(`/films/${id(filmId)}/feedback`, []))
    .map((f): FilmFeedback => ({ id: f.id, author: toCard(f.author) ?? DELETED, body: f.body, atSeconds: f.at_seconds, createdAt: f.created_at, hidden: Boolean(f.hidden_at) }));
export const addFeedback: typeof Mock.addFeedback = async (_claimed, filmId, body, atSeconds) => value(await call<string>(`/films/${id(filmId)}/feedback`, { body: { body, atSeconds } }));
export const hideFeedback: typeof Mock.hideFeedback = async (_claimed, feedbackId, hidden) => done(await call(`/film-feedback/${id(feedbackId)}/hide`, { body: { hidden } }));
export const voteForFilm: typeof Mock.voteForFilm = async (_claimed, filmId, voted) => value(await call<number>(`/films/${id(filmId)}/vote`, { body: { voted } }));
export const giveAward: typeof Mock.giveAward = async (_claimed, filmId, title) => value(await call<string>(`/films/${id(filmId)}/awards`, { body: { title } }));
export const removeAward: typeof Mock.removeAward = async (_claimed, awardId) => done(await call(`/film-awards/${id(awardId)}/remove`, { body: {} }));

// Rough Cuts Insight: the data service keeps notes private (each viewer reads only their own; the filmmaker reads all).

interface ConfigRow { id: string; revision: number; categories: InsightConfig['categories']; questions: InsightConfig['questions']; created_at: string }
interface VersionRow { id: string; label: string; video_url: string; runtime_seconds: number | null; is_current: boolean; created_at: string }
interface NoteRow {
  id: string; version_id: string; config_id: string; category_key: string; sentiment: InsightNote['sentiment']; rating: number | null; question_id: string | null;
  body: string; at_seconds: number | null; created_at: string; updated_at: string; hidden_at: string | null; viewer: CardRow | null;
}
interface InsightRow {
  id: string; owner_id: string | null; status: Film['status']; insight: boolean; genre: string; film_format: string; stage: string; director: string; statement: string;
  feedback_opens_at: string | null; feedback_closes_at: string | null; open: boolean; versions: VersionRow[]; configs: ConfigRow[];
}
const toConfig = (c: ConfigRow): InsightConfig => ({ id: c.id, revision: c.revision, categories: c.categories, questions: c.questions, createdAt: c.created_at });
const toVersion = (v: VersionRow): FilmVersion => ({ id: v.id, label: v.label, videoUrl: v.video_url, runtimeSeconds: v.runtime_seconds, current: v.is_current, createdAt: v.created_at });
const toNote = (n: NoteRow): InsightNote => ({
  id: n.id, versionId: n.version_id, configId: n.config_id, viewer: toCard(n.viewer) ?? DELETED, categoryKey: n.category_key, sentiment: n.sentiment,
  rating: n.rating, questionId: n.question_id, body: n.body, atSeconds: n.at_seconds, createdAt: n.created_at, updatedAt: n.updated_at, hidden: Boolean(n.hidden_at),
});

export const submitInsightFilm: typeof Mock.submitInsightFilm = async (_claimed, input) => {
  const errors = insightProblems(input);
  if (errors.length) return { ok: false, errors };
  return value(await call<string>('/insight-films', { body: input }));
};
export const getInsightFilm: typeof Mock.getInsightFilm = async (claimed, filmId) => {
  const f = await quiet<InsightRow | null>(`/films/${id(filmId)}/insight`, null);
  if (!f || !f.insight) return null;
  const cfgs = (f.configs ?? []).map(toConfig);
  if (!cfgs.length) return null;
  return {
    filmId, genre: f.genre, format: f.film_format, stage: f.stage, director: f.director, statement: f.statement, opensAt: f.feedback_opens_at, closesAt: f.feedback_closes_at,
    open: Boolean(f.open), isOwner: f.owner_id === uid(claimed), versions: (f.versions ?? []).map(toVersion), config: cfgs[cfgs.length - 1]!, configs: cfgs,
  };
};
export const listInsightNotes: typeof Mock.listInsightNotes = async (_claimed, filmId) => (await quiet<NoteRow[]>(`/films/${id(filmId)}/insight/notes`, [])).map(toNote);
/** Called without waiting when a version is shown, so it never refuses. */
export const markInsightViewed: typeof Mock.markInsightViewed = async (_claimed, filmId, versionId) => {
  try { await call(`/films/${id(filmId)}/insight/viewed`, { body: { version: versionId } }); } catch { /* nothing to show */ }
};
export const insightViewCounts: typeof Mock.insightViewCounts = async (_claimed, filmId) => {
  const r = await call<Record<string, number>>(`/films/${id(filmId)}/insight/views`);
  return r.ok ? r.value : null;
};
export const saveInsightNote: typeof Mock.saveInsightNote = async (_claimed, filmId, input) => value(await call<string>(`/films/${id(filmId)}/insight/notes`, { body: input }));
export const deleteInsightNote: typeof Mock.deleteInsightNote = async (_claimed, noteId) => done(await call(`/insight-notes/${id(noteId)}/delete`, { body: {} }));
export const setInsightConfig: typeof Mock.setInsightConfig = async (_claimed, filmId, categories, questions) => {
  const cfg = cleanInsightConfig(categories, questions);
  if (!cfg.ok) return { ok: false, errors: cfg.errors };
  return value(await call<number>(`/films/${id(filmId)}/insight/config`, { body: { categories, questions } }));
};
export const addFilmVersion: typeof Mock.addFilmVersion = async (_claimed, filmId, label, url, minutes) =>
  value(await call<string>(`/films/${id(filmId)}/versions`, { body: { label, url, minutes } }));
export const moderateInsightNotes: typeof Mock.moderateInsightNotes = async (_claimed, filmId) => {
  const r = await call<NoteRow[]>(`/films/${id(filmId)}/insight/moderate`, { body: {} });
  return r.ok ? { ok: true, value: (r.value ?? []).map(toNote) } : fail(r.error);
};
export const hideInsightNote: typeof Mock.hideInsightNote = async (_claimed, noteId, hidden) => done(await call(`/insight-notes/${id(noteId)}/hide`, { body: { hidden } }));
