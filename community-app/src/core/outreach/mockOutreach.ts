/**
 * The preview's newsletter, push settings and service settings, following the database's rules
 * (supabase/tests/servicesNewsletterPush.test.ts). Kept in this browser only; nothing is ever sent.
 */
import { adminStore } from '../api/adminStore';
import { demoSavedKeyNames } from '../apiKeys/demoSaved';
import { buildViewer, getEvents, getFeed } from '../api/mockApi';
import { store } from '../api/store';
import { isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { t } from '@/core/i18n';
import { draftProblems, looksLikeEmail, MAX_NEWSLETTER_CARDS, type NewsletterCard, type NewsletterCardChoices, STATUS_PAGE_PATTERN, type MyNewsletter, type NewsletterIssue, type NewsletterSignupConfig, type NewsletterStatus, type NewsletterVisitor, type NewsletterSubscriber, type NewsletterSubscriberPage, SUBSCRIBERS_PAGE_SIZE, type PushAdminStatus, type PushConfig, type ServiceSettings } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 100;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);

type DemoVisitor = NewsletterVisitor & { token: string | null };
interface State { cards: Record<string, NewsletterCard[]>; issues: NewsletterIssue[]; optIn: Record<string, boolean>; push: Record<string, boolean>; noCalls?: Record<string, boolean>; uptimeStatusUrl: string | null; dailyCap: number; confirmCap: number; keys: { brevo: boolean; onesignal: boolean }; visitors: DemoVisitor[]; removedSubscribers: string[] }
const sample = (): State => ({ cards: {}, issues: [], optIn: {}, push: {}, uptimeStatusUrl: null, dailyCap: 280, confirmCap: 50, keys: { brevo: false, onesignal: false }, visitors: [], removedSubscribers: [] });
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
// Errors are worded when they're shown (in the viewer's language), never at module level.
const onlyAdmin = () => t('outreach:Errors.onlyAdmin');
// On by default (Joey 2026-11-16): every real member gets it unless they turned it off. Never AI accounts or demo people.
const getsNewsletter = (m: { id: string; isAi?: boolean; isDemo?: boolean; deletedAt?: string } | null | undefined) =>
  Boolean(m && !m.deletedAt && !m.isAi && !m.isDemo && state.optIn[m.id] !== false);
const memberSubscribers = () => store.all().filter(getsNewsletter).length;
const visitorSubscribers = () => state.visitors.filter((v) => v.confirmedAt).length;
const subscribers = () => memberSubscribers() + visitorSubscribers();
// Open only with the Newsletter on and the "I'm human" check on (file 56).
const signupOn = () => adminStore.isModuleOn('newsletter') && adminStore.isModuleOn('turnstile') && adminStore.isModuleOn('newsletter_signup');
function status(): NewsletterStatus {
  return { moduleOn: adminStore.isModuleOn('newsletter'), keysSaved: brevoKeys(), subscribers: subscribers(), signupOn: signupOn(),
    memberSubscribers: memberSubscribers(), visitorSubscribers: visitorSubscribers(), visitorsWaiting: state.visitors.filter((v) => !v.confirmedAt).length,
    dailyCap: state.dailyCap, confirmsToday: 0, confirmCap: state.confirmCap, sentToday: 0,
    waiting: state.issues.reduce((n, i) => n + i.waiting, 0), issues: [...state.issues].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
}

export function newsletterAdminStatus(claimed: Viewer): Promise<NewsletterStatus | null> {
  return delay(isSuperAdmin(trusted(claimed)) ? status() : null);
}

export function saveNewsletterDraft(claimed: Viewer, id: string | null, subject: string, body: string): Promise<WriteResult<NewsletterStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(onlyAdmin());
  const problems = draftProblems(subject, body);
  if (problems.length) return fail(...problems);
  const now = new Date().toISOString();
  if (!id) {
    const issue: NewsletterIssue = { id: `nl-${Date.now().toString(36)}`, subject: subject.trim(), body: body.trim(), status: 'draft', testSent: false, testWaiting: false, recipients: 0, sent: 0, failed: 0, waiting: 0, createdAt: now, updatedAt: now, queuedAt: null, finishedAt: null };
    set({ issues: [issue, ...state.issues] });
  } else {
    const cur = state.issues.find((i) => i.id === id);
    if (!cur) return fail(t('outreach:Errors.gone'));
    if (cur.status !== 'draft') return fail(t('outreach:Errors.sentNoChange'));
    const changed = cur.subject !== subject.trim() || cur.body !== body.trim();
    set({ issues: state.issues.map((i) => (i.id === id ? { ...i, subject: subject.trim(), body: body.trim(), updatedAt: now, testSent: changed ? false : i.testSent } : i)) });
  }
  return ok(status());
}

