/** Fiscal Sponsorship (Joey, 2026-11-16: built switched off until the Collective's nonprofit status is approved). */
import { fmtMoney, t } from '@/core/i18n';
import type { MemberCard } from '../collab/types';

export type FiscalStatus = 'submitted' | 'approved' | 'declined' | 'withdrawn';

export interface FiscalSettings {
  intro: string;
  /** Written by the Super Admin; applicants accept these. */
  feeTerms: string;
  /** Closed until the Super Admin opens them after approval, with payments set up. */
  donationsOn: boolean;
}

export interface FiscalApplication {
  id: string;
  applicant: MemberCard | null;
  projectTitle: string;
  logline: string;
  description: string;
  budgetUsd: number;
  timeline: string;
  status: FiscalStatus;
  decisionNote: string;
  createdAt: string;
  decidedAt: string | null;
  /** The project's page once approved. */
  projectSlug: string | null;
}

export interface NewFiscalApplication {
  projectTitle: string;
  logline: string;
  description: string;
  budgetUsd: number;
  timeline: string;
  copyrightConfirmed: boolean;
  charitableUseConfirmed: boolean;
  feeTermsAccepted: boolean;
}

export interface FiscalProject {
  id: string;
  slug: string;
  title: string;
  logline: string;
  description: string;
  goalUsd: number | null;
  published: boolean;
  owner: MemberCard | null;
  createdAt: string;
}

export interface FiscalProjectEdit { title: string; logline: string; description: string; goalUsd: number | null; published: boolean }

/** What the module lets this viewer do. */
export interface FiscalAccess {
  /** The module is switched on. */
  on: boolean;
  /** Can see the pages (everyone while on; only the Super Admin while off). */
  visible: boolean;
  canApply: boolean;
  /** Moderators (while on) and the Super Admin review applications. */
  staff: boolean;
  superAdmin: boolean;
}

/** Same limits as the database (20261116100000_fiscal_sponsorship.sql). */
export function fiscalApplicationProblems(a: NewFiscalApplication): string[] {
  const out: string[] = [];
  const title = a.projectTitle.trim();
  if (title.length < 3 || title.length > 120) out.push(t('core:Fiscal.title'));
  const logline = a.logline.trim();
  if (logline.length < 10 || logline.length > 300) out.push(t('core:Fiscal.logline'));
  if (a.description.trim().length > 4000) out.push(t('core:Fiscal.description'));
  if (!Number.isInteger(a.budgetUsd) || a.budgetUsd < 1 || a.budgetUsd > 10_000_000) out.push(t('core:Fiscal.budget'));
  if (a.timeline.trim().length > 500) out.push(t('core:Fiscal.timeline'));
  if (!a.copyrightConfirmed || !a.charitableUseConfirmed || !a.feeTermsAccepted) out.push(t('core:Fiscal.confirm'));
  return out;
}

export function fiscalProjectProblems(p: FiscalProjectEdit): string[] {
  const out: string[] = [];
  if (p.title.trim().length < 3 || p.title.trim().length > 120) out.push(t('core:Fiscal.title'));
  if (p.logline.trim().length < 10 || p.logline.trim().length > 300) out.push(t('core:Fiscal.logline'));
  if (p.description.trim().length > 4000) out.push(t('core:Fiscal.description'));
  if (p.goalUsd !== null && (!Number.isInteger(p.goalUsd) || p.goalUsd < 1 || p.goalUsd > 10_000_000)) out.push(t('core:Fiscal.goal'));
  return out;
}

export const fiscalSlug = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'project';
/** Whole dollars: "$12,000" in English, the language's own form elsewhere. */
export const usd = (n: number) => fmtMoney(n, 'USD', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
