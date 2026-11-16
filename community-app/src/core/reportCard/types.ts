/** Distributor report card (Joey's build queue, 2026-11-16): members rate the companies they've worked with. */
import { t } from '@/core/i18n';
import type { MemberCard } from '../collab/types';

export type CompanyKind = 'distributor' | 'festival' | 'sales_agent' | 'aggregator';
export const COMPANY_KINDS: { id: CompanyKind; label: string; plural: string }[] = (['distributor', 'festival', 'sales_agent', 'aggregator'] as const).map((id) => ({
  id,
  get label() { return t(`core:Labels.company.${id}`); },
  get plural() { return t(`core:Labels.companyPlural.${id}`); },
}));
export const kindLabel = (k: CompanyKind) => COMPANY_KINDS.find((x) => x.id === k)?.label ?? t('core:Labels.company.other');

export type PaidOnTime = 'yes' | 'late' | 'never' | 'not_applicable';
export const PAID_LABEL: Record<PaidOnTime, string> = {
  get yes() { return t('core:Labels.paid.yes'); },
  get late() { return t('core:Labels.paid.late'); },
  get never() { return t('core:Labels.paid.never'); },
  get not_applicable() { return t('core:Labels.paid.notApplicable'); },
};

/** What the module lets this viewer do. */
export interface ReportCardAccess {
  on: boolean;
  /** Signed-in members while it's on; the Super Admin always. */
  visible: boolean;
  canReview: boolean;
  /** Moderators (while on) and the Super Admin. */
  staff: boolean;
  superAdmin: boolean;
}

export interface ReportCardCompany {
  id: string;
  slug: string;
  name: string;
  kind: CompanyKind;
  website: string;
  hidden: boolean;
  reviewCount: number;
  avgStars: number | null;
  avgTransparency: number | null;
  /** Of reviews where money was owed. */
  paidOnTimePct: number | null;
  wouldWorkAgainPct: number | null;
  myReview: boolean;
}

export interface ReportCardReview {
  id: string;
  stars: number;
  transparency: number;
  paidOnTime: PaidOnTime;
  wouldWorkAgain: boolean;
  body: string;
  yearWorked: number | null;
  showName: boolean;
  hidden: boolean;
  /** Only the author and the team see it. */
  hiddenReason: string;
  createdAt: string;
  updatedAt: string;
  mine: boolean;
  /** null when the author kept their name off it (the team still sees it). */
  author: MemberCard | null;
}

export interface ReviewDraft {
  stars: number;
  transparency: number;
  paidOnTime: PaidOnTime;
  wouldWorkAgain: boolean;
  body: string;
  yearWorked: number | null;
  showName: boolean;
}

export interface CompanyDraft { name: string; kind: CompanyKind; website: string }
export interface CompanyEdit extends CompanyDraft { hidden: boolean }

/** Same limits as the database (20261116233000_distributor_report_card.sql). */
export function reviewProblems(r: ReviewDraft): string[] {
  const out: string[] = [];
  if (!Number.isInteger(r.stars) || r.stars < 1 || r.stars > 5 || !Number.isInteger(r.transparency) || r.transparency < 1 || r.transparency > 5) out.push(t('core:ReportCard.rating'));
  const len = r.body.trim().length;
  if (len < 20 || len > 2000) out.push(t('core:ReportCard.review'));
  if (r.yearWorked !== null && (!Number.isInteger(r.yearWorked) || r.yearWorked < 1950 || r.yearWorked > 2100)) out.push(t('core:ReportCard.year'));
  return out;
}

export function companyProblems(c: CompanyDraft): string[] {
  const out: string[] = [];
  const len = c.name.trim().length;
  if (len < 2 || len > 120) out.push(t('core:ReportCard.name'));
  const w = c.website.trim();
  if (w && (!/^https?:\/\/\S+$/.test(w) || w.length > 300)) out.push(t('core:ReportCard.website'));
  return out;
}

export const companySlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'company';