export function deleteNewsletterDraft(claimed: Viewer, id: string): Promise<WriteResult<NewsletterStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(onlyAdmin());
  if (state.issues.some((i) => i.id === id && i.status !== 'draft')) return fail(t('outreach:Errors.onlyDrafts'));
  set({ issues: state.issues.filter((i) => i.id !== id) });
  return ok(status());
}

export function sendNewsletterTest(claimed: Viewer, id: string): Promise<WriteResult<NewsletterStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(onlyAdmin());
  if (!adminStore.isModuleOn('newsletter')) return fail(t('outreach:Errors.moduleFirst'));
  if (!state.issues.some((i) => i.id === id && i.status === 'draft')) return fail(t('outreach:Errors.onlyDraftTest'));
  // The preview sends nothing: the test copy counts as arrived.
  set({ issues: state.issues.map((i) => (i.id === id ? { ...i, testSent: true } : i)) });
  return ok(status());
}

export function sendNewsletter(claimed: Viewer, id: string): Promise<WriteResult<NewsletterStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(onlyAdmin());
  if (!adminStore.isModuleOn('newsletter')) return fail(t('outreach:Errors.moduleFirst'));
  const cur = state.issues.find((i) => i.id === id);
  if (!cur || cur.status !== 'draft') return fail(t('outreach:Errors.alreadySent'));
  if (!cur.testSent) return fail(t('outreach:Errors.testFirst'));
  const n = subscribers();
  if (!n) return fail(t('outreach:Errors.noOne'));
  // The preview sends nothing: the issue shows as sending, with every copy waiting.
  set({ issues: state.issues.map((i) => (i.id === id ? { ...i, status: 'sending', body: null, recipients: n, waiting: n, queuedAt: new Date().toISOString() } : i)) });
  return ok(status());
}

export function cancelNewsletter(claimed: Viewer, id: string): Promise<WriteResult<NewsletterStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(onlyAdmin());
  if (!state.issues.some((i) => i.id === id && i.status === 'sending')) return fail(t('outreach:Errors.onlySending'));
  set({ issues: state.issues.map((i) => (i.id === id ? { ...i, status: 'cancelled', waiting: 0, finishedAt: new Date().toISOString() } : i)) });
  return ok(status());
}

export function myNewsletter(claimed: Viewer): Promise<MyNewsletter> {
  const v = trusted(claimed);
  return delay({ optIn: getsNewsletter(v.member), available: adminStore.isModuleOn('newsletter') });
}

export function setNewsletterOptIn(claimed: Viewer, optIn: boolean): Promise<WriteResult<boolean>> {
  const v = trusted(claimed);
  if (!v.member) return fail(t('outreach:Errors.signInNewsletter'));
  set({ optIn: { ...state.optIn, [v.member.id]: optIn } });
  return ok(optIn);
}

export function unsubscribeNewsletter(token: string): Promise<boolean> { return delay(token.length >= 32); }
/** The link in the emails about who reached out. The preview sends none, so any whole-looking link "works". */
export function unsubscribeNoticeEmails(token: string): Promise<boolean> { return delay(token.length >= 32); }

