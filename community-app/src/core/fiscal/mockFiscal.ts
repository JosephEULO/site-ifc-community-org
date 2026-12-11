/**
 * The preview's Fiscal Sponsorship, following the database's rules (supabase/migrations/20261116100000_fiscal_sponsorship.sql
 * and supabase/tests/fiscalSponsorship.test.ts). Saved in this browser only. Donations never charge anything here.
 */
import { store } from '../api/store';
import { adminStore } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import { canModerate, isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import type { MemberCard } from '../collab/types';
import {
  fiscalApplicationProblems, fiscalProjectProblems, fiscalSlug,
  type FiscalAccess, type FiscalApplication, type FiscalProject, type FiscalProjectEdit, type FiscalSettings, type FiscalStatus, type NewFiscalApplication,
} from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 100;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const card = (id: string | null): MemberCard | null => { const m = id ? store.byId(id) : undefined; return m ? { id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar } : null; };
const now = () => new Date().toISOString();
const DAY = 86_400_000;
let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

interface StoredApp extends Omit<FiscalApplication, 'applicant' | 'projectSlug'> { applicantId: string; decidedBy: string | null }
interface StoredProject extends Omit<FiscalProject, 'owner'> { ownerId: string | null; applicationId: string | null }
interface State { settings: FiscalSettings; applications: StoredApp[]; projects: StoredProject[] }

const DEFAULT_SETTINGS: FiscalSettings = {
  intro: 'The Collective can act as fiscal sponsor for members’ film projects, so donors can give through a nonprofit. Apply below; the team reviews every application.',
  feeTerms: 'Fee terms will be posted here before sponsorship opens.',
  donationsOn: false,
};
function sample(): State {
  const t = Date.now();
  return {
    settings: DEFAULT_SETTINGS,
    applications: [
      { id: 'fa-graveyard', applicantId: 'm-maya', projectTitle: 'Graveyard Shift', logline: 'A short about night-shift nurses and the hours nobody sees.', description: 'Narrative short, 14 minutes, shooting in a working hospital over four nights.', budgetUsd: 24000, timeline: 'Shoot in March, finish by September', status: 'approved', decisionNote: 'Welcome aboard.', createdAt: new Date(t - 20 * DAY).toISOString(), decidedAt: new Date(t - 15 * DAY).toISOString(), decidedBy: 'm-joseph' },
      { id: 'fa-answering', applicantId: 'm-amara', projectTitle: 'The Answering Machine', logline: 'A grief drama told through a mother’s saved voicemails.', description: '', budgetUsd: 9500, timeline: 'Development through spring', status: 'submitted', decisionNote: '', createdAt: new Date(t - 2 * DAY).toISOString(), decidedAt: null, decidedBy: null },
    ],
    projects: [
      { id: 'fp-graveyard', applicationId: 'fa-graveyard', ownerId: 'm-maya', slug: 'graveyard-shift', title: 'Graveyard Shift', logline: 'A short about night-shift nurses and the hours nobody sees.', description: 'A 14-minute narrative short shot over four nights in a working hospital, with a crew of eight Collective members. Donations cover location fees, insurance and the sound mix.', goalUsd: 24000, published: true, createdAt: new Date(t - 15 * DAY).toISOString() },
    ],
  };
}
const KEY = 'ifc-demo-fiscal-v1';
function load(): State { try { const raw = window.localStorage.getItem(KEY); if (raw) return { ...sample(), ...(JSON.parse(raw) as Partial<State>) }; } catch { /* fall through */ } return sample(); }
let state: State = load();
function set(next: Partial<State>) { state = { ...state, ...next }; try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
export function resetDemoFiscal() { state = sample(); try { window.localStorage.removeItem(KEY); } catch { /* ignore */ } }

const on = () => adminStore.isModuleOn('fiscal_sponsorship');
function access(v: Viewer): FiscalAccess {
  const superAdmin = isSuperAdmin(v);
  const visible = on() || superAdmin;
  return { on: on(), visible, canApply: visible && Boolean(v.member) && !v.member?.isAi, staff: superAdmin || (on() && canModerate(v)), superAdmin };
}
const shapeApp = (a: StoredApp): FiscalApplication => {
  const { applicantId, decidedBy: _d, ...rest } = a;
  return { ...rest, applicant: card(applicantId), projectSlug: state.projects.find((p) => p.applicationId === a.id)?.slug ?? null };
};
const shapeProject = (p: StoredProject): FiscalProject => { const { ownerId, applicationId: _a, ...rest } = p; return { ...rest, owner: card(ownerId) }; };

export function fiscalAccess(claimed: Viewer): Promise<FiscalAccess> { return delay(access(trusted(claimed))); }

export function getFiscalSettings(claimed: Viewer): Promise<FiscalSettings | null> {
  return delay(access(trusted(claimed)).visible ? state.settings : null);
}

export function listFiscalProjects(claimed: Viewer): Promise<FiscalProject[]> {
  const v = trusted(claimed);
  const a = access(v);
  if (!a.visible) return delay([]);
  return delay(state.projects.filter((p) => p.published || p.ownerId === v.member?.id || a.staff).sort((x, y) => y.createdAt.localeCompare(x.createdAt)).map(shapeProject));
}

export function getFiscalProject(claimed: Viewer, slug: string): Promise<FiscalProject | null> {
  const v = trusted(claimed);
  const a = access(v);
  const p = state.projects.find((x) => x.slug === slug);
  return delay(a.visible && p && (p.published || p.ownerId === v.member?.id || a.staff) ? shapeProject(p) : null);
}

/** The viewer's own applications, newest first. */
export function myFiscalApplications(claimed: Viewer): Promise<FiscalApplication[]> {
  const v = trusted(claimed);
  if (!access(v).visible || !v.member) return delay([]);
  return delay(state.applications.filter((a) => a.applicantId === v.member!.id).sort((x, y) => y.createdAt.localeCompare(x.createdAt)).map(shapeApp));
}

/** Every application, for staff: waiting ones first. */
export function reviewFiscalApplications(claimed: Viewer): Promise<FiscalApplication[]> {
  const v = trusted(claimed);
  if (!access(v).staff) return delay([]);
  const rank = (s: FiscalStatus) => (s === 'submitted' ? 0 : 1);
  return delay([...state.applications].sort((x, y) => rank(x.status) - rank(y.status) || y.createdAt.localeCompare(x.createdAt)).map(shapeApp));
}

export function submitFiscalApplication(claimed: Viewer, input: NewFiscalApplication): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  if (!v.member || v.member.isAi) return fail('Sign in to apply.');
  if (!access(v).visible) return fail('Fiscal sponsorship isn’t open yet.');
  const problems = fiscalApplicationProblems(input);
  if (problems.length) return fail(...problems);
  if (state.applications.filter((a) => a.applicantId === v.member!.id && a.status === 'submitted').length >= 3) return fail('You have three applications waiting already. The team will get to them soon.');
  const id = newId('fa');
  set({ applications: [...state.applications, {
    id, applicantId: v.member.id, projectTitle: input.projectTitle.trim(), logline: input.logline.trim(), description: input.description.trim(), budgetUsd: input.budgetUsd,
    timeline: input.timeline.trim(), status: 'submitted', decisionNote: '', createdAt: now(), decidedAt: null, decidedBy: null,
  }] });
  return ok(id);
}

export function withdrawFiscalApplication(claimed: Viewer, id: string): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const a = state.applications.find((x) => x.id === id);
  if (!a || a.applicantId !== v.member?.id || a.status !== 'submitted') return fail('That application can’t be withdrawn.');
  set({ applications: state.applications.map((x) => (x.id === id ? { ...x, status: 'withdrawn' } : x)) });
  return ok(true);
}

