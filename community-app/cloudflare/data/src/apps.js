// Satellite apps (Dec 13, 2026): sites outside the community that call this data service from their own address. Each has
// a switch in Admin > Modules (level "app", on unless switched off). While one is off, every call from its address is
// refused with 403 app_off (with CORS, so the site can say so), except /health. Preflights still answer. Nothing is
// deleted. The community itself, the front site and the Super Admin site are never refused this way.
//
// Server-to-server callers (the Studio Worker through COMMUNITY_API_URL, the card API through its service binding) send
// no Origin, so they name themselves with the header X-IFC-App: <key> (studio, member_cards, festivals, indiemdb). The
// header can only cut a caller off, never give it more, so it needs no secret. An unknown key is ignored.
import { moduleOn } from './modules.js';
import { json } from './http.js';

export const SATELLITE_APPS = Object.freeze([
  { id: 'app_festivals', key: 'festivals', name: 'Festivals', origins: ['https://festivals.theindiefilmcollective.org'] },
  { id: 'app_member_cards', key: 'member_cards', name: 'Member cards', origins: ['https://card.theindiefilmcollective.org'] },
  { id: 'app_studio', key: 'studio', name: 'Studio', origins: ['https://studio.theindiefilmcollective.org'] },
  // IndieMDb doesn't call this data service yet; its switch is ready for when it does (add its address here).
  { id: 'app_indiemdb', key: 'indiemdb', name: 'IndieMDb', origins: [] },
]);

export const appForOrigin = (origin) => (origin ? SATELLITE_APPS.find((a) => a.origins.includes(origin)) ?? null : null);

/** The header a server-to-server caller names itself with. */
export const APP_HEADER = 'X-IFC-App';
/** The app a request comes from: its Origin, else its X-IFC-App header (the key, or the switch id). */
export function appForRequest(request) {
  const byOrigin = appForOrigin(request.headers.get('Origin'));
  if (byOrigin) return byOrigin;
  const named = (request.headers.get(APP_HEADER) || '').trim().toLowerCase();
  return named ? SATELLITE_APPS.find((a) => a.key === named || a.id === named) ?? null : null;
}

/** The refusal for a switched-off app, or null to carry on. */
export async function appRefusal(env, request, url) {
  const app = appForRequest(request);
  if (!app || url.pathname === '/health') return null;
  if (await moduleOn(env, app.id)) return null;
  return json({ error: 'app_off', errors: [`${app.name} is switched off for now. Please try again later.`] }, 403);
}
