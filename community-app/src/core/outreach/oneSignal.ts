/**
 * The browser side of push notifications (OneSignal Web SDK v16). The SDK loads only when a member turns push on, or
 * already has it on, never for visitors. Nothing is asked of the browser until the member taps "Turn on". The member
 * is known to OneSignal only by their profile id (the external id); no name or email goes to OneSignal from here.
 * The worker file public/OneSignalSDKWorker.js must sit at the site's root (OneSignal's rule).
 */
import { t } from '@/core/i18n';

interface OneSignalApi {
  init(opts: Record<string, unknown>): Promise<void>;
  login(externalId: string): Promise<void>;
  logout(): Promise<void>;
  Notifications: { permission: boolean; requestPermission(): Promise<void>; isPushSupported(): boolean };
  User: { PushSubscription: { optIn(): Promise<void>; optOut(): Promise<void>; optedIn?: boolean } };
}
declare global { interface Window { OneSignalDeferred?: ((os: OneSignalApi) => void | Promise<void>)[] } }

const SDK = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
/**
 * Which member this device is linked to in OneSignal, and the app (Code Checker M2). Kept in this browser so a device
 * shared by two people, an expired session or a sign-out in another tab can be unlinked on the next visit.
 */
const LINKED = 'ifc-push-linked-v1';
interface Linked { profileId: string; appId: string }
function readLinked(): Linked | null {
  try { const v = JSON.parse(window.localStorage.getItem(LINKED) ?? 'null') as Linked | null; return v && typeof v.profileId === 'string' && typeof v.appId === 'string' ? v : null; } catch { return null; }
}
function writeLinked(v: Linked | null) {
  try { if (v) window.localStorage.setItem(LINKED, JSON.stringify(v)); else window.localStorage.removeItem(LINKED); } catch { /* private window */ }
}
let ready: Promise<OneSignalApi> | null = null;
let readyFor: string | null = null;

/** True where the browser can take push at all (not in private windows or older iPhones outside the Home Screen). */
export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
}

/**
 * An iPhone or iPad with the site open in a browser tab: Apple allows web notifications only from the Home Screen, so the
 * member has to add the app there first. (An iPad says it is a Mac, but a Mac has no touch screen.)
 */
export function needsHomeScreen(): boolean {
  if (typeof navigator === 'undefined') return false;
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const installed = (navigator as { standalone?: boolean }).standalone === true || Boolean(window.matchMedia?.('(display-mode: standalone)').matches);
  return apple && !installed;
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
      s.src = SDK; s.defer = true; s.onerror = () => reject(new Error(t('outreach:Errors.sdkLoad')));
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
  writeLinked({ profileId, appId });
  return true;
}

export async function turnOffPush(appId: string): Promise<void> {
  const os = await load(appId);
  await os.User.PushSubscription.optOut();
  await os.logout();
  writeLinked(null);
}

/** On each visit by a member who has push on, keep this device linked to them (OneSignal asks for this on every load). */
export async function relinkPush(appId: string, profileId: string): Promise<void> {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  const os = await load(appId);
  await os.login(profileId);
  writeLinked({ profileId, appId });
}

/**
 * Unlinks this device when it's linked to someone other than `currentMember` (or anyone, when nobody is signed in), so
 * the next person on it doesn't get the last member's notifications. Loads the SDK only when there's a link to undo.
 */
export async function unlinkPushUnless(currentMember: string | null): Promise<void> {
  const linked = readLinked();
  if (!linked || linked.profileId === currentMember) return;
  try {
    const os = await load(linked.appId);
    await os.User.PushSubscription.optOut();
    await os.logout();
  } catch { /* the SDK couldn't load: try again next visit */ return; }
  writeLinked(null);
}
