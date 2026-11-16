/**
 * Newsletter, push and service settings on the real backend. The functions in
 * supabase/migrations/20261117500000_newsletter_module.sql and 20261117510000_push_notifications.sql decide everything.
 */
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockOutreach';
import type { MyNewsletter, NewsletterStatus, PushAdminStatus, PushConfig, ServiceSettings } from './types';

const db = () => supabase();
const fail = <T,>(message?: string): WriteResult<T> => ({ ok: false, errors: [message ?? 'That didn’t work. Try again.'] });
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
