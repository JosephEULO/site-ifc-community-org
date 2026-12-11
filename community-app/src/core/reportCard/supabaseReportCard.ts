/**
 * The distributor report card on the real backend. Row-level security and the functions in
 * supabase/migrations/20261116233000_distributor_report_card.sql decide everything; these only shape rows.
 */
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../api/supabaseClient';
import { pictureSrc } from '../api/supabaseApi';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockReportCard';
import { companyProblems, reviewProblems, type CompanyKind, type PaidOnTime, type ReportCardCompany, type ReportCardReview } from './types';

const db = () => supabase();
const fail = <T,>(e: PostgrestError | string | null | undefined): WriteResult<T> => ({ ok: false, errors: [typeof e === 'string' ? e : e?.message ?? 'That didn’t work. Try again.'] });
const num = (v: number | string | null) => (v === null ? null : Number(v));

interface CompanyRow { id: string; slug: string; name: string; kind: CompanyKind; website: string; hidden: boolean; review_count: number; avg_stars: number | string | null; avg_transparency: number | string | null; paid_on_time_pct: number | null; would_work_again_pct: number | null; my_review: boolean }
const toCompany = (r: CompanyRow): ReportCardCompany => ({
  id: r.id, slug: r.slug, name: r.name, kind: r.kind, website: r.website, hidden: r.hidden, reviewCount: r.review_count, avgStars: num(r.avg_stars),
  avgTransparency: num(r.avg_transparency), paidOnTimePct: r.paid_on_time_pct, wouldWorkAgainPct: r.would_work_again_pct, myReview: r.my_review,
});
interface ReviewRow { id: string; stars: number; transparency: number; paid_on_time: PaidOnTime; would_work_again: boolean; body: string; year_worked: number | null; show_name: boolean; hidden: boolean; hidden_reason: string; created_at: string; updated_at: string; mine: boolean; author_id: string | null; author_handle: string | null; author_name: string | null; author_avatar: { url?: string; path?: string } | null }
const toReview = (r: ReviewRow): ReportCardReview => ({
  id: r.id, stars: r.stars, transparency: r.transparency, paidOnTime: r.paid_on_time, wouldWorkAgain: r.would_work_again, body: r.body, yearWorked: r.year_worked,
  showName: r.show_name, hidden: r.hidden, hiddenReason: r.hidden_reason, createdAt: r.created_at, updatedAt: r.updated_at, mine: r.mine,
  author: r.author_id && r.author_handle && r.author_name
    ? { id: r.author_id, handle: r.author_handle, displayName: r.author_name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: r.author_name, src: pictureSrc(r.author_avatar) } }
    : null,
});

export const reportCardAccess: typeof Mock.reportCardAccess = async (claimed) => {
  const { data } = await db().from('community_modules').select('enabled').eq('id', 'distributor_report_card').maybeSingle<{ enabled: boolean }>();
  const on = Boolean(data?.enabled);
  const role = claimed.member?.platformRole;
  const superAdmin = role === 'super_admin';
  const visible = superAdmin || (on && Boolean(claimed.member));
  return { on, visible, canReview: visible && Boolean(claimed.member) && !claimed.member?.isAi, staff: superAdmin || (on && role === 'moderator'), superAdmin };
};

export const getReportCardGuide: typeof Mock.getReportCardGuide = async (claimed) => {
  if (!claimed.member) return null;
  const { data } = await db().from('report_card_guide').select('body').maybeSingle<{ body: string }>();
  return data?.body ?? null;
};

export const listReportCardCompanies: typeof Mock.listReportCardCompanies = async (claimed) => {
  if (!claimed.member) return [];
  const { data } = await db().rpc('report_card_companies_list');
  return ((data ?? []) as CompanyRow[]).map(toCompany);
};

export const getReportCardCompany: typeof Mock.getReportCardCompany = async (claimed, slug) => (await listReportCardCompanies(claimed)).find((c) => c.slug === slug) ?? null;

export const listReportCardReviews: typeof Mock.listReportCardReviews = async (claimed, companyId) => {
  if (!claimed.member) return [];
  const { data } = await db().rpc('report_card_company_reviews', { company: companyId });
  return ((data ?? []) as ReviewRow[]).map(toReview);
};

export const addReportCardCompany: typeof Mock.addReportCardCompany = async (claimed, d) => {
  const problems = companyProblems(d);
  if (problems.length) return { ok: false, errors: problems };
  const { data, error } = await db().rpc('add_report_card_company', { name: d.name, kind: d.kind, website: d.website });
  if (error) return fail(error);
  const company = (await listReportCardCompanies(claimed)).find((c) => c.id === data);
  return company ? { ok: true, value: company.slug } : fail('Added, but it didn’t load. Refresh the page.');
};

export const saveReportCardReview: typeof Mock.saveReportCardReview = async (_claimed, companyId, d) => {
  const problems = reviewProblems(d);
  if (problems.length) return { ok: false, errors: problems };
  const { data, error } = await db().rpc('save_report_card_review', {
    company: companyId, stars: d.stars, transparency: d.transparency, paid_on_time: d.paidOnTime, would_work_again: d.wouldWorkAgain,
    body: d.body, year_worked: d.yearWorked, show_name: d.showName,
  });
  return error ? fail(error) : { ok: true, value: data as string };
};

export const deleteReportCardReview: typeof Mock.deleteReportCardReview = async (_claimed, id) => {
  const { error } = await db().rpc('delete_report_card_review', { review: id });
  return error ? fail(error) : { ok: true, value: true };
};

export const setReportCardReviewHidden: typeof Mock.setReportCardReviewHidden = async (_claimed, id, hidden, reason = '') => {
  const { error } = await db().rpc('set_report_card_review_hidden', { review: id, hidden, reason });
  return error ? fail(error) : { ok: true, value: true };
};

export const updateReportCardCompany: typeof Mock.updateReportCardCompany = async (_claimed, id, e) => {
  const problems = companyProblems(e);
  if (problems.length) return { ok: false, errors: problems };
  const { error } = await db().rpc('update_report_card_company', { company: id, name: e.name, kind: e.kind, website: e.website, hidden: e.hidden });
  return error ? fail(error) : { ok: true, value: true };
};

export const saveReportCardGuide: typeof Mock.saveReportCardGuide = async (_claimed, body) => {
  const { error } = await db().rpc('save_report_card_guide', { body });
  return error ? fail(error) : { ok: true, value: true };
};
