/**
 * The preview's newsletter, push settings and service settings, following the database's rules
 * (supabase/tests/servicesNewsletterPush.test.ts). Kept in this browser only; nothing is ever sent.
 */
import { adminStore } from '../api/adminStore';
import { demoSavedKeyNames } from '../apiKeys/demoSaved';
import { buildViewer } from '../api/mockApi';
import { store } from '../api/store';
import { isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { draftProblems, STATUS_PAGE_PATTERN, type MyNewsletter, type NewsletterIssue, type NewsletterStatus, type PushAdminStatus, type PushConfig, type ServiceSettings } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 100;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);

interface State { issues: NewsletterIssue[]; optIn: Record<string, boolean>; push: Record<string, boolean>; uptimeStatusUrl: string | null; dailyCap: number; keys: { brevo: boolean; onesignal: boolean } }
const sample = (): State => ({ issues: [], optIn: {}, push: {}, uptimeStatusUrl: null, dailyCap: 280, keys: { brevo: false, onesignal: false } });
const KEY = 'ifc-demo-outreach-v1';
function load(): State { try { const raw = window.localStorage.getItem(KEY); if (raw) return { ...sample(), ...(JSON.parse(raw) as Partial<State>) }; } catch { /* fall through */ } return sample(); }
let state: State = load();
function set(next: Partial<State>) { state = { ...state, ...next }; try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
export function resetDemoOutreach() { state = sample(); try { window.localStorage.removeItem(KEY); } catch { /* ignore */ } }
/** The preview has no API keys to save, so tests and the demo say which are "saved". */
export function setDemoServiceKeys(keys: Partial<State['keys']>) { set({ keys: { ...state.keys, ...keys } }); }

const has = (names: string[]) => { const saved = new Set(demoSavedKeyNames()); return names.every((n) => saved.has(n)); };
const brevoKeys = () => state.keys.brevo || has(['BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME']);
const oneSignalKeys = () => state.keys.onesignal || has(['ONESIGNAL_APP_ID', 'ONESIGNAL_API_KEY']);
const ONLY_ADMIN = 'Only the Super Admin writes and sends the newsletter.';
// On by default (Joey 2026-11-16): every real member gets it unless they turned it off. Never AI accounts or demo people.
const getsNewsletter = (m: { id: string; isAi?: boolean; isDemo?: boolean; deletedAt?: string } | null | undefined) =>
  Boolean(m && !m.deletedAt && !m.isAi && !m.isDemo && state.optIn[m.id] !== false);
const subscribers = () => store.all().filter(getsNewsletter).length;
function status(): NewsletterStatus {
  return { moduleOn: adminStore.isModuleOn('newsletter'), keysSaved: brevoKeys(), subscribers: subscribers(), dailyCap: state.dailyCap, sentToday: 0,
    waiting: state.issues.reduce((n, i) => n + i.waiting, 0), issues: [...state.issues].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
}

export function newsletterAdminStatus(claimed: Viewer): Promise<NewsletterStatus | null> {
  return delay(isSuperAdmin(trusted(claimed)) ? status() : null);
}

export function saveNewsletterDraft(claimed: Viewer, id: string | null, subject: string, body: string): Promise<WriteResult<NewsletterStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(ONLY_ADMIN);
  const problems = draftProblems(subject, body);
  if (problems.length) return fail(...problems);
  const now = new Date().toISOString();
  if (!id) {
    const issue: NewsletterIssue = { id: `nl-${Date.now().toString(36)}`, subject: subject.trim(), body: body.trim(), status: 'draft', testSent: false, testWaiting: false, recipients: 0, sent: 0, failed: 0, waiting: 0, createdAt: now, updatedAt: now, queuedAt: null, finishedAt: null };
    set({ issues: [issue, ...state.issues] });
  } else {
    const cur = state.issues.find((i) => i.id === id);
    if (!cur) return fail('That newsletter isn’t there any more.');
    if (cur.status !== 'draft') return fail('That newsletter has been sent, so it can’t be changed.');
    const changed = cur.subject !== subject.trim() || cur.body !== body.trim();
    set({ issues: state.issues.map((i) => (i.id === id ? { ...i, subject: subject.trim(), body: body.trim(), updatedAt: now, testSent: changed ? false : i.testSent } : i)) });
  }
  return ok(status());
}

export function deleteNewsletterDraft(claimed: Viewer, id: string): Promise<WriteResult<NewsletterStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(ONLY_ADMIN);
  if (state.issues.some((i) => i.id === id && i.status !== 'draft')) return fail('Only drafts can be deleted.');
  set({ issues: state.issues.filter((i) => i.id !== id) });
  return ok(status());
}

