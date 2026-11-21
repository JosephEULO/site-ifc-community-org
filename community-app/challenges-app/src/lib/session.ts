// Who is signed in. The real site keeps the community session token the community sign-in hands back.
// The preview replaces all of this with sample people (preview/boot.ts).
import { setTokenSource, notifyDataChange } from '../api/client';

const KEY = 'ifc_session';
export const COMMUNITY_SIGNIN = (import.meta.env.VITE_COMMUNITY_SIGNIN_URL as string) || 'https://community.theindiefilmcollective.org/sign-in';

function read(): string | null { try { return localStorage.getItem(KEY); } catch { return null; } }
export function initRealSession() {
  // The community sign-in returns to this site with the token in the fragment once; keep it and clean the address bar.
  const m = /(?:^|[#&])ifc_session=([A-Za-z0-9_\-.]{32,512})/.exec(location.hash);
  if (m) { try { localStorage.setItem(KEY, m[1]); } catch {} history.replaceState(null, '', location.pathname + location.search); }
  setTokenSource(read);
}
export function signInUrl() { return COMMUNITY_SIGNIN + '?return=' + encodeURIComponent(location.origin + location.pathname); }
export function signOutReal() { try { localStorage.removeItem(KEY); } catch {} notifyDataChange(); }
