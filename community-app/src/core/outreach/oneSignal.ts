/**
 * The browser side of push notifications (OneSignal Web SDK v16). The SDK loads only when a member turns push on, or
 * already has it on, never for visitors. Nothing is asked of the browser until the member taps "Turn on". The member
 * is known to OneSignal only by their profile id (the external id); no name or email goes to OneSignal from here.
 * The worker file public/OneSignalSDKWorker.js must sit at the site's root (OneSignal's rule).
 */
interface OneSignalApi {
  init(opts: Record<string, unknown>): Promise<void>;
  login(externalId: string): Promise<void>;
  logout(): Promise<void>;
  Notifications: { permission: boolean; requestPermission(): Promise<void>; isPushSupported(): boolean };
  User: { PushSubscription: { optIn(): Promise<void>; optOut(): Promise<void>; optedIn?: boolean } };
}
declare global { interface Window { OneSignalDeferred?: ((os: OneSignalApi) => void | Promise<void>)[] } }

const SDK = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
let ready: Promise<OneSignalApi> | null = null;
let readyFor: string | null = null;

/** True where the browser can take push at all (not in private windows or older iPhones outside the Home Screen). */
export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
}

function load(appId: string): Promise<OneSignalApi> {
  if (ready && readyFor === appId) return ready;
  readyFor = appId;
  ready = new Promise<OneSignalApi>((resolve, reject) => {
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (os) => {
      try {
        await os.init({ appId, serviceWorkerPath: 'OneSignalSDKWorker.js', allowLocalhostAsSecureOrigin: import.meta.env.DEV, autoResubscribe: true, notifyButton: { enable: false } });
        resolve(os);
      } catch (e) { reject(e); }
    });
    if (!document.querySelector(`script[src="${SDK}"]`)) {
      const s = document.createElement('script');
      s.src = SDK; s.defer = true; s.onerror = () => reject(new Error('The notification service couldn’t load. A blocker in the browser may stop it.'));
      document.head.appendChild(s);
    }
  });
  return ready;
}

/** Asks the browser, then links this device to the member. Resolves true only if the member allowed it. */
export async function turnOnPush(appId: string, profileId: string): Promise<boolean> {
  const os = await load(appId);
  await os.login(profileId);
  if (!os.Notifications.permission) await os.Notifications.requestPermission();
  if (!os.Notifications.permission) return false;
  await os.User.PushSubscription.optIn();
  return true;
}

export async function turnOffPush(appId: string): Promise<void> {
  const os = await load(appId);
  await os.User.PushSubscription.optOut();
}

/** On each visit by a member who has push on, keep this device linked to them (OneSignal asks for this on every load). */
export async function relinkPush(appId: string, profileId: string): Promise<void> {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  const os = await load(appId);
  await os.login(profileId);
}

/** Signing out unlinks this device, so the next person on it doesn't get the last member's notifications. */
export async function unlinkPush(): Promise<void> {
  if (!ready) return;
  try { (await ready).logout(); } catch { /* nothing to undo */ }
}
