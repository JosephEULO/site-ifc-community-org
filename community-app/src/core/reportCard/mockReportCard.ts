/**
 * The preview's distributor report card, following the database's rules (supabase/migrations/20261116233000_distributor_report_card.sql
 * and supabase/tests/distributorReportCard.test.ts). Saved in this browser only. The sample companies are made up.
 */
import { store } from '../api/store';
import { adminStore } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import { canModerate, isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import type { MemberCard } from '../collab/types';
import {
  companyProblems, companySlug, reviewProblems,
  type CompanyDraft, type CompanyEdit, type ReportCardAccess, type ReportCardCompany, type ReportCardReview, type ReviewDraft,
} from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 100;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const card = (id: string | null): MemberCard | null => { const m = id ? store.byId(id) : undefined; return m ? { id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar } : null; };
const DAY = 86_400_000;
let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

interface StoredCompany extends Omit<ReportCardCompany, 'reviewCount' | 'avgStars' | 'avgTransparency' | 'paidOnTimePct' | 'wouldWorkAgainPct' | 'myReview'> { createdBy: string | null; createdAt: string }
interface StoredReview extends Omit<ReportCardReview, 'mine' | 'author'> { companyId: string; authorId: string }
interface State { guide: string; companies: StoredCompany[]; reviews: StoredReview[] }

export const DEFAULT_GUIDE = `## Before you sign anything
- Read the whole agreement, and ask a lawyer who knows entertainment contracts to read it too.
- Know exactly which rights you are giving (territories, platforms, languages) and for how long. Shorter terms are better for a first film.
- Look for a clear end date, and what happens to your film if the company closes or stops paying.

## Money
- Ask for any minimum guarantee or advance in writing, with dates.
- Ask what expenses come out before you are paid, and whether they are capped. Uncapped marketing expenses can eat every dollar.
- Ask how often you get statements and payments (quarterly is common) and whether you can audit their books.

## Festivals
- Check what a festival's entry fee buys: screenings, travel help, industry guests, awards.
- Watch for festivals that exist mostly to collect fees. Ask members here who have played them.

## Ask the community
Read the report card below, and add your own review once you've worked with a company. Honest notes help the next filmmaker.`;

function sample(): State {
  const t = Date.now();
  const at = (days: number) => new Date(t - days * DAY).toISOString();
  const review = (id: string, companyId: string, authorId: string, r: Partial<StoredReview>): StoredReview => ({
    id, companyId, authorId, stars: 4, transparency: 4, paidOnTime: 'yes', wouldWorkAgain: true, body: '', yearWorked: 2025, showName: true,
    hidden: false, hiddenReason: '', createdAt: at(10), updatedAt: at(10), ...r,
  });
  return {
    guide: DEFAULT_GUIDE,
    companies: [
      { id: 'rc-lantern', slug: 'lantern-row-films', name: 'Lantern Row Films', kind: 'distributor', website: '', hidden: false, createdBy: 'm-amara', createdAt: at(40) },
      { id: 'rc-saltbox', slug: 'saltbox-shorts-festival', name: 'Saltbox Shorts Festival', kind: 'festival', website: '', hidden: false, createdBy: 'm-rosa', createdAt: at(30) },
      { id: 'rc-northlight', slug: 'northlight-sales', name: 'Northlight Sales', kind: 'sales_agent', website: '', hidden: false, createdBy: 'm-theo', createdAt: at(20) },
    ],
    reviews: [
      review('rr-1', 'rc-lantern', 'm-amara', { stars: 4, transparency: 5, body: 'Clear quarterly statements and they answered every email within a day. Our first check came on the date they promised.', createdAt: at(35), updatedAt: at(35) }),
      review('rr-2', 'rc-lantern', 'm-rosa', { stars: 3, transparency: 3, paidOnTime: 'late', body: 'Good placement on two platforms, but the second payment was six weeks late and we had to chase it.', showName: false, createdAt: at(12), updatedAt: at(12) }),
      review('rr-3', 'rc-saltbox', 'm-rosa', { stars: 5, transparency: 5, paidOnTime: 'not_applicable', body: 'Packed screenings, a real Q&A, and they covered two nights of hotel for filmmakers. Worth the entry fee.', yearWorked: 2024, createdAt: at(25), updatedAt: at(25) }),
      review('rr-4', 'rc-northlight', 'm-theo', { stars: 2, transparency: 1, paidOnTime: 'never', wouldWorkAgain: false, body: 'Took our film to two markets, then stopped answering. Read the expenses clause closely before signing.', createdAt: at(8), updatedAt: at(8) }),
    ],
  };
}
const KEY = 'ifc-demo-report-card-v1';
function load(): State { try { const raw = window.localStorage.getItem(KEY); if (raw) return { ...sample(), ...(JSON.parse(raw) as Partial<State>) }; } catch { /* fall through */ } return sample(); }
let state: State = load();
function set(next: Partial<State>) { state = { ...state, ...next }; try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
export function resetDemoReportCard() { state = sample(); try { window.localStorage.removeItem(KEY); } catch { /* ignore */ } }

const on = () => adminStore.isModuleOn('distributor_report_card');
function access(v: Viewer): ReportCardAccess {
  const superAdmin = isSuperAdmin(v);
  const visible = superAdmin || (on() && Boolean(v.member));
  return { on: on(), visible, canReview: visible && Boolean(v.member) && !v.member?.isAi, staff: superAdmin || (on() && canModerate(v)), superAdmin };
}
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
const pct = (hits: number, of: number) => (of ? Math.round((100 * hits) / of) : null);
function shapeCompany(c: StoredCompany, me: string | undefined): ReportCardCompany {
  const { createdBy: _c, createdAt: _a, ...rest } = c;
  const shown = state.reviews.filter((r) => r.companyId === c.id && !r.hidden);
  const owed = shown.filter((r) => r.paidOnTime !== 'not_applicable');
  return {
    ...rest, reviewCount: shown.length, avgStars: avg(shown.map((r) => r.stars)), avgTransparency: avg(shown.map((r) => r.transparency)),
    paidOnTimePct: pct(owed.filter((r) => r.paidOnTime === 'yes').length, owed.length), wouldWorkAgainPct: pct(shown.filter((r) => r.wouldWorkAgain).length, shown.length),
    myReview: state.reviews.some((r) => r.companyId === c.id && r.authorId === me),
  };
}

export function reportCardAccess(claimed: Viewer): Promise<ReportCardAccess> { return delay(access(trusted(claimed))); }

export function getReportCardGuide(claimed: Viewer): Promise<string | null> { return delay(access(trusted(claimed)).visible ? state.guide : null); }

export function listReportCardCompanies(claimed: Viewer): Promise<ReportCardCompany[]> {
  const v = trusted(claimed);
  const a = access(v);
  if (!a.visible) return delay([]);
  const me = v.member?.id;
  return delay(state.companies.filter((c) => !c.hidden || a.staff).map((c) => shapeCompany(c, me))
    .sort((x, y) => y.reviewCount - x.reviewCount || x.name.localeCompare(y.name)));
}

export async function getReportCardCompany(claimed: Viewer, slug: string): Promise<ReportCardCompany | null> {
  return (await listReportCardCompanies(claimed)).find((c) => c.slug === slug) ?? null;
}

export function listReportCardReviews(claimed: Viewer, companyId: string): Promise<ReportCardReview[]> {
  const v = trusted(claimed);
  const a = access(v);
  const company = state.companies.find((c) => c.id === companyId);
  if (!a.visible || !company || (company.hidden && !a.staff)) return delay([]);
  const me = v.member?.id;
  return delay(state.reviews.filter((r) => r.companyId === companyId && (!r.hidden || r.authorId === me || a.staff))
    .sort((x, y) => Number(y.authorId === me) - Number(x.authorId === me) || y.createdAt.localeCompare(x.createdAt))
    .map(({ companyId: _c, authorId, ...r }) => {
      const mine = authorId === me;
      return { ...r, hiddenReason: mine || a.staff ? r.hiddenReason : '', mine, author: r.showName || mine || a.staff ? card(authorId) : null };
    }));
}

export function addReportCardCompany(claimed: Viewer, d: CompanyDraft): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  if (!access(v).canReview) return fail('Sign in to add a company.');
  const problems = companyProblems(d);
  if (problems.length) return fail(...problems);
  const name = d.name.trim();
  const existing = state.companies.find((c) => c.name.trim().toLowerCase() === name.toLowerCase() && c.kind === d.kind);
  if (existing) return ok(existing.slug);
  if (state.companies.filter((c) => c.createdBy === v.member!.id && Date.parse(c.createdAt) > Date.now() - DAY).length >= 10) return fail('You’ve added ten companies today. Try again tomorrow.');
  const base = companySlug(name);
  let slug = base; let n = 1;
  while (state.companies.some((c) => c.slug === slug)) slug = `${base}-${++n}`;
  set({ companies: [...state.companies, { id: newId('rc'), slug, name, kind: d.kind, website: d.website.trim(), hidden: false, createdBy: v.member!.id, createdAt: new Date().toISOString() }] });
  return ok(slug);
}

export function saveReportCardReview(claimed: Viewer, companyId: string, d: ReviewDraft): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const a = access(v);
  if (!a.canReview) return fail('Sign in to write a review.');
  const company = state.companies.find((c) => c.id === companyId);
  if (!company || (company.hidden && !a.staff)) return fail('That company isn’t listed.');
  const problems = reviewProblems(d);
  if (problems.length) return fail(...problems);
  const me = v.member!.id;
  const now = new Date().toISOString();
  const fields = { stars: d.stars, transparency: d.transparency, paidOnTime: d.paidOnTime, wouldWorkAgain: d.wouldWorkAgain, body: d.body.trim(), yearWorked: d.yearWorked, showName: d.showName };
  const mine = state.reviews.find((r) => r.companyId === companyId && r.authorId === me);
  if (mine) {
    set({ reviews: state.reviews.map((r) => (r.id === mine.id ? { ...r, ...fields, updatedAt: now } : r)) });
    return ok(mine.id);
  }
  const id = newId('rr');
  set({ reviews: [...state.reviews, { id, companyId, authorId: me, ...fields, hidden: false, hiddenReason: '', createdAt: now, updatedAt: now }] });
  return ok(id);
}

