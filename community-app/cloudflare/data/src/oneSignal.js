// What every OneSignal sender shares: its address, its keys (from the data service's settings only) and safe links.
// Used by modules/senders.js (the push outbox) and callPush.js (calls).
export const ONESIGNAL_ENDPOINT = 'https://api.onesignal.com/notifications';

/** The site a notification opens when APP_ORIGIN isn't set. */
export const DEFAULT_SITE = 'https://community.theindiefilmcollective.org';

export function oneSignalConfig(env) {
  const appId = typeof env.ONESIGNAL_APP_ID === 'string' ? env.ONESIGNAL_APP_ID.trim() : '';
  const apiKey = typeof env.ONESIGNAL_API_KEY === 'string' ? env.ONESIGNAL_API_KEY.trim() : '';
  return appId && apiKey ? { appId, apiKey } : null;
}

/** _shared/onesignal.ts pushUrl: only addresses inside the site; a link that isn't a plain path falls back to Notifications. */
export function pushUrl(site, link) {
  let base = site.split(',')[0].trim();
  while (base.endsWith('/')) base = base.slice(0, -1);
  return base + (/^\/[A-Za-z0-9/_?=&-]*$/.test(link) && !link.startsWith('//') ? link : '/notifications');
}
