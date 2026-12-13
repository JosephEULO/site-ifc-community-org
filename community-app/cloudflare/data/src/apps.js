// Satellite apps (Dec 13, 2026): sites outside the community that call this data service from their own address. Each has
// a switch in Admin > Modules (level "app", on unless switched off). While one is off, every call from its address is
// refused with 403 app_off (with CORS, so the site can say so), except /health. Preflights still answer. Nothing is
// deleted. The community itself, the front site and the Super Admin site are never refused this way.
import { moduleOn } from './modules.js';
import { json } from './http.js';

export const SATELLITE_APPS = Object.freeze([
  { id: 'app_festivals', name: 'Festivals', origins: ['https://festivals.theindiefilmcollective.org'] },
  { id: 'app_member_cards', name: 'Member cards', origins: ['https://card.theindiefilmcollective.org'] },
  { id: 'app_studio', name: 'Studio', origins: ['https://studio.theindiefilmcollective.org'] },
  // IndieMDb doesn't call this data service yet; its switch is ready for when it does (add its address here).
  { id: 'app_indiemdb', name: 'IndieMDb', origins: [] },
]);

export const appForOrigin = (origin) => (origin ? SATELLITE_APPS.find((a) => a.origins.includes(origin)) ?? null : null);

/** The refusal for a switched-off app, or null to carry on. */
export async function appRefusal(env, request, url) {
  const app = appForOrigin(request.headers.get('Origin'));
  if (!app || url.pathname === '/health') return null;
  if (await moduleOn(env, app.id)) return null;
  return json({ error: 'app_off', errors: [`${app.name} is switched off for now. Please try again later.`] }, 403);
}
