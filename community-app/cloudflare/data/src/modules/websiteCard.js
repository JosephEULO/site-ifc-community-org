// What the website card says beyond the community's copy (front_door_v2; owner, Dec 18, 2026: "What about the signup
// cards in super admin"). The Super Admin's list (onboarding.js listCards) reads it live from the front site's database
// (FRONT_DB, read only through frontRead) for the cards on screen, so it is always what the website holds now:
//   * the agreement: consent ('launch-v1' or 'launch-v2') and consent_at, the server time the website saved it. A card's
//     consent only ever moves up (the website keeps the newer version), so a later look never loses proof;
//   * the policies read: the website's signup_events policy_opened, policy_listen_started, policy_listened,
//     policy_reached_end and policy_confirmed, detail "<doc> v<version> at <iso>" (the time from their device);
//   * the place as picked from the GeoNames list (country_name, region_code, place_label), the second and third roles,
//     and the pronouns (step 1 always offers them).
// Why live and not in the 10-minute copy: the copy takes each card once, but a card that is still new can be saved again on
// the website (a newer agreement, more policies read), and the policy events are written just after the card itself.
// Only counts are ever logged, never an email or an answer.
import { frontRead, roleLabel } from './frontSiteSync.js';
import { cardExtras } from './frontDoorV2.js';

/** The agreements the website knows (its worker's CONSENTS), oldest first. Anything else counts as none. */
export const CONSENTS = ['launch-v1', 'launch-v2'];
export const POLICY_DOCS = ['terms-of-service', 'privacy-policy', 'code-of-conduct'];
export const POLICY_STEPS = ['opened', 'listen_started', 'listened', 'reached_end', 'confirmed'];
const ISO = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(\.\d{1,3})?Z?$/;
const DETAIL = /^(terms-of-service|privacy-policy|code-of-conduct) v([0-9A-Za-z.-]{1,12}|\?) at (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z)$/;
/** D1 takes at most 100 bound values a statement. */
const CHUNK = 90;

const text = (v, max) => {
  const t = typeof v === 'string' ? v.trim() : '';
  return t === '' ? null : t.slice(0, max);
};

/** The agreement as proof: a known version and its time, or nothing. Never an agreement without a stored version. */
export function agreement(consent, at) {
  const c = typeof consent === 'string' ? consent.trim() : '';
  if (!CONSENTS.includes(c)) return { consent: null, consent_at: null };
  const t = typeof at === 'string' && ISO.test(at.trim()) ? at.trim() : null;
  return { consent: c, consent_at: t };
}

/**
 * The website's policy events for one email as one entry per policy, in the website's order: its version and the steps
 * taken, each with the earliest time it was seen. Events that don't have the website's shape are left out.
 */
export function policyReads(events) {
  const byDoc = new Map();
  for (const e of events) {
    const step = typeof e.event === 'string' && e.event.startsWith('policy_') ? e.event.slice(7) : '';
    const m = DETAIL.exec(typeof e.detail === 'string' ? e.detail : '');
    if (!POLICY_STEPS.includes(step) || !m) continue;
    const [, doc, version, at] = m;
    const p = byDoc.get(doc) ?? { doc, version, steps: {} };
    if (version !== '?') p.version = version;
    if (!p.steps[step] || at < p.steps[step]) p.steps[step] = at;
    byDoc.set(doc, p);
  }
  return POLICY_DOCS.filter((d) => byDoc.has(d)).map((d) => byDoc.get(d));
}

async function inChunks(emails, read) {
  const out = [];
  for (let i = 0; i < emails.length; i += CHUNK) out.push(...(await read(emails.slice(i, i + CHUNK))));
  return out;
}
const marks = (n, from = 1) => Array.from({ length: n }, (_, i) => `?${i + from}`).join(', ');

/**
 * The website's side of these cards, by email: a Map of email to { consent, consent_at, country_name, region_code,
 * place_label, roles, pronouns, policies }, with an entry for every email asked (an email the website doesn't have gets
 * no agreement and no policies). null when the website's database isn't bound here or can't be read, so the screen can say
 * it couldn't check rather than "no agreement".
 */
export async function websiteDetails(env, emails, labels = new Map()) {
  if (!env.FRONT_DB) return null;
  const want = [...new Set(emails.map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean))];
  const out = new Map(want.map((e) => [e, { ...agreement(null, null), country_name: null, region_code: null, place_label: null, roles: [], pronouns: null, policies: [] }]));
  if (!want.length) return out;
  try {
    const front = frontRead(env.FRONT_DB);
    const cols = (await front.prepare("select name from pragma_table_info('onboarding_signups')").all()).results.map((r) => r.name);
    const opt = ['country_name', 'region_code', 'place_label', 'consent', 'consent_at', 'role_2', 'role_3', 'pronouns'].filter((c) => cols.includes(c));
    const cards = await inChunks(want, async (part) => (await front.prepare(
      `select lower(email) as email${opt.map((c) => ', ' + c).join('')} from onboarding_signups where email in (${marks(part.length)})`
    ).bind(...part).all()).results);
    for (const r of cards) {
      const d = out.get(r.email);
      if (!d) continue;
      Object.assign(d, agreement(r.consent, r.consent_at), {
        country_name: text(r.country_name, 80), region_code: text(r.region_code, 12), place_label: text(r.place_label, 200),
        roles: [r.role_2, r.role_3].map((s) => roleLabel(s, labels)).filter(Boolean),
        pronouns: cardExtras({ pronouns: r.pronouns }).pronouns,
      });
    }
    const hasEvents = (await front.prepare("select count(*) as n from sqlite_master where type = 'table' and name = 'signup_events'").first())?.n > 0;
    if (hasEvents) {
      const events = await inChunks(want, async (part) => (await front.prepare(
        `select lower(email) as email, event, detail from signup_events where event like 'policy\\_%' escape '\\'
           and email in (${marks(part.length)}) order by id`
      ).bind(...part).all()).results);
      const byEmail = new Map();
      for (const e of events) byEmail.set(e.email, [...(byEmail.get(e.email) ?? []), e]);
      for (const [email, list] of byEmail) { const d = out.get(email); if (d) d.policies = policyReads(list); }
    }
    return out;
  } catch (e) {
    console.error('website card details unavailable', { cards: want.length, error: e?.name ?? 'Error' });
    return null;
  }
}
