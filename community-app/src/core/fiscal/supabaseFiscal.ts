/**
 * Fiscal Sponsorship on the real backend. Row-level security and the functions in
 * supabase/migrations/20261116100000_fiscal_sponsorship.sql decide everything; these only shape rows.
 */
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../api/supabaseClient';
import { pictureSrc } from '../api/supabaseApi';
import type { WriteResult } from '../profile/schema';
import type { MemberCard } from '../collab/types';
import type * as Mock from './mockFiscal';
import { fiscalApplicationProblems, fiscalProjectProblems, type FiscalApplication, type FiscalProject, type FiscalSettings } from './types';

const db = () => supabase();
const fail = <T,>(e: PostgrestError | string | null | undefined): WriteResult<T> => ({ ok: false, errors: [typeof e === 'string' ? e : e?.message ?? 'That didn’t work. Try again.'] });
interface CardRow { id: string; handle: string; display_name: string; avatar: { url?: string; path?: string } | null }
const toCard = (r: CardRow | null | undefined): MemberCard | null => r ? { id: r.id, handle: r.handle, displayName: r.display_name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: r.display_name, src: pictureSrc(r.avatar) } } : null;
const PERSON = 'id, handle, display_name, avatar';

interface AppRow { id: string; project_title: string; logline: string; description: string; budget_usd: number; timeline: string; status: FiscalApplication['status']; decision_note: string; created_at: string; decided_at: string | null; applicant: CardRow | null; project: { slug: string } | { slug: string }[] | null }
const APP = `id, project_title, logline, description, budget_usd, timeline, status, decision_note, created_at, decided_at, applicant:profiles!fiscal_applications_applicant_id_fkey(${PERSON}), project:fiscal_projects(slug)`;
const toApp = (r: AppRow): FiscalApplication => {
  const project = Array.isArray(r.project) ? r.project[0] : r.project;
  return { id: r.id, applicant: toCard(r.applicant), projectTitle: r.project_title, logline: r.logline, description: r.description, budgetUsd: r.budget_usd, timeline: r.timeline,
    status: r.status, decisionNote: r.decision_note, createdAt: r.created_at, decidedAt: r.decided_at, projectSlug: project?.slug ?? null };
};
interface ProjectRow { id: string; slug: string; title: string; logline: string; description: string; goal_usd: number | null; published: boolean; created_at: string; owner: CardRow | null }
const PROJECT = `id, slug, title, logline, description, goal_usd, published, created_at, owner:profiles!fiscal_projects_owner_id_fkey(${PERSON})`;
const toProject = (r: ProjectRow): FiscalProject => ({ id: r.id, slug: r.slug, title: r.title, logline: r.logline, description: r.description, goalUsd: r.goal_usd, published: r.published, createdAt: r.created_at, owner: toCard(r.owner) });

export const fiscalAccess: typeof Mock.fiscalAccess = async (claimed) => {
  const [mod, settings] = await Promise.all([
    db().from('community_modules').select('enabled').eq('id', 'fiscal_sponsorship').maybeSingle<{ enabled: boolean }>(),
    db().from('fiscal_settings').select('id').maybeSingle(),
  ]);
  const on = Boolean(mod.data?.enabled);
  const role = claimed.member?.platformRole;
  const superAdmin = role === 'super_admin';
  const visible = Boolean(settings.data) || on;
  return { on, visible, canApply: visible && Boolean(claimed.member) && !claimed.member?.isAi, staff: superAdmin || (on && role === 'moderator'), superAdmin };
};

export const getFiscalSettings: typeof Mock.getFiscalSettings = async () => {
  const { data } = await db().from('fiscal_settings').select('intro, fee_terms, donations_on').maybeSingle<{ intro: string; fee_terms: string; donations_on: boolean }>();
  return data ? { intro: data.intro, feeTerms: data.fee_terms, donationsOn: data.donations_on } : null;
};

export const listFiscalProjects: typeof Mock.listFiscalProjects = async () => {
  const { data } = await db().from('fiscal_projects').select(PROJECT).order('created_at', { ascending: false });
  return ((data ?? []) as unknown as ProjectRow[]).map(toProject);
};

export const getFiscalProject: typeof Mock.getFiscalProject = async (_claimed, slug) => {
  const { data } = await db().from('fiscal_projects').select(PROJECT).eq('slug', slug).maybeSingle();
  return data ? toProject(data as unknown as ProjectRow) : null;
};

export const myFiscalApplications: typeof Mock.myFiscalApplications = async (claimed) => {
  if (!claimed.member) return [];
  const { data } = await db().from('fiscal_applications').select(APP).eq('applicant_id', claimed.member.id).order('created_at', { ascending: false });
  return ((data ?? []) as unknown as AppRow[]).map(toApp);
};

export const reviewFiscalApplications: typeof Mock.reviewFiscalApplications = async () => {
  const { data } = await db().from('fiscal_applications').select(APP).order('created_at', { ascending: false });
  const rows = ((data ?? []) as unknown as AppRow[]).map(toApp);
  return rows.sort((a, b) => Number(a.status !== 'submitted') - Number(b.status !== 'submitted'));
};

export const submitFiscalApplication: typeof Mock.submitFiscalApplication = async (_claimed, a) => {
  const problems = fiscalApplicationProblems(a);
  if (problems.length) return { ok: false, errors: problems };
  const { data, error } = await db().rpc('submit_fiscal_application', {
    project_title: a.projectTitle, logline: a.logline, description: a.description, budget_usd: a.budgetUsd, timeline: a.timeline,
    copyright_confirmed: a.copyrightConfirmed, charitable_use_confirmed: a.charitableUseConfirmed, fee_terms_accepted: a.feeTermsAccepted,
  });
  return error ? fail(error) : { ok: true, value: data as string };
};

export const withdrawFiscalApplication: typeof Mock.withdrawFiscalApplication = async (_claimed, id) => {
  const { error } = await db().rpc('withdraw_fiscal_application', { application: id });
  return error ? fail(error) : { ok: true, value: true };
};

export const decideFiscalApplication: typeof Mock.decideFiscalApplication = async (_claimed, id, decision, note = '') => {
  const { data, error } = await db().rpc('decide_fiscal_application', { application: id, decision, note });
  if (error) return fail(error);
  if (!data) return { ok: true, value: null };
  const { data: p } = await db().from('fiscal_projects').select('slug').eq('id', data as string).maybeSingle<{ slug: string }>();
  return { ok: true, value: p?.slug ?? null };
};

export const updateFiscalProject: typeof Mock.updateFiscalProject = async (_claimed, id, e) => {
  const problems = fiscalProjectProblems(e);
  if (problems.length) return { ok: false, errors: problems };
  const { error } = await db().rpc('update_fiscal_project', { project: id, title: e.title, logline: e.logline, description: e.description, goal_usd: e.goalUsd, published: e.published });
  return error ? fail(error) : { ok: true, value: true };
};

export const saveFiscalSettings: typeof Mock.saveFiscalSettings = async (_claimed, s: FiscalSettings) => {
  const { error } = await db().rpc('save_fiscal_settings', { intro: s.intro, fee_terms: s.feeTerms, donations_on: s.donationsOn });
  return error ? fail(error) : { ok: true, value: true };
};

/** Payments are switched off site-wide: no checkout runs. When donations open, the Stripe checkout starts here. */
export const startFiscalDonation: typeof Mock.startFiscalDonation = async () => {
  const s = await getFiscalSettings({ member: null } as never);
  if (!s?.donationsOn) return fail('Donations open once the Collective’s nonprofit status is approved.');
  return fail('Donations aren’t connected to payments yet.');
};
