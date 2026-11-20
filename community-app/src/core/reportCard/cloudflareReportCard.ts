/**
 * The distributor report card on the Cloudflare data service (pieces 9 and 10 of App-Switch-Map.md). The data service
 * follows the rules of supabase/migrations/20261116233000_distributor_report_card.sql (data-worker src/modules/extras.js);
 * these only shape its answers, through the same row shapes ./supabaseReportCard.ts maps, so the screens get identical
 * objects.
 */
import { adminStore } from '../api/adminStore';
import { pictureSrc } from '../api/supabaseApi';
import { call, type DataError } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockReportCard';
import { companyProblems, reviewProblems, type CompanyKind, type PaidOnTime, type ReportCardAccess, type ReportCardCompany, type ReportCardReview } from './types';

const fail = <T,>(e: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e.errors });
const done = (r: { ok: true; value: unknown } | { ok: false; error: DataError }): WriteResult<true> => (r.ok ? { ok: true, value: true } : fail(r.error));
const id = (s: string) => encodeURIComponent(s);
const num = (v: number | string | null) => (v === null ? null : Number(v));

interface CompanyRow { id: string; slug: string; name: string; kind: CompanyKind; website: string; hidden: boolean; review_count: number; avg_stars: number | string | null; avg_transparency: number | string | null; paid_on_time_pct: number | null; would_work_again_pct: number | null; my_review: boolean }
/** The same mapping as supabaseReportCard.ts. */
const toCompany = (r: CompanyRow): ReportCardCompany => ({
  id: r.id, slug: r.slug, name: r.name, kind: r.kind, website: r.website, hidden: r.hidden, reviewCount: r.review_count, avgStars: num(r.avg_stars),
  avgTransparency: num(r.avg_transparency), paidOnTimePct: r.paid_on_time_pct, wouldWorkAgainPct: r.would_work_again_pct, myReview: r.my_review,
});
interface ReviewRow { id: string; stars: number; transparency: number; paid_on_time: PaidOnTime; would_work_again: boolean; body: string; year_worked: number | null; show_name: boolean; hidden: boolean; hidden_reason: string; created_at: string; updated_at: string; mine: boolean; author_id: string | null; author_handle: string | null; author_name: string | null; author_avatar: { url?: string; path?: string } | null }
/** The same mapping as supabaseReportCard.ts. */
const toReview = (r: ReviewRow): ReportCardReview => ({
  id: r.id, stars: r.stars, transparency: r.transparency, paidOnTime: r.paid_on_time, wouldWorkAgain: r.would_work_again, body: r.body, yearWorked: r.year_worked,
  showName: r.show_name, hidden: r.hidden, hiddenReason: r.hidden_reason, createdAt: r.created_at, updatedAt: r.updated_at, mine: r.mine,
  author: r.author_id && r.author_handle && r.author_name
    ? { id: r.author_id, handle: r.author_handle, displayName: r.author_name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: r.author_name, src: pictureSrc(r.author_avatar) } }
    : null,
});

/**
 * What the module lets this viewer do, as the data service works it out from the member's real role. If it can't be
 * reached, the answer comes from what the app already knows (the switch as ModuleSync read it, and the role), so this
 * always answers. The data service checks every write again either way.
 */
export const reportCardAccess: typeof Mock.reportCardAccess = async (claimed) => {
  const r = await call<ReportCardAccess>('/report-card/access');
  if (r.ok && r.value) return r.value;
  const on = adminStore.isModuleOn('distributor_report_card');
  const role = claimed.member?.platformRole;
  const superAdmin = role === 'super_admin';
  const visible = superAdmin || (on && Boolean(claimed.member));
  return { on, visible, canReview: visible && Boolean(claimed.member) && !claimed.member?.isAi, staff: superAdmin || (on && role === 'moderator'), superAdmin };
};

export const getReportCardGuide: typeof Mock.getReportCardGuide = async (claimed) => {
  if (!claimed.member) return null;
  const r = await call<string | null>('/report-card/guide');
  return r.ok ? r.value ?? null : null;
};

export const listReportCardCompanies: typeof Mock.listReportCardCompanies = async (claimed) => {
  if (!claimed.member) return [];
  const r = await call<CompanyRow[]>('/report-card/companies');
  return (r.ok ? r.value ?? [] : []).map(toCompany);
};

export const getReportCardCompany: typeof Mock.getReportCardCompany = async (claimed, slug) => (await listReportCardCompanies(claimed)).find((c) => c.slug === slug) ?? null;

export const listReportCardReviews: typeof Mock.listReportCardReviews = async (claimed, companyId) => {
  if (!claimed.member) return [];
  const r = await call<ReviewRow[]>(`/report-card/companies/${id(companyId)}/reviews`);
  return (r.ok ? r.value ?? [] : []).map(toReview);
};

export const addReportCardCompany: typeof Mock.addReportCardCompany = async (claimed, d) => {
  const problems = companyProblems(d);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call<string>('/report-card/companies', { body: { name: d.name, kind: d.kind, website: d.website } });
  if (!r.ok) return fail(r.error);
  const company = (await listReportCardCompanies(claimed)).find((c) => c.id === r.value);
  return company ? { ok: true, value: company.slug } : fail('Added, but it didn’t load. Refresh the page.');
};

export const saveReportCardReview: typeof Mock.saveReportCardReview = async (_claimed, companyId, d) => {
  const problems = reviewProblems(d);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call<string>('/report-card/reviews', { body: {
    company: companyId, stars: d.stars, transparency: d.transparency, paid_on_time: d.paidOnTime, would_work_again: d.wouldWorkAgain,
    body: d.body, year_worked: d.yearWorked, show_name: d.showName,
  } });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

export const deleteReportCardReview: typeof Mock.deleteReportCardReview = async (_claimed, reviewId) =>
  done(await call(`/report-card/reviews/${id(reviewId)}/delete`, { body: {} }));

export const setReportCardReviewHidden: typeof Mock.setReportCardReviewHidden = async (_claimed, reviewId, hidden, reason = '') =>
  done(await call(`/report-card/reviews/${id(reviewId)}/hidden`, { body: { hidden, reason } }));

export const updateReportCardCompany: typeof Mock.updateReportCardCompany = async (_claimed, companyId, e) => {
  const problems = companyProblems(e);
  if (problems.length) return { ok: false, errors: problems };
  return done(await call(`/report-card/companies/${id(companyId)}`, { body: { name: e.name, kind: e.kind, website: e.website, hidden: e.hidden } }));
};

export const saveReportCardGuide: typeof Mock.saveReportCardGuide = async (_claimed, body) => done(await call('/report-card/guide', { body: { body } }));