export function deleteReportCardReview(claimed: Viewer, id: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const r = state.reviews.find((x) => x.id === id);
  if (!r || (r.authorId !== v.member?.id && !access(v).staff)) return fail('You can only delete your own review.');
  set({ reviews: state.reviews.filter((x) => x.id !== id) });
  return ok(true);
}

export function setReportCardReviewHidden(claimed: Viewer, id: string, hidden: boolean, reason = ''): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (!access(v).staff) return fail('Only the team can hide reviews.');
  if (!state.reviews.some((r) => r.id === id)) return fail('That review isn’t here.');
  set({ reviews: state.reviews.map((r) => (r.id === id ? { ...r, hidden, hiddenReason: hidden ? reason.trim().slice(0, 300) : '' } : r)) });
  return ok(true);
}

export function updateReportCardCompany(claimed: Viewer, id: string, e: CompanyEdit): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (!access(v).staff) return fail('Only the team can edit listings.');
  const problems = companyProblems(e);
  if (problems.length) return fail(...problems);
  const name = e.name.trim();
  if (state.companies.some((c) => c.id !== id && c.name.trim().toLowerCase() === name.toLowerCase() && c.kind === e.kind)) return fail('Another listing already has that name.');
  set({ companies: state.companies.map((c) => (c.id === id ? { ...c, name, kind: e.kind, website: e.website.trim(), hidden: e.hidden } : c)) });
  return ok(true);
}

export function saveReportCardGuide(claimed: Viewer, body: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (!access(v).staff) return fail('Only the team can edit the distribution guide.');
  if (body.length > 20000) return fail('Keep the guide to 20,000 characters.');
  set({ guide: body.trim() });
  return ok(true);
}
