/**
 * Newsletter, push and service settings on the real backend. The functions in
 * supabase/migrations/20261117500000_newsletter_module.sql and 20261117510000_push_notifications.sql decide everything.
 */
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockOutreach';
import { MAX_NEWSLETTER_CARDS, SIGNUP_DONE, type MyNewsletter, type NewsletterCard, type NewsletterCardChoices, type NewsletterSignupConfig, type NewsletterStatus, type NewsletterVisitor, type PushAdminStatus, type PushConfig, type ServiceSettings } from './types';
import { takeHumanToken } from '../services/turnstile';
import { currentLanguage, i18next, t } from '@/core/i18n';

/**
 * The database words its refusals in English, the same sentences as ./mockOutreach.ts. Shown in the viewer's language
 * when the sentence is one we know (outreach:Errors); anything else is shown as it came.
 */
function fromServer(message: string | undefined): string {
  if (!message) return t('outreach:Errors.tryAgain');
  const keys = Object.keys((i18next.getResource('en', 'outreach', 'Errors') ?? {}) as Record<string, string>);
  const key = keys.find((k) => t(`outreach:Errors.${k}`, { lng: 'en', max: MAX_NEWSLETTER_CARDS }) === message.trim());
  return key ? t(`outreach:Errors.${key}`) : message;
}

const db = () => supabase();
const fail = <T,>(message?: string): WriteResult<T> => ({ ok: false, errors: [fromServer(message)] });
async function write<T>(fn: string, args: Record<string, unknown>): Promise<WriteResult<T>> {
  const { data, error } = await db().rpc(fn, args);
  return error ? fail(error.message) : { ok: true, value: data as T };
}

export const newsletterAdminStatus: typeof Mock.newsletterAdminStatus = async () => {
  const { data, error } = await db().rpc('newsletter_admin_status');
  return error || !data ? null : (data as NewsletterStatus);
};
export const saveNewsletterDraft: typeof Mock.saveNewsletterDraft = (_c, id, subject, body) => write('save_newsletter_draft', { issue: id, subject, body });
export const deleteNewsletterDraft: typeof Mock.deleteNewsletterDraft = (_c, id) => write('delete_newsletter_draft', { issue: id });
export const sendNewsletterTest: typeof Mock.sendNewsletterTest = (_c, id) => write('send_newsletter_test', { issue: id });
export const sendNewsletter: typeof Mock.sendNewsletter = (_c, id) => write('send_newsletter', { issue: id });
export const cancelNewsletter: typeof Mock.cancelNewsletter = (_c, id) => write('cancel_newsletter', { issue: id });

export const myNewsletter: typeof Mock.myNewsletter = async (claimed) => {
  if (!claimed.member) return { optIn: false, available: false };
  const { data } = await db().rpc('my_newsletter_opt_in');
  return (data as MyNewsletter | null) ?? { optIn: false, available: false };
};
export const setNewsletterOptIn: typeof Mock.setNewsletterOptIn = (_c, optIn) => write('set_newsletter_opt_in', { opt_in: optIn });
export const unsubscribeNewsletter: typeof Mock.unsubscribeNewsletter = async (token) => {
  const { data, error } = await db().rpc('unsubscribe_newsletter', { token });
  return !error && data === true;
};
/** Those emails are built on the data service only (NOTICE-001), so no such link ever goes out from here. */
export const unsubscribeNoticeEmails: typeof Mock.unsubscribeNoticeEmails = async () => false;

// Visitors' sign-up (supabase/migrations/20261117530000_newsletter_public_signup.sql and the newsletter-signup function).
export const newsletterSignupConfig: typeof Mock.newsletterSignupConfig = async () => {
  const { data } = await db().rpc('newsletter_signup_config');
  return (data as NewsletterSignupConfig | null) ?? { available: false, humanCheck: false };
};
export const signUpForNewsletter: typeof Mock.signUpForNewsletter = async (email) => {
  const { data, error } = await db().functions.invoke('newsletter-signup', { body: { email: email.trim(), token: takeHumanToken('newsletter'), lang: currentLanguage() } });
  if (error) {
    let message: string | undefined;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') message = ((await ctx.json()) as { error?: string }).error;
    } catch { /* keep the plain message */ }
    return fail(message);
  }
  // The same answer whether or not the address was already on the list; worded here so it follows the language.
  const said = (data as { message?: string } | null)?.message;
  return { ok: true, value: !said || said === SIGNUP_DONE ? t('outreach:Errors.signupDone') : said };
};
export const confirmNewsletterSignup: typeof Mock.confirmNewsletterSignup = async (token) => {
  const { data, error } = await db().rpc('confirm_newsletter_signup', { token });
  return !error && data === true;
};
export const newsletterVisitors: typeof Mock.newsletterVisitors = async (_c, search = '') => {
  const { data, error } = await db().rpc('newsletter_visitors', { search: search.trim() || null });
  return error ? null : ((data as NewsletterVisitor[] | null) ?? []);
};
export const removeNewsletterVisitor: typeof Mock.removeNewsletterVisitor = (_c, id) => write('remove_newsletter_visitor', { visitor: id });
// NEWS-002 lives on the Cloudflare data service only (the website's list is a Cloudflare D1): Supabase has no list to show.
export const newsletterSubscribers: typeof Mock.newsletterSubscribers = async () => null;
export const removeNewsletterSubscriber: typeof Mock.removeNewsletterSubscriber = async () => fail();

// Post and event cards (supabase/migrations/20261117540000_newsletter_cards.sql).
export const newsletterCardChoices: typeof Mock.newsletterCardChoices = async () => {
  const { data, error } = await db().rpc('newsletter_card_choices');
  return error || !data ? null : (data as NewsletterCardChoices);
};
export const setNewsletterCards: typeof Mock.setNewsletterCards = async (_c, id, picks) => {
  const r = await write<{ cards: NewsletterCard[] }>('set_newsletter_cards', { issue: id, picks });
  return r.ok ? { ok: true, value: r.value.cards } : r;
};
export const newsletterAdminCards: typeof Mock.newsletterAdminCards = async () => {
  const { data, error } = await db().rpc('newsletter_admin_cards');
  return error || !data ? {} : (data as Record<string, NewsletterCard[]>);
};

export const serviceSettings: typeof Mock.serviceSettings = async () => {
  const { data, error } = await db().rpc('service_settings');
  return error || !data ? null : (data as ServiceSettings);
};
export const saveServiceSettings: typeof Mock.saveServiceSettings = (_c, patch) => write('save_service_settings', { settings: patch });

export const pushConfig: typeof Mock.pushConfig = async () => {
  const { data } = await db().rpc('push_config');
  return (data as PushConfig | null) ?? { available: false, appId: null, optIn: false };
};
export const setPushOptIn: typeof Mock.setPushOptIn = (_c, optIn) => write('set_push_opt_in', { opt_in: optIn });
export const pushAdminStatus: typeof Mock.pushAdminStatus = async () => {
  const { data, error } = await db().rpc('push_admin_status');
  return error || !data ? null : (data as PushAdminStatus);
};

export const resetDemoOutreach: typeof Mock.resetDemoOutreach = () => {};
export const setDemoServiceKeys: typeof Mock.setDemoServiceKeys = () => {};
