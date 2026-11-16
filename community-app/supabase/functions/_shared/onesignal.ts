/**
 * Phone and browser notifications through OneSignal (Services builder, Joey 2026-11-16). The browser signs each member
 * in to OneSignal with their profile id as the external id, after they allow notifications; the send-push function
 * then targets that id. A push carries names and fixed words only (made by private.push_text), never a post's or
 * message's words. Plain TypeScript with no imports, checked by onesignal.test.ts.
 * Keys (Admin, API keys, OneSignal): ONESIGNAL_APP_ID (public) and ONESIGNAL_API_KEY (os_v2_app_..., secret).
 */

export const ONESIGNAL_KEY_NAMES = ['ONESIGNAL_APP_ID', 'ONESIGNAL_API_KEY'] as const;
export const ONESIGNAL_ENDPOINT = 'https://api.onesignal.com/notifications';

export interface OneSignalConfig { appId: string; apiKey: string }

export function readOneSignalConfig(env: (name: string) => string | undefined): OneSignalConfig | null {
  const appId = env('ONESIGNAL_APP_ID')?.trim();
  const apiKey = env('ONESIGNAL_API_KEY')?.trim();
  return appId && apiKey ? { appId, apiKey } : null;
}

export interface PushRow { id: number; profileId: string; heading: string; body: string; link: string }

export type PushOutcome = { outcome: 'sent' } | { outcome: 'retry' | 'failed'; error: string; stop?: boolean };

/** Only addresses inside the site: a link from the database that isn't a plain path falls back to Notifications. */
export function pushUrl(site: string, link: string): string {
  const base = site.split(',')[0]!.trim().replace(/\/+$/, '');
  return base + (/^\/[A-Za-z0-9/_?=&-]*$/.test(link) && !link.startsWith('//') ? link : '/notifications');
}

export async function sendPush(fetchFn: typeof fetch, cfg: OneSignalConfig, site: string, row: PushRow): Promise<PushOutcome> {
  let res: Response;
  try {
    res = await fetchFn(ONESIGNAL_ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Key ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        app_id: cfg.appId,
        target_channel: 'push',
        include_aliases: { external_id: [row.profileId] },
        headings: { en: row.heading },
        contents: { en: row.body },
        url: pushUrl(site, row.link),
        // One badge per kind of news rather than a pile-up on the lock screen.
        web_push_topic: row.link.slice(0, 60),
      }),
    });
  } catch (e) {
    return { outcome: 'retry', error: `Couldn't reach OneSignal: ${(e as Error).message}`.slice(0, 300), stop: true };
  }
  let data: { id?: string; errors?: unknown } = {};
  try { data = await res.json(); } catch { /* an empty answer */ }
  if (res.ok && data.id) return { outcome: 'sent' };
  if (res.ok) return { outcome: 'failed', error: 'The member has no device signed up for notifications any more.' };
  const why = `OneSignal answered ${res.status}${data.errors ? `: ${JSON.stringify(data.errors)}` : ''}`.slice(0, 300);
  if (res.status === 401 || res.status === 403) return { outcome: 'retry', error: `${why}. Check the OneSignal key in Admin, API keys.`.slice(0, 300), stop: true };
  if (res.status === 429 || res.status >= 500) return { outcome: 'retry', error: why, stop: true };
  return { outcome: 'failed', error: why };
}

/** "Check connection" in Admin, API keys: reads the app's latest notification (a harmless read with the App API key). */
export async function checkOneSignal(fetchFn: typeof fetch, env: (name: string) => string | undefined): Promise<{ ok: boolean; message: string }> {
  const cfg = readOneSignalConfig(env);
  if (!cfg) return { ok: false, message: 'The OneSignal App ID and App API key are both needed.' };
  try {
    const res = await fetchFn(`${ONESIGNAL_ENDPOINT}?app_id=${encodeURIComponent(cfg.appId)}&limit=1`, { headers: { Authorization: `Key ${cfg.apiKey}`, accept: 'application/json' } });
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'OneSignal turned the key down. Check the App ID and make a new App API key in Settings, Keys & IDs.' };
    if (res.status === 400 || res.status === 404) return { ok: false, message: 'OneSignal doesn’t know that App ID. Copy it again from Settings, Keys & IDs.' };
    if (!res.ok) return { ok: false, message: `OneSignal didn’t answer as expected (${res.status}). Try again.` };
    return { ok: true, message: 'OneSignal accepted the App ID and key.' };
  } catch {
    return { ok: false, message: 'OneSignal couldn’t be reached. Try again.' };
  }
}
