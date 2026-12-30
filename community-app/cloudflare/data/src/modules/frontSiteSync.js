// Front-site sign-ups into the community's list (Joey, Nov 27: "Front site sign-ups" on Cloudflare, no Supabase).
// The public site saves its sign-up cards in its own D1 (ifc-front-site, bound here as FRONT_DB, read only). Every 10
// minutes this copies the cards the community doesn't have yet into onboarding_signups, so they show in Super Admin,
// Onboarding. Each front card is copied once: front_site_sync (migration 0011) keeps the last front id read, saved in the
// same batch as that page's copies, so a card the Super Admin removes, or that goes with a deleted account, stays gone.
// One card per email: a card already here (from the community's own intake, or an earlier copy) is left as it is. Cards
// whose person unsubscribed, or that carry no consent, are not copied. Runs only while the onboarding module is on and
// FRONT_DB is bound (staging only); otherwise it does nothing. FRONT_DB is only read: frontRead() refuses anything but a
// select, since a D1 binding can't be made read only.
import { moduleOn } from '../modules.js';
import { cleanReferralCode } from './inviteFrontSignup.js';
import { alertJoinRequests } from './inviteOnlyJoin.js';
import { cardExtras } from './frontDoorV2.js';
import { bridgeRoleLabels } from '../roleCategoriesV2.js';
import { cleanPlatform, cleanSocialUrl, cleanWhyOther, SOCIAL_COLUMNS } from './signupSocial.js';

const WHY = ['find_collaborators', 'cast_or_crew', 'learn_and_grow', 'get_work_seen', 'find_paid_work', 'come_to_events'];
const EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const PAGE = 200;
const MAX_PAGES = 20; // 4,000 new cards a run; the rest wait for the next run

