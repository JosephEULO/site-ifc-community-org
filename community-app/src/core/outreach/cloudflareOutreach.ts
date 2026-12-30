/**
 * Newsletter, push and service settings on the Cloudflare data service (pieces 9 and 10 of App-Switch-Map.md). The data
 * service follows the rules of supabase/migrations/20261117500000_newsletter_module.sql, 20261117510000_push_notifications.sql
 * and the files after them, and does what the newsletter-signup function did (data-worker src/modules/outreach.js); these
 * only shape its answers, as ./supabaseOutreach.ts does.
 */
import { call } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockOutreach';
import { MAX_NEWSLETTER_CARDS, SIGNUP_DONE, type MyNewsletter, type NewsletterCard, type NewsletterCardChoices, type NewsletterSignupConfig, type NewsletterStatus, type NewsletterVisitor, type NewsletterSubscriberPage, type PushAdminStatus, type PushConfig, type ServiceSettings } from './types';
import { takeHumanToken } from '../services/turnstile';
import { currentLanguage, i18next, t } from '@/core/i18n';

/**
 * The data service words its refusals in English, the same sentences as the database did. Shown in the viewer's language
 * when the sentence is one we know (outreach:Errors); anything else is shown as it came. The same as supabaseOutreach.ts.
 */
function fromServer(message: string | undefined): string {
  if (!message) return t('outreach:Errors.tryAgain');
  const keys = Object.keys((i18next.getResource('en', 'outreach', 'Errors') ?? {}) as Record<string, string>);
  const key = keys.find((k) => t(`outreach:Errors.${k}`, { lng: 'en', max: MAX_NEWSLETTER_CARDS }) === message.trim());
  return key ? t(`outreach:Errors.${key}`) : message;
}

const fail = <T,>(message?: string): WriteResult<T> => ({ ok: false, errors: [fromServer(message)] });
async function write<T>(path: string, body: Record<string, unknown>): Promise<WriteResult<T>> {
  const r = await call<T>(path, { body });
  return r.ok ? { ok: true, value: r.value } : fail(r.error.errors[0]);
}
/** A read that answers `empty` when it fails or comes back empty, as the Supabase reads did. */
async function quiet<T, E>(path: string, empty: E): Promise<T | E> {
  const r = await call<T>(path);
  return r.ok && r.value != null ? r.value : empty;
}

export const newsletterAdminStatus: typeof Mock.newsletterAdminStatus = () => quiet<NewsletterStatus, null>('/newsletter/admin', null);
export const saveNewsletterDraft: typeof Mock.saveNewsletterDraft = (_c, id, subject, body) => write('/newsletter/drafts', { issue: id, subject, body });
export const deleteNewsletterDraft: typeof Mock.deleteNewsletterDraft = (_c, id) => write('/newsletter/drafts/delete', { issue: id });
export const sendNewsletterTest: typeof Mock.sendNewsletterTest = (_c, id) => write('/newsletter/test', { issue: id });
export const sendNewsletter: typeof Mock.sendNewsletter = (_c, id) => write('/newsletter/send', { issue: id });
export const cancelNewsletter: typeof Mock.cancelNewsletter = (_c, id) => write('/newsletter/cancel', { issue: id });

export const myNewsletter: typeof Mock.myNewsletter = async (claimed) => {
  if (!claimed.member) return { optIn: false, available: false };
  return quiet<MyNewsletter, MyNewsletter>('/newsletter/me', { optIn: false, available: false });
};
export const setNewsletterOptIn: typeof Mock.setNewsletterOptIn = (_c, optIn) => write('/newsletter/me', { optIn });
export const unsubscribeNewsletter: typeof Mock.unsubscribeNewsletter = async (token) => {
  const r = await call<boolean>('/newsletter/unsubscribe', { body: { token } });
  return r.ok && r.value === true;
};
/** The link in the emails about who reached out (NOTICE-001): stops only those. */
export const unsubscribeNoticeEmails: typeof Mock.unsubscribeNoticeEmails = async (token) => {
  const r = await call<boolean>('/notices/unsubscribe', { body: { token } });
  return r.ok && r.value === true;
};