export function sendNewsletterTest(claimed: Viewer, id: string): Promise<WriteResult<NewsletterStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(ONLY_ADMIN);
  if (!adminStore.isModuleOn('newsletter')) return fail('Switch the Newsletter on in Admin, Modules first.');
  if (!state.issues.some((i) => i.id === id && i.status === 'draft')) return fail('Only a draft can be tested.');
  // The preview sends nothing: the test copy counts as arrived.
  set({ issues: state.issues.map((i) => (i.id === id ? { ...i, testSent: true } : i)) });
  return ok(status());
}

export function sendNewsletter(claimed: Viewer, id: string): Promise<WriteResult<NewsletterStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(ONLY_ADMIN);
  if (!adminStore.isModuleOn('newsletter')) return fail('Switch the Newsletter on in Admin, Modules first.');
  const cur = state.issues.find((i) => i.id === id);
  if (!cur || cur.status !== 'draft') return fail('That newsletter has already been sent.');
  if (!cur.testSent) return fail('Send yourself a test copy first, and send this once it has arrived.');
  const n = subscribers();
  if (!n) return fail('Every member has turned the newsletter off, so there is no one to send it to.');
  // The preview sends nothing: the issue shows as sending, with every copy waiting.
  set({ issues: state.issues.map((i) => (i.id === id ? { ...i, status: 'sending', body: null, recipients: n, waiting: n, queuedAt: new Date().toISOString() } : i)) });
  return ok(status());
}

export function cancelNewsletter(claimed: Viewer, id: string): Promise<WriteResult<NewsletterStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(ONLY_ADMIN);
  if (!state.issues.some((i) => i.id === id && i.status === 'sending')) return fail('Only a newsletter that is still sending can be stopped.');
  set({ issues: state.issues.map((i) => (i.id === id ? { ...i, status: 'cancelled', waiting: 0, finishedAt: new Date().toISOString() } : i)) });
  return ok(status());
}

export function myNewsletter(claimed: Viewer): Promise<MyNewsletter> {
  const v = trusted(claimed);
  return delay({ optIn: getsNewsletter(v.member), available: adminStore.isModuleOn('newsletter') });
}

export function setNewsletterOptIn(claimed: Viewer, optIn: boolean): Promise<WriteResult<boolean>> {
  const v = trusted(claimed);
  if (!v.member) return fail('Sign in to change your newsletter setting.');
  set({ optIn: { ...state.optIn, [v.member.id]: optIn } });
  return ok(optIn);
}

export function unsubscribeNewsletter(token: string): Promise<boolean> { return delay(token.length >= 32); }

export function serviceSettings(claimed: Viewer): Promise<ServiceSettings | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  return delay({ uptimeStatusUrl: state.uptimeStatusUrl, newsletterDailyCap: state.dailyCap, brevoKeysSaved: brevoKeys(), oneSignalKeysSaved: oneSignalKeys() });
}

export async function saveServiceSettings(claimed: Viewer, patch: Partial<Pick<ServiceSettings, 'uptimeStatusUrl' | 'newsletterDailyCap'>>): Promise<WriteResult<ServiceSettings>> {
  if (!isSuperAdmin(trusted(claimed))) return fail('Only the Super Admin changes these settings.');
  if ('uptimeStatusUrl' in patch) {
    const url = (patch.uptimeStatusUrl ?? '').trim();
    if (url && (url.length > 300 || !STATUS_PAGE_PATTERN.test(url))) return fail('Paste the status page’s full address, starting with https://.');
    set({ uptimeStatusUrl: url || null });
  }
  if ('newsletterDailyCap' in patch) {
    const cap = Number(patch.newsletterDailyCap);
    if (!Number.isInteger(cap) || cap < 1 || cap > 300) return fail('The daily limit is a number from 1 to 300 (Brevo’s free plan sends 300 a day).');
    set({ dailyCap: cap });
  }
  return ok((await serviceSettings(claimed))!);
}

export function pushConfig(claimed: Viewer): Promise<PushConfig> {
  const v = trusted(claimed);
  const on = adminStore.isModuleOn('push_notifications');
  // The preview has no OneSignal app, so it never offers the browser prompt.
  return delay({ available: on && oneSignalKeys(), appId: null, optIn: Boolean(v.member && state.push[v.member.id]) });
}

export function setPushOptIn(claimed: Viewer, optIn: boolean): Promise<WriteResult<boolean>> {
  const v = trusted(claimed);
  if (!v.member) return fail('Sign in to change your notification settings.');
  if (optIn && !adminStore.isModuleOn('push_notifications')) return fail('Phone and browser notifications aren’t switched on yet.');
  set({ push: { ...state.push, [v.member.id]: optIn } });
  return ok(optIn);
}

export function pushAdminStatus(claimed: Viewer): Promise<PushAdminStatus | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  return delay({ moduleOn: adminStore.isModuleOn('push_notifications'), keysSaved: oneSignalKeys(), membersOptedIn: Object.values(state.push).filter(Boolean).length, sentToday: 0, failedToday: 0, waiting: 0 });
}