const text = (v, max) => {
  const t = typeof v === 'string' ? v.trim() : '';
  return t === '' ? null : t.slice(0, max);
};
const titleCase = (slug) => slug.split(/[-_\s]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

/** The front site's role slug ("re-recording-mixer") as the community's role label ("Re-recording Mixer"). */
export function roleLabel(slug, labels) {
  const s = String(slug ?? '').trim().toLowerCase();
  if (!s) return null;
  return labels.get(s) ?? titleCase(s).slice(0, 60);
}

/**
 * One front-site card in the community's shape, or null when it can't meet the community's rules (no valid email, no
 * name, no city). Empty text becomes null, names are cut to their limits, a work link must start with http(s)://, the
 * reasons keep only the community's six choices.
 */
export function mapFrontCard(row, labels = new Map()) {
  const email = String(row.email ?? '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) return null;
  const first = text(row.first_name, 60), last = text(row.last_name, 60);
  const city = text(row.city, 80) ?? text(row.place_label, 80);
  const country = text(row.country, 80) ?? text(row.country_name, 80) ?? 'US';
  if (!first || !last || !city) return null;
  let role = roleLabel(row.role, labels) ?? 'Other';
  let roleOther = null;
  if (role.toLowerCase() === 'other') {
    roleOther = text(row.role_other, 60);
    role = roleOther ? 'other' : 'Other';
  }
  const link = text(row.work_link, 300);
  let why = [];
  try { const w = JSON.parse(row.why_joining ?? '[]'); if (Array.isArray(w)) why = w.map(String); } catch { /* none */ }
  // KC-008: a reason that is not one of the six (an older card's free text) is kept as the Other answer, not dropped.
  const free = why.map((w) => w.trim()).filter((w) => w && !WHY.includes(w));
  why = [...new Set(why.filter((w) => WHY.includes(w)))].sort();
  const platform = cleanPlatform(row.social_platform), social = cleanSocialUrl(row.social_url);
  return {
    email, first_name: first, last_name: last, role, role_other: roleOther, country,
    state: text(row.state, 80), city,
    work_link: link && /^https?:\/\/\S+$/i.test(link) ? link : null,
    why_joining: JSON.stringify(why),
    // KC-008 (migration 0093): the social profile (both or neither) and the Other reason.
    social_platform: platform && social ? platform : null, social_url: platform && social ? social : null,
    why_other: cleanWhyOther(row.why_other) ?? cleanWhyOther(free.join('; ')),
    created_at: text(row.created_at, 40) ?? new Date().toISOString(),
    // The invite code the card came with on the main site (invite_to_front_signup; front Worker migration 0003), when valid.
    ...(cleanReferralCode(row.referral_code) ? { referral_code: cleanReferralCode(row.referral_code) } : {}),
  };
}

/** The front site's database, for selects only. */
export function frontRead(db) {
  return { prepare: (sql) => { if (!/^\s*select\b/i.test(sql)) throw new Error('FRONT_DB is only read here.'); return db.prepare(sql); } };
}

/** The job: { status, body: { copied, skipped } } like the other scheduled jobs. */
export async function syncFrontSiteSignups(env) {
  if (!env.FRONT_DB) return { status: 503, body: { error: 'No front-site database bound here.' } };
  if (!(await moduleOn(env, 'onboarding'))) return { status: 200, body: { off: true } };
  // ROLES-002: the role_categories_v2 roles count only while that switch is on (roleCategoriesV2.js).
  const labels = await bridgeRoleLabels(env);
  const front = frontRead(env.FRONT_DB);
  const state = await env.DB.prepare('select last_front_id from front_site_sync where id = 1').first();
  let after = Number(state?.last_front_id ?? 0);
  let copied = 0, skipped = 0;
  const fresh = []; // the cards copied this run, for the Super Admins' notifications (invite_only_join)
  // The front site's referral_code column (its migration 0003) is read once it exists there; before that, cards come without.
  const cols = (await front.prepare("select name from pragma_table_info('onboarding_signups')").all()).results.map((r) => r.name);
  const withCode = cols.includes('referral_code');
  // front_door_v2: the card's photo key, bio and pronouns (the website's newer columns) are carried WHATEVER the switch
  // (PHOTO-001, Dec 19, 2026: photos taken while it is off must not be lost), once migration 0062 has added them here, and
  // each read only once it exists on the website; cardExtras keeps a value only when it meets the rules, else null. Showing
  // them (Admin list, photo route) and using them on the claim stay behind the switch (frontDoorOn, in those modules).
  const mine = (await env.DB.prepare("select name from pragma_table_info('onboarding_signups')").all()).results.map((r) => r.name);
  const v2 = ['photo_key', 'bio', 'pronouns'].every((c) => mine.includes(c));
  const extraCols = v2 ? ['photo_key', 'bio', 'pronouns'].filter((c) => cols.includes(c)) : [];
  // KC-008: the social profile and the Other reason, once migration 0093 is here; each read from the website once it exists there.
  const social = SOCIAL_COLUMNS.every((c) => mine.includes(c));
  const socialRead = social ? SOCIAL_COLUMNS.filter((c) => cols.includes(c)) : [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { results } = await front.prepare(
      `select id, email, first_name, last_name, role, role_other, country, country_name, state, city, place_label, work_link,
              why_joining, created_at, consent, unsubscribed_at${withCode ? ', referral_code' : ''}${extraCols.map((c) => ', ' + c).join('')}${socialRead.map((c) => ', ' + c).join('')}
         from onboarding_signups where id > ?1 order by id limit ?2`
    ).bind(after, PAGE).all();
    if (!results.length) break;
    const last = results[results.length - 1].id;
    const cards = results.map((r) => {
      if (r.unsubscribed_at || !String(r.consent ?? '').trim()) return null;
      const c = mapFrontCard(r, labels);
      return c && v2 ? { ...c, ...cardExtras(r) } : c;
    });
    skipped += cards.filter((c) => !c).length;
    // Before migration 0062 the three columns are not named at all: that database has none of them.
    const stmts = cards.filter(Boolean).map((c) => env.DB.prepare(
      `insert into onboarding_signups (id, email, first_name, last_name, role, role_other, country, state, city, work_link,
         why_joining, created_at, updated_at, referral_code${v2 ? ', photo_key, bio, pronouns' : ''}${social ? ', social_platform, social_url, why_other' : ''})
       values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13${v2 ? ', ?14, ?15, ?16' : ''}${social ? (v2 ? ', ?17, ?18, ?19' : ', ?14, ?15, ?16') : ''}) on conflict (email) do nothing`
    ).bind(crypto.randomUUID(), c.email, c.first_name, c.last_name, c.role, c.role_other, c.country, c.state, c.city,
      c.work_link, c.why_joining, c.created_at, c.referral_code ?? null, ...(v2 ? [c.photo_key ?? null, c.bio ?? null, c.pronouns ?? null] : []),
      ...(social ? [c.social_platform ?? null, c.social_url ?? null, c.why_other ?? null] : [])));
    // The place read so far moves on with the copies, in one all-or-nothing batch: a failed page is read again next run.
    stmts.push(env.DB.prepare('update front_site_sync set last_front_id = ?1 where id = 1').bind(last));
    const out = await env.DB.batch(stmts);
    copied += out.slice(0, -1).reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
    const kept = cards.filter(Boolean);
    fresh.push(...kept.filter((_, i) => (out[i]?.meta?.changes ?? 0) > 0));
    after = last;
    if (results.length < PAGE) break;
  }
  await alertJoinRequests(env, fresh);
  return { status: 200, body: { copied, skipped } };
}