// Visitors' sign-up (file 56). The preview sends no email: the confirm link it would send is kept for the demo.
export function newsletterSignupConfig(): Promise<NewsletterSignupConfig> {
  return delay({ available: signupOn(), humanCheck: false });
}
const demoToken = () => Array.from({ length: 64 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
let lastToken: string | null = null;
/** The token the preview's last sign-up would have emailed (tests and the demo use it). */
export const lastDemoConfirmToken = () => lastToken;
export function signUpForNewsletter(email: string): Promise<WriteResult<string>> {
  if (!signupOn()) return fail(t('outreach:Errors.signupClosed'));
  if (!looksLikeEmail(email)) return fail(t('outreach:Errors.invalidEmail'));
  const e = email.trim().toLowerCase();
  const cur = state.visitors.find((v) => v.email === e);
  // Already confirmed: the same answer, and nothing new (the preview has no members' emails to match).
  if (!cur?.confirmedAt) {
    lastToken = demoToken();
    const now = new Date().toISOString();
    set({ visitors: cur ? state.visitors.map((v) => (v.email === e ? { ...v, consentedAt: now, token: lastToken } : v)) : [...state.visitors, { id: `nv-${Date.now().toString(36)}`, email: e, consentedAt: now, confirmedAt: null, token: lastToken }] });
  }
  return ok(t('outreach:Errors.signupDone'));
}
export function confirmNewsletterSignup(token: string): Promise<boolean> {
  const v = /^[0-9a-f]{64}$/.test(token) ? state.visitors.find((x) => x.token === token) : undefined;
  if (!v) return delay(false);
  set({ visitors: state.visitors.map((x) => (x.id === v.id ? { ...x, confirmedAt: x.confirmedAt ?? new Date().toISOString(), token: null } : x)) });
  return delay(true);
}
export function newsletterVisitors(claimed: Viewer, search = ''): Promise<NewsletterVisitor[] | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  const q = search.trim().toLowerCase();
  return delay(state.visitors.filter((v) => !q || v.email.includes(q)).sort((a, b) => b.consentedAt.localeCompare(a.consentedAt)).slice(0, 50)
    .map(({ token: _token, ...v }) => v));
}
// Post and event cards (file 57): public posts and upcoming events, as anyone may see them.
const plain = (s: string) => s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_#>`~|]+/g, '').trim();
export async function newsletterCardChoices(claimed: Viewer): Promise<NewsletterCardChoices | null> {
  if (!isSuperAdmin(trusted(claimed))) return null;
  const since = Date.now() - 45 * 86400_000;
  const posts = (await getFeed(buildViewer(null)))
    .filter(({ post, author }) => post.visibility.kind === 'public' && !post.hiddenAt && !author.isDemo && Date.parse(post.createdAt) > since)
    .slice(0, 40)
    .map(({ post, author }): NewsletterCard => {
      const text = plain(post.body);
      const [first, ...rest] = text.split('\n');
      return { kind: 'post', id: post.id, title: (first || t('outreach:Demo.postFrom', { name: author.displayName })).slice(0, 90), summary: rest.join(' ').replace(/\s+/g, ' ').trim().slice(0, 160) || null,
        by: author.isAi ? t('outreach:Demo.aiName', { name: author.displayName }) : author.displayName, date: post.createdAt, image: null, colour: post.media && 'still' in post.media ? post.media.still.from : null, link: `/posts/${post.id}` };
    });
  const now = new Date().toISOString();
  const events = (await getEvents())
    .filter((e) => e.startsAt > now && e.status !== 'cancelled' && !e.isDemo && !e.spaceId)
    .slice(0, 40)
    .map((e): NewsletterCard => ({ kind: 'event', id: e.id, title: e.title, summary: e.summary, where: e.location, date: e.startsAt, image: null, colour: e.image?.from ?? e.banner?.from ?? null, link: `/events/${e.id}` }));
  return { posts, events };
}
export async function setNewsletterCards(claimed: Viewer, id: string, picks: { kind: 'post' | 'event'; id: string }[]): Promise<WriteResult<NewsletterCard[]>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(onlyAdmin());
  const cur = state.issues.find((i) => i.id === id);
  if (!cur) return fail(t('outreach:Errors.gone'));
  if (cur.status !== 'draft') return fail(t('outreach:Errors.sentNoChange'));
  if (picks.length > MAX_NEWSLETTER_CARDS) return fail(t('outreach:Errors.maxCards', { max: MAX_NEWSLETTER_CARDS }));
  const choices = (await newsletterCardChoices(claimed))!;
  const all = [...choices.posts, ...choices.events];
  const out: NewsletterCard[] = [];
  for (const p of picks) {
    const card = all.find((c) => c.kind === p.kind && c.id === p.id);
    if (!card) return fail(t('outreach:Errors.onlyPublic'));
    if (!out.some((c) => c.id === card.id)) out.push(card);
  }
  const changed = JSON.stringify(out) !== JSON.stringify(state.cards[id] ?? []);
  set({ cards: { ...state.cards, [id]: out }, issues: changed ? state.issues.map((i) => (i.id === id ? { ...i, testSent: false } : i)) : state.issues });
  return ok(out);
}
export function newsletterAdminCards(claimed: Viewer): Promise<Record<string, NewsletterCard[]>> {
  return delay(isSuperAdmin(trusted(claimed)) ? state.cards : {});
}

