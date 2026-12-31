// Email open and click tracking by region (switch regional_email_tracking, PRIV-001). While it is on, an email to someone
// in the EU, the EEA or the UK, or to someone whose country we don't know, asks Brevo to keep its opens and clicks
// anonymous (contactPixelTrackingConsent: false on the recipient). Everyone else is sent as before. Off (or no row): every
// email is built exactly as before and nothing is read. Brevo acts on the flag only once its per-contact tracking consent
// setting is on for the account (the owner's step, see modules/regional_email_tracking/MODULE.md).
import { kitModuleOn } from './entitlements.js';
import { countryName } from './rules/places.js';

/** EU members with their outermost regions and Åland, the rest of the EEA (Iceland, Liechtenstein, Norway) and the UK. */
const NO_TRACKING = new Set(('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE '
  + 'AX GF GP MF MQ RE YT IS LI NO GB').split(' '));
/** Ways to write the United States that the country list doesn't have. Any other name it doesn't have isn't tracked. */
const US = new Set(['usa', 'u.s.', 'u.s.a.', 'united states of america']);
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
let names = null; // the country list by name, made once

/** The two-letter code for a code or an English country name, or null when we can't tell. */
function countryCode(country) {
  const t = String(country ?? '').trim();
  if (/^[a-z]{2}$/i.test(t)) return countryName(t.toUpperCase()) !== null ? t.toUpperCase() : null;
  if (!names) {
    names = new Map();
    for (const a of LETTERS) for (const b of LETTERS) { const n = countryName(a + b); if (n !== null) names.set(n.toLowerCase(), a + b); }
  }
  return US.has(t.toLowerCase()) ? 'US' : names.get(t.toLowerCase()) ?? null;
}

/** Whether opens and clicks may be tied to a person in this country. One we don't know, or can't read, counts as no. */
export function mayTrackCountry(country) {
  const code = countryCode(country);
  return code !== null && !NO_TRACKING.has(code);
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