// Visitors' sign-up (the data service does what the newsletter-signup function did: Turnstile, then the confirm email).
export const newsletterSignupConfig: typeof Mock.newsletterSignupConfig = () =>
  quiet<NewsletterSignupConfig, NewsletterSignupConfig>('/newsletter/signup', { available: false, humanCheck: false });
export const signUpForNewsletter: typeof Mock.signUpForNewsletter = async (email) => {
  const r = await call<{ ok?: true; message?: string }>('/newsletter/signup', { body: { email: email.trim(), token: takeHumanToken('newsletter'), lang: currentLanguage() } });
  if (!r.ok) return fail(r.error.errors[0]);
  // The same answer whether or not the address was already on the list; worded here so it follows the language.
  const said = r.value?.message;
  return { ok: true, value: !said || said === SIGNUP_DONE ? t('outreach:Errors.signupDone') : said };
};
export const confirmNewsletterSignup: typeof Mock.confirmNewsletterSignup = async (token) => {
  const r = await call<boolean>('/newsletter/confirm', { body: { token } });
  return r.ok && r.value === true;
};
export const newsletterVisitors: typeof Mock.newsletterVisitors = async (_c, search = '') => {
  const q = search.trim();
  const r = await call<NewsletterVisitor[] | null>(`/newsletter/visitors${q ? `?search=${encodeURIComponent(q)}` : ''}`);
  return r.ok ? r.value ?? [] : null;
};
export const removeNewsletterVisitor: typeof Mock.removeNewsletterVisitor = (_c, id) => write('/newsletter/visitors/remove', { visitor: id });
// NEWS-002: the website's newsletter list (and the community's own), Super Admin only, behind newsletter_subscribers_view.
export const newsletterSubscribers: typeof Mock.newsletterSubscribers = async (_c, search = '', page = 1) => {
  const q = new URLSearchParams();
  if (search.trim()) q.set('search', search.trim());
  if (page > 1) q.set('page', String(page));
  const r = await call<NewsletterSubscriberPage>(`/admin/newsletter/subscribers${q.size ? `?${q}` : ''}`);
  return r.ok ? r.value : null;
};
export const removeNewsletterSubscriber: typeof Mock.removeNewsletterSubscriber = async (_c, source, id) => {
  const r = await write<{ removed?: { website: number; community: number } }>('/admin/newsletter/subscribers/remove', { source, id });
  return r.ok ? { ok: true, value: r.value?.removed ?? { website: 0, community: 0 } } : r;
};

// Post and event cards.
export const newsletterCardChoices: typeof Mock.newsletterCardChoices = () => quiet<NewsletterCardChoices, null>('/newsletter/cards/choices', null);
export const setNewsletterCards: typeof Mock.setNewsletterCards = async (_c, id, picks) => {
  const r = await write<{ cards: NewsletterCard[] }>('/newsletter/cards', { issue: id, picks });
  return r.ok ? { ok: true, value: r.value.cards } : r;
};
export const newsletterAdminCards: typeof Mock.newsletterAdminCards = () => quiet<Record<string, NewsletterCard[]>, Record<string, NewsletterCard[]>>('/newsletter/cards', {});

export const serviceSettings: typeof Mock.serviceSettings = () => quiet<ServiceSettings, null>('/service-settings', null);
export const saveServiceSettings: typeof Mock.saveServiceSettings = (_c, patch) => write('/service-settings', { settings: patch });

export const pushConfig: typeof Mock.pushConfig = () => quiet<PushConfig, PushConfig>('/push/config', { available: false, appId: null, optIn: false });
export const setPushOptIn: typeof Mock.setPushOptIn = (_c, optIn) => write('/push/opt-in', { optIn });
export const setPushCalls: typeof Mock.setPushCalls = (_c, on) => write('/push/calls', { on });
export const pushAdminStatus: typeof Mock.pushAdminStatus = () => quiet<PushAdminStatus, null>('/push/admin', null);

export const resetDemoOutreach: typeof Mock.resetDemoOutreach = () => {};
export const setDemoServiceKeys: typeof Mock.setDemoServiceKeys = () => {};