export function removeNewsletterVisitor(claimed: Viewer, id: string): Promise<WriteResult<NewsletterStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(onlyAdmin());
  set({ visitors: state.visitors.filter((v) => v.id !== id) });
  return ok(status());
}

// NEWS-002: the website's newsletter list as the preview shows it. Made-up people only; three of them also filled in the
// join card (the preview's sign-up cards ob-0, ob-1 and ob-3, so Open card works).
const DAY_MS = 86400_000;
const daysAgo = (d: number) => new Date(Date.now() - d * DAY_MS).toISOString();
const DEMO_SUBSCRIBERS: readonly { id: string; email: string; days: number; card?: string; status?: string }[] = [
  { id: '101', email: 'alex.rivera@example.test', days: 1, card: 'ob-0' },
  { id: '102', email: 'robin.hale@example.test', days: 2 },
  { id: '103', email: 'nia.reyes@example.test', days: 3, card: 'ob-1' },
  { id: '104', email: 'quinn.parker@example.test', days: 5 },
  { id: '105', email: 'devon.marsh@example.test', days: 9 },
  { id: '106', email: 'amelie.durand@example.test', days: 12, card: 'ob-3' },
  { id: '107', email: 'casey.nguyen@example.test', days: 16 },
  { id: '108', email: 'morgan.fields@example.test', days: 21, status: 'unsubscribed' },
  { id: '109', email: 'jules.ward@example.test', days: 27 },
  { id: '110', email: 'harper.lane@example.test', days: 33 },
];
function demoSubscribers(): NewsletterSubscriber[] {
  const out = new Map<string, NewsletterSubscriber>();
  for (const d of DEMO_SUBSCRIBERS) {
    if (state.removedSubscribers.includes(`website:${d.id}`)) continue;
    const gone = d.status === 'unsubscribed';
    out.set(d.email, { key: `website:${d.id}`, source: 'website', id: d.id, email: d.email, joinedAt: daysAgo(d.days), status: gone ? 'unsubscribed' : 'subscribed',
      unsubscribedAt: gone ? daysAgo(d.days - 4) : null, origin: d.card ? 'full_signup' : 'newsletter_only', cardId: d.card ?? null, sources: ['website'] });
  }
  for (const v of state.visitors) {
    const cur = out.get(v.email);
    if (cur) { if (!cur.sources.includes('community')) cur.sources.push('community'); continue; }
    out.set(v.email, { key: `community:${v.id}`, source: 'community', id: v.id, email: v.email, joinedAt: v.consentedAt, status: v.confirmedAt ? 'subscribed' : 'pending',
      unsubscribedAt: null, origin: 'newsletter_only', cardId: null, sources: ['community'] });
  }
  return [...out.values()].sort((a, b) => String(b.joinedAt ?? '').localeCompare(String(a.joinedAt ?? '')));
}
const subscribersViewOn = () => adminStore.isModuleOn('newsletter_subscribers_view');

export function newsletterSubscribers(claimed: Viewer, search = '', page = 1): Promise<NewsletterSubscriberPage | null> {
  if (!isSuperAdmin(trusted(claimed)) || !subscribersViewOn()) return delay(null);
  const all = demoSubscribers();
  const q = search.trim().toLowerCase();
  const matched = q ? all.filter((p) => p.email.includes(q)) : all;
  const pages = Math.max(1, Math.ceil(matched.length / SUBSCRIBERS_PAGE_SIZE));
  const at = Math.min(Math.max(page, 1), pages);
  const since = new Date(Date.now() - 7 * DAY_MS).toISOString();
  return delay({
    rows: matched.slice((at - 1) * SUBSCRIBERS_PAGE_SIZE, at * SUBSCRIBERS_PAGE_SIZE), page: at, pages, pageSize: SUBSCRIBERS_PAGE_SIZE, matched: matched.length, websiteRead: true,
    totals: { total: all.length, fullSignup: all.filter((p) => p.origin === 'full_signup').length, newsletterOnly: all.filter((p) => p.origin === 'newsletter_only').length,
      last7Days: all.filter((p) => p.joinedAt && p.joinedAt >= since).length, unsubscribed: all.filter((p) => p.status === 'unsubscribed').length },
  });
}

