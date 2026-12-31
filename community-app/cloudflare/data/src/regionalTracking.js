// Email open and click tracking by region (switch regional_email_tracking, PRIV-001). While it is on, an email to someone
// in the EU, the EEA or the UK, or to someone whose country we don't know, asks Brevo to keep its opens and clicks
// anonymous (contactPixelTrackingConsent: false on the recipient). Everyone else is sent as before. Off (or no row): every
// email is built exactly as before and nothing is read. Brevo acts on the flag only once its per-contact tracking consent
// setting is on for the account (the owner's step, see modules/regional_email_tracking/MODULE.md).
import { kitModuleOn } from './entitlements.js';

/** EU members, the rest of the EEA (Iceland, Liechtenstein, Norway) and the UK: ISO codes, and the names cards may hold. */
const COUNTRIES = {
  AT: 'austria', BE: 'belgium', BG: 'bulgaria', HR: 'croatia', CY: 'cyprus', CZ: 'czechia', DK: 'denmark', EE: 'estonia', FI: 'finland',
  FR: 'france', DE: 'germany', GR: 'greece', HU: 'hungary', IE: 'ireland', IT: 'italy', LV: 'latvia', LT: 'lithuania', LU: 'luxembourg',
  MT: 'malta', NL: 'netherlands', PL: 'poland', PT: 'portugal', RO: 'romania', SK: 'slovakia', SI: 'slovenia', ES: 'spain', SE: 'sweden',
  IS: 'iceland', LI: 'liechtenstein', NO: 'norway', GB: 'united kingdom',
};
const NO_TRACKING = new Set([...Object.keys(COUNTRIES).map((c) => c.toLowerCase()), ...Object.values(COUNTRIES),
  'uk', 'el', 'czech republic', 'the netherlands', 'great britain', 'england', 'scotland', 'wales', 'northern ireland']);

/** Whether opens and clicks may be tied to a person in this country. An unknown country counts as no. */
export function mayTrackCountry(country) {
  const c = String(country ?? '').trim().toLowerCase();
  return c !== '' && !NO_TRACKING.has(c);
}

/** The switch, for a run of many emails to read once. */
export const regionalTrackingOn = (env) => kitModuleOn(env, 'regional_email_tracking');

/** The country we hold for an address: the member's place, else the newest sign-up card's. Null when there is none. */
async function countryOf(env, email) {
  const at = String(email ?? '').trim().toLowerCase();
  if (!at) return null;
  const place = await env.DB.prepare('select m.country_code as c from profiles p join member_places m on m.profile_id = p.id where lower(p.email) = ?1 and p.deleted_at is null limit 1').bind(at).first();
  if (place?.c) return place.c;
  return (await env.DB.prepare('select country as c from onboarding_signups where lower(email) = ?1 order by created_at desc limit 1').bind(at).first())?.c ?? null;
}

/**
 * What to add to a Brevo recipient: { contactPixelTrackingConsent: false } or nothing. While the switch is on and the
 * lookup fails, the email still goes, untracked. known: the switch as a run of many emails already read it.
 */
export async function trackingFlag(env, email, known = null) {
  if (!env?.DB) return {};
  let on = known === true;
  try {
    on = known ?? await regionalTrackingOn(env);
    if (!on) return {};
    return mayTrackCountry(await countryOf(env, email)) ? {} : { contactPixelTrackingConsent: false };
  } catch (e) {
    console.error('regional tracking lookup failed', { error: e?.name ?? 'Error' });
    return on ? { contactPixelTrackingConsent: false } : {};
  }
}