export function decideFiscalApplication(claimed: Viewer, id: string, decision: 'approved' | 'declined', note = ''): Promise<WriteResult<string | null>> {
  const v = trusted(claimed);
  if (!access(v).staff) return fail('Only the team can review applications.');
  const a = state.applications.find((x) => x.id === id);
  if (!a) return fail('That application isn’t here.');
  if (a.status !== 'submitted') return fail('That application was already decided.');
  const applications = state.applications.map((x) => (x.id === id ? { ...x, status: decision, decisionNote: note.trim().slice(0, 1000), decidedAt: now(), decidedBy: v.member!.id } : x));
  let slug: string | null = null;
  let projects = state.projects;
  if (decision === 'approved') {
    const base = fiscalSlug(a.projectTitle);
    slug = base;
    for (let n = 2; projects.some((p) => p.slug === slug); n++) slug = `${base}-${n}`;
    projects = [...projects, { id: newId('fp'), applicationId: a.id, ownerId: a.applicantId, slug, title: a.projectTitle, logline: a.logline, description: a.description, goalUsd: a.budgetUsd, published: true, createdAt: now() }];
  }
  set({ applications, projects });
  adminStore.log({ actorId: v.member!.id, area: 'site', summary: `Fiscal sponsorship application ${decision}: ${a.projectTitle}` });
  return ok(slug);
}

export function updateFiscalProject(claimed: Viewer, id: string, edit: FiscalProjectEdit): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const p = state.projects.find((x) => x.id === id);
  if (!p || !access(v).visible || (p.ownerId !== v.member?.id && !access(v).staff)) return fail('Only the project’s filmmaker or the team can edit this page.');
  const problems = fiscalProjectProblems(edit);
  if (problems.length) return fail(...problems);
  set({ projects: state.projects.map((x) => (x.id === id ? { ...x, title: edit.title.trim(), logline: edit.logline.trim(), description: edit.description.trim(), goalUsd: edit.goalUsd, published: edit.published } : x)) });
  return ok(true);
}

export function saveFiscalSettings(claimed: Viewer, next: FiscalSettings): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  if (!isSuperAdmin(v)) return fail('Only the Super Admin can change these settings.');
  if (!next.feeTerms.trim()) return fail('Write the fee terms (they can say they’re coming soon).');
  if (next.intro.length > 2000 || next.feeTerms.length > 4000) return fail('That’s too long to save.');
  set({ settings: { intro: next.intro.trim(), feeTerms: next.feeTerms.trim(), donationsOn: next.donationsOn } });
  adminStore.log({ actorId: v.member!.id, area: 'site', summary: 'Changed the fiscal sponsorship settings' });
  return ok(true);
}

/**
 * A donation. Payments are switched off site-wide, so this never charges: it says why. When donations open (Super
 * Admin, after approval and with Stripe set up) this is where the checkout starts.
 */
export function startFiscalDonation(claimed: Viewer, projectId: string, amountUsd: number): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  if (!access(v).visible || !state.projects.some((p) => p.id === projectId)) return fail('That project isn’t available.');
  if (!Number.isInteger(amountUsd) || amountUsd < 1) return fail('Choose an amount.');
  if (!state.settings.donationsOn) return fail('Donations open once the Collective’s nonprofit status is approved.');
  return fail('This is the preview: nothing is charged here.');
}