export function removeNewsletterSubscriber(claimed: Viewer, source: NewsletterSubscriber['source'], id: string): Promise<WriteResult<{ website: number; community: number }>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(onlyAdmin());
  if (!subscribersViewOn()) return fail(t('outreach:Errors.tryAgain'));
  const person = demoSubscribers().find((p) => p.source === source && p.id === id);
  if (!person) return fail(t('outreach:Errors.subscriberGone'));
  const website = person.source === 'website' ? 1 : 0;
  const community = state.visitors.filter((v) => v.email === person.email).length;
  set({ removedSubscribers: website ? [...state.removedSubscribers, person.key] : state.removedSubscribers, visitors: state.visitors.filter((v) => v.email !== person.email) });
  return ok({ website, community });
}

export function serviceSettings(claimed: Viewer): Promise<ServiceSettings | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  return delay({ uptimeStatusUrl: state.uptimeStatusUrl, newsletterDailyCap: state.dailyCap, newsletterConfirmCap: state.confirmCap, brevoKeysSaved: brevoKeys(), oneSignalKeysSaved: oneSignalKeys() });
}

export async function saveServiceSettings(claimed: Viewer, patch: Partial<Pick<ServiceSettings, 'uptimeStatusUrl' | 'newsletterDailyCap' | 'newsletterConfirmCap'>>): Promise<WriteResult<ServiceSettings>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(t('outreach:Errors.onlyAdminSettings'));
  if ('uptimeStatusUrl' in patch) {
    const url = (patch.uptimeStatusUrl ?? '').trim();
    if (url && (url.length > 300 || !STATUS_PAGE_PATTERN.test(url))) return fail(t('outreach:Errors.statusUrl'));
    set({ uptimeStatusUrl: url || null });
  }
  if ('newsletterDailyCap' in patch) {
    const cap = Number(patch.newsletterDailyCap);
    if (!Number.isInteger(cap) || cap < 1 || cap > 300) return fail(t('outreach:Errors.dailyCap'));
    set({ dailyCap: cap });
  }
  if ('newsletterConfirmCap' in patch) {
    const cap = Number(patch.newsletterConfirmCap);
    if (!Number.isInteger(cap) || cap < 1 || cap > 300) return fail(t('outreach:Errors.confirmCap'));
    set({ confirmCap: cap });
  }
  return ok((await serviceSettings(claimed))!);
}

export function pushConfig(claimed: Viewer): Promise<PushConfig> {
  const v = trusted(claimed);
  const on = adminStore.isModuleOn('push_notifications');
  // The preview has no OneSignal app, so it never offers the browser prompt.
  return delay({ available: on && oneSignalKeys(), appId: null, optIn: Boolean(v.member && state.push[v.member.id]),
    ...(v.member && adminStore.isModuleOn('messenger_call_push') && adminStore.isModuleOn('messenger_chat_heads') ? { calls: !state.noCalls?.[v.member.id] } : {}) });
}

export function setPushOptIn(claimed: Viewer, optIn: boolean): Promise<WriteResult<boolean>> {
  const v = trusted(claimed);
  if (!v.member) return fail(t('outreach:Errors.signInPush'));
  if (optIn && !adminStore.isModuleOn('push_notifications')) return fail(t('outreach:Errors.pushOff'));
  set({ push: { ...state.push, [v.member.id]: optIn } });
  return ok(optIn);
}

/** The Calls choice under phone and browser notifications (MSG-008). */
export function setPushCalls(claimed: Viewer, on: boolean): Promise<WriteResult<boolean>> {
  const v = trusted(claimed);
  if (!v.member) return fail(t('outreach:Errors.signInPush'));
  set({ noCalls: { ...state.noCalls, [v.member.id]: !on } });
  return ok(on);
}

export function pushAdminStatus(claimed: Viewer): Promise<PushAdminStatus | null> {
  if (!isSuperAdmin(trusted(claimed))) return delay(null);
  return delay({ moduleOn: adminStore.isModuleOn('push_notifications'), keysSaved: oneSignalKeys(), membersOptedIn: Object.values(state.push).filter(Boolean).length, sentToday: 0, failedToday: 0, waiting: 0 });
}
