// Memberships and payments: piece 11 of moving the app to Cloudflare. Each route stands in for the Supabase function,
// row rule, trigger or Edge Function named next to it (20261113100000_memberships_payments.sql, as the later files left
// it, and supabase/functions/{create-checkout,billing-portal,stripe-status,stripe-webhook} with _shared/stripe.ts), with
// the same refusal words and the row shapes supabaseBilling.ts maps.
//
// Off by default, exactly as on Supabase: there are no paid tiers for a year, and until the Stripe secret key is set
// every Stripe call answers 503 "Not connected yet: Stripe", checkout plans say ready: false and billing_summary says
// billingConnected: false. Hand-set tiers, discount codes, Ambassadors and referral links work without Stripe, as there.
//
// The keys, by the owner's rule on Cloudflare (as services.js does for API keys): the Stripe secret key and the webhook
// signing secret are the data service's own secrets, STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET, which the owner types
// into the Cloudflare dashboard himself (Supabase kept them in Vault, pasted in Admin, Billing). The publishable key, a
// public value, is STRIPE_PUBLISHABLE_KEY. Nothing of a secret is ever read out, not even its last 4 characters, so
// both hints are null and "connected at" isn't known. Saving or removing keys in Admin refuses with one sentence
// pointing to the dashboard. The mode (test or live) comes from the secret key's prefix. "Check connection" asks Stripe
// (GET /v1/account) as the stripe-status Edge Function did and records the answer in billing_settings.
//
// Stripe is called over plain HTTPS with fetch (no package). The webhook at POST /stripe-webhook checks the
// Stripe-Signature header on the raw body exactly as _shared/stripe.ts verifyStripeSignature does (HMAC-SHA256 of
// "timestamp.body" with Web Crypto, 5 minutes' tolerance, constant-time compare), then applies the event once
// (public.apply_stripe_event) in one atomic batch.
//
// D1 starts with no billing_settings or tier_plans rows (Supabase's migration made them; moved data brings them):
// a missing settings row reads as the column defaults and is made on first save, and a missing plan reads as
// Supabase's starting plan for that tier.
import { anyone, member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { onNewReferral } from './greenRooms.js';
import { auditStatement } from '../audit.js';
import { Problems, btrim, isReservedHandle } from '../rules/profile.js';
import { demoOn, visitorPhotoOf } from '../profiles.js';
import { gateOpen } from '../modules.js';
import { inviteRequestCreditOn, invitedCountFor, inviteCountsByMember } from './inviteRequestCredit.js';
import { collectivePlusOn } from './collectivePlus.js';
import { editedPrices, levelTablesReady, mustCheckStripePrice } from '../levelEdits.js';

const fail = (message, status = 400, extra = {}) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean), ...extra }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const bool = (v) => (v === null || v === undefined ? null : v === 1 || v === true);
const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';
const day = (iso) => String(iso).slice(0, 10);

export const STRIPE_NOT_CONNECTED = 'Not connected yet: Stripe. The Super Admin connects it in Admin, Billing.';
/** The one sentence saving or removing Stripe keys answers with on Cloudflare. */
export const STRIPE_KEYS_IN_DASHBOARD = 'Stripe keys are added and removed in the data service’s settings in the Cloudflare dashboard, not here.';
const STRIPE_API = 'https://api.stripe.com/v1';
const SITE = 'https://community.theindiefilmcollective.org';

export const TIERS = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
/** Supabase's starting plans (insert into public.tier_plans ...): the owner's list prices (Dec 19, 2026), and Collective+
 *  Talent & Creator at $39.99 as a plan a member pays for (PLUS-002, Dec 22, 2026; migrations/0094_plus_paths_pricing.sql). */
export const START_PLANS = [['storyteller', 999], ['talent', 1999], ['filmmaker', 2999], ['talent_creator', 3999], ['studio', 4999]];
/** Talent & Creator is a plan, not a member level: a member paying for it has level Creator (filmmaker), and Talent is
 *  added to it (collectivePlus.js activeExtras while collective_plus is on; on the ladder Creator already includes Talent). */
export const TALENT_CREATOR_PLAN = 'talent_creator';
const PLAN_ORDER = ['storyteller', 'talent', 'filmmaker', TALENT_CREATOR_PLAN, 'studio'];
/** The member level a plan gives. */
export const levelOfPlan = (plan) => (plan === TALENT_CREATOR_PLAN ? 'filmmaker' : plan);
/** Plans members can't choose or pay for yet (owner, Dec 22, 2026: "Studio is not available yet"). Members who already
 *  have one keep it: an existing subscription to it still renews through the webhook, and the Super Admin can still set it. */
export const NOT_AVAILABLE_PLANS = Object.freeze(['studio']);
export const STUDIO_NOT_AVAILABLE = 'Studio isn’t available yet.';
export const TALENT_CREATOR_NEEDS_PLUS = 'Collective+ Talent & Creator is offered while Collective+ levels is on.';

// The keys -----------------------------------------------------------------------------------------------------------

const envValue = (env, name) => (typeof env[name] === 'string' && env[name].trim() !== '' ? env[name].trim() : null);
const secretKey = (env) => envValue(env, 'STRIPE_SECRET_KEY');
const webhookSecret = (env) => envValue(env, 'STRIPE_WEBHOOK_SECRET');
const publishableKey = (env) => envValue(env, 'STRIPE_PUBLISHABLE_KEY');
/** billing_settings.stripe_mode: from the secret key's prefix, else the publishable key's. */
function stripeMode(env) {
  const sk = /^[sr]k_(test|live)_/.exec(secretKey(env) ?? '');
  if (sk) return sk[1];
  const pk = /^pk_(test|live)_/.exec(publishableKey(env) ?? '');
  return pk ? pk[1] : null;
}
const siteUrl = (env) => (envValue(env, 'APP_ORIGIN') ?? SITE).replace(/\/+$/, '');

// Rows ----------------------------------------------------------------------------------------------------------------

const SETTING_DEFAULTS = {
  id: 1, grace_days: 7, referral_links_for: 'ambassadors', referral_reward_kind: 'credit', referral_reward_cents: 999, referral_window_days: 30,
  stripe_mode: null, stripe_publishable_key: null, stripe_secret_hint: null, stripe_webhook_hint: null, stripe_connected_at: null,
  stripe_check_at: null, stripe_check_ok: null, stripe_check_message: null, updated_at: null,
};
/** The one billing_settings row (its column defaults while D1 has none yet). */
export async function settingsRow(env) {
  return { ...SETTING_DEFAULTS, ...((await env.DB.prepare('select * from billing_settings order by id desc limit 1').first()) ?? {}) };
}
/** to_jsonb(billing_settings) - 'stripe_secret_vault_id' - 'stripe_webhook_vault_id' */
function settingsOut(s) {
  const { stripe_secret_vault_id: _a, stripe_webhook_vault_id: _b, ...rest } = s;
  return { ...rest, stripe_check_ok: bool(rest.stripe_check_ok) };
}

/**
 * tier_plans, with Supabase's starting plan for any tier D1 has no row for yet. price_cents is what a new sign-up pays now:
 * the Super Admin's edited price while member_levels_editor is on (MOD-001), else tier_plans'. Everything that shows or
 * charges a price reads it here. list_cents is tier_plans' own price, before any edit.
 */
export async function planRows(env) {
  const rows = new Map((await env.DB.prepare('select tier, price_cents, trial_days, stripe_price_id, updated_at from tier_plans').all()).results.map((r) => [r.tier, r]));
  for (const [tier, price] of START_PLANS) if (!rows.has(tier)) rows.set(tier, { tier, price_cents: price, trial_days: 0, stripe_price_id: null, updated_at: null });
  const edits = await editedPrices(env);
  return [...rows.values()].filter((p) => p.tier !== 'community').map((p) => ({ ...p, list_cents: p.price_cents, price_cents: edits.get(p.tier) ?? p.price_cents })).sort((a, b) => a.price_cents - b.price_cents || PLAN_ORDER.indexOf(a.tier) - PLAN_ORDER.indexOf(b.tier));
}

const profileOf = (env, id) => env.DB.prepare('select id, display_name, handle, tier, is_ai, deleted_at, created_at from profiles where id = ?1').bind(id).first();
/** private.display_name_of */
const displayNameOf = async (env, id) => (id ? (await env.DB.prepare('select display_name from profiles where id = ?1').bind(id).first())?.display_name : null) ?? 'a member';
const grantOf = (env, id) => env.DB.prepare('select * from tier_grants where profile_id = ?1').bind(id).first();
const subscriptionOf = (env, id) => env.DB.prepare('select * from subscriptions where profile_id = ?1').bind(id).first();
const customerOf = (env, id) => env.DB.prepare('select * from billing_customers where profile_id = ?1').bind(id).first();
const isAmbassadorRow = async (env, id) => Boolean(await env.DB.prepare('select 1 from ambassadors where profile_id = ?1').bind(id).first());

// The tier rules ------------------------------------------------------------------------------------------------------

/** private.subscription_gives_access */
export function subscriptionGivesAccess(s, now = nowIso()) {
  if (!s) return false;
  if (s.status === 'trialing' || s.status === 'active') return true;
  if (s.status === 'past_due') return Boolean(s.grace_until && s.grace_until > now);
  if (s.status === 'canceled') return Boolean(s.current_period_end && s.current_period_end > now);
  return false;
}

/** private.effective_tier over rows already read: an active hand-set grant, else a subscription that gives access, else free. */
function tierFrom(p, g, s, now = nowIso()) {
  if (!p || p.deleted_at) return 'community';
  if (!g && !s) return p.tier;
  if (g && (!g.ends_at || g.ends_at > now)) return g.tier;
  if (subscriptionGivesAccess(s, now)) return s.tier;
  return 'community';
}

/** private.effective_tier: the tier a member has right now, paid plans included (for other modules once billing is on). */
export async function effectiveTier(env, who) {
  if (!who) return 'community';
  const [p, g, s] = await Promise.all([profileOf(env, who), grantOf(env, who), subscriptionOf(env, who)]);
  return tierFrom(p, g, s);
}

/** private.sync_tier, given the member's rows as they will be after this batch: the profile's tier and its audit line. */
function syncTierStatements(env, actorId, p, g, s, now = nowIso()) {
  if (!p) return { tier: 'community', statements: [] };
  const t = tierFrom(p, g, s, now);
  if (t === p.tier) return { tier: t, statements: [] };
  return { tier: t, statements: [
    env.DB.prepare('update profiles set tier = ?2 where id = ?1').bind(p.id, t),
    auditStatement(env, actorId, 'billing', `Tier for ${p.display_name ?? 'a member'} is now ${t}`, { detail: `Was ${p.tier}.` }),
  ] };
}

/** public.refresh_tiers (the scheduled job's tier refresh): members whose saved tier is out of date get it synced. */
export async function refreshTiers(env) {
  const { results } = await env.DB.prepare(`select p.id from profiles p where p.deleted_at is null
    and (exists (select 1 from tier_grants g where g.profile_id = p.id) or exists (select 1 from subscriptions s where s.profile_id = p.id))`).all();
  let n = 0;
  for (const { id } of results) {
    const [p, g, s] = await Promise.all([profileOf(env, id), grantOf(env, id), subscriptionOf(env, id)]);
    const { statements } = syncTierStatements(env, null, p, g, s);
    if (statements.length) { await env.DB.batch(statements); n += 1; }
  }
  return n;
}

/** private.may_have_referral_link */
async function mayHaveReferralLink(env, who, s = null) {
  const p = await env.DB.prepare('select is_ai, deleted_at from profiles where id = ?1').bind(who).first();
  if (!p || p.deleted_at || p.is_ai === 1) return false;
  const settings = s ?? (await settingsRow(env));
  return settings.referral_links_for === 'everyone' || (await isAmbassadorRow(env, who));
}

/** private.queue_email: one email waiting in the outbox, to a member who isn't deleted or an AI account. */
const queueEmail = (env, template, recipient, data, now) => env.DB.prepare(`insert into email_outbox (template, profile_id, application_id, data, created_at)
  select ?1, p.id, null, json_patch(json_object('firstName', coalesce(nullif(trim(substr(trim(p.display_name), 1, instr(trim(p.display_name) || ' ', ' ') - 1)), ''), 'there')), ?3), ?4
  from profiles p where p.id = ?2 and p.deleted_at is null and p.is_ai = 0`).bind(template, recipient, JSON.stringify(data ?? {}), now);

// Summary, plans and settings -----------------------------------------------------------------------------------------

/** public.billing_summary */
async function billingSummary({ env, actor, url }) {
  return run(async () => {
    if (!actor.signedIn) refuse('Sign in to see your membership.');
    const who = url.searchParams.get('member') || actor.id;
    if (who !== actor.id && !isSuperAdmin(actor)) refuse('Member not found.');
    const [p, g, s, c, bs, amb, plans] = await Promise.all([profileOf(env, who), grantOf(env, who), subscriptionOf(env, who), customerOf(env, who), settingsRow(env), isAmbassadorRow(env, who), planRows(env)]);
    const now = nowIso();
    const source = g && (!g.ends_at || g.ends_at > now) ? 'hand' : subscriptionGivesAccess(s, now) ? 'stripe' : 'free';
    return json({
      tier: tierFrom(p, g, s, now), source,
      handTier: g ? { tier: g.tier, endsAt: g.ends_at, note: isSuperAdmin(actor) ? g.note : null } : null,
      subscription: s ? { tier: s.tier, plan: s.plan ?? s.tier, status: s.status, trialEnd: s.trial_end, currentPeriodEnd: s.current_period_end, cancelAtPeriodEnd: s.cancel_at_period_end === 1, graceUntil: s.grace_until,
        // Their own price: what it was sold at. A row from before that was kept joined at tier_plans' price, never an edited one.
        priceCents: s.price_cents ?? plans.find((x) => x.tier === (s.plan ?? s.tier))?.list_cents ?? null } : null,
      trialAvailable: !c?.trial_used_at && !s,
      billingConnected: secretKey(env) !== null,
      isAmbassador: amb,
      canHaveReferralLink: (p?.is_ai ?? 0) !== 1 && (bs.referral_links_for === 'everyone' || amb),
    });
  });
}

/** "plans are public" on tier_plans: every paid plan, cheapest first. */
async function tierPlans({ env }) {
  return json((await planRows(env)).map(({ tier, price_cents, trial_days, stripe_price_id }) => ({ tier, price_cents, trial_days, stripe_price_id })));
}

/** public.save_tier_plan */
async function saveTierPlan({ env, actor, params, request }) {
  return run(async () => {
    const { trial_days: trialDays = null, stripe_price_id: priceId = null } = await readJson(request);
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin changes plans.');
    const old = (await planRows(env)).find((p) => p.tier === params.tier);
    if (!old) refuse('The free tier has no plan.');
    if (![0, 7, 14, 30].includes(trialDays)) refuse('A trial is off, 7, 14 or 30 days.');
    const price = priceId === null ? null : btrim(String(priceId)) || null;
    if (price !== null && !/^price_[A-Za-z0-9]{6,100}$/.test(price)) refuse('A Stripe price ID starts with price_ (copy it from the product in Stripe).');
    const now = nowIso();
    // Members who joined on the Stripe price being replaced still have it: keep it, so their events are still understood.
    const replaced = old.stripe_price_id && old.stripe_price_id !== price && (await levelTablesReady(env)) ? [
      env.DB.prepare(`insert into plan_stripe_prices (stripe_price_id, plan, replaced_at) values (?1, ?2, ?3)
        on conflict (stripe_price_id) do update set plan = excluded.plan, replaced_at = excluded.replaced_at`).bind(old.stripe_price_id, old.tier, now)] : [];
    const result = { tier: old.tier, price_cents: old.price_cents, trial_days: trialDays, stripe_price_id: price, updated_at: now };
    const trial = (d) => (d === 0 ? 'off' : `${d} days`);
    await env.DB.batch([
      env.DB.prepare(`insert into tier_plans (tier, price_cents, trial_days, stripe_price_id, updated_at) values (?1, ?2, ?3, ?4, ?5)
        on conflict (tier) do update set trial_days = excluded.trial_days, stripe_price_id = excluded.stripe_price_id, updated_at = excluded.updated_at`)
        .bind(old.tier, old.list_cents, trialDays, price, now),
      ...replaced,
      auditStatement(env, actor.id, 'billing', `Changed the ${old.tier} plan`, {
        detail: `Trial: ${trial(trialDays)} (was ${trial(old.trial_days)}).${price !== old.stripe_price_id ? ` Stripe price ${price ?? 'removed'}.` : ''}`,
      }),
    ]);
    return json(result);
  });
}

/** "the Super Admin sees billing settings": the row for the Super Admin, nothing for anyone else. */
async function billingSettings({ env, actor }) {
  return json(isSuperAdmin(actor) ? settingsOut(await settingsRow(env)) : null);
}

/** public.save_billing_settings */
async function saveBillingSettings({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    const int = (v) => (Number.isInteger(v) ? v : null);
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin changes billing settings.');
    const grace = int(d.grace_days); const cents = int(d.referral_reward_cents); const window = int(d.referral_window_days);
    if (grace === null || grace < 0 || grace > 30) refuse('The grace period is 0 to 30 days.');
    if (!['everyone', 'ambassadors'].includes(d.referral_links_for)) refuse('Referral links go to everyone or to Ambassadors.');
    if (!['credit', 'discount'].includes(d.referral_reward_kind)) refuse('The reward is account credit or a discount.');
    if (cents === null || cents < 0 || cents > 10000) refuse('The reward is $0 to $100.');
    if (window === null || window < 1 || window > 90) refuse('A referral counts for 1 to 90 days after joining.');
    const now = nowIso();
    const before = await settingsRow(env);
    const n = { ...before, grace_days: grace, referral_links_for: d.referral_links_for, referral_reward_kind: d.referral_reward_kind,
      referral_reward_cents: cents, referral_window_days: window, updated_at: now };
    await env.DB.batch([
      env.DB.prepare(`insert into billing_settings (id, grace_days, referral_links_for, referral_reward_kind, referral_reward_cents, referral_window_days, updated_at)
        values (1, ?1, ?2, ?3, ?4, ?5, ?6) on conflict (id) do update set grace_days = excluded.grace_days, referral_links_for = excluded.referral_links_for,
        referral_reward_kind = excluded.referral_reward_kind, referral_reward_cents = excluded.referral_reward_cents,
        referral_window_days = excluded.referral_window_days, updated_at = excluded.updated_at`)
        .bind(grace, n.referral_links_for, n.referral_reward_kind, cents, window, now),
      auditStatement(env, actor.id, 'billing', 'Changed billing settings', {
        detail: `Grace ${grace} days; referral links for ${n.referral_links_for}; reward ${n.referral_reward_kind} ${cents} cents; counts for ${window} days.`,
      }),
    ]);
    return json(settingsOut(n));
  });
}

// The Stripe connection -----------------------------------------------------------------------------------------------

/** private.stripe_status_json, with the keys read from the environment (set or not, nothing of their values). */
async function stripeStatusJson(env) {
  const [s, last] = await Promise.all([settingsRow(env), env.DB.prepare('select max(received_at) as at from stripe_events').first()]);
  return {
    mode: stripeMode(env), publishableKey: publishableKey(env),
    secretKeySaved: secretKey(env) !== null, secretKeyHint: null,
    webhookSecretSaved: webhookSecret(env) !== null, webhookSecretHint: null,
    connectedAt: null, checkedAt: s.stripe_check_at, checkOk: bool(s.stripe_check_ok), checkMessage: s.stripe_check_message,
    lastEventAt: last?.at ?? null,
  };
}

/** public.stripe_status */
async function stripeStatus({ env, actor }) {
  return run(async () => {
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin can see the Stripe connection.');
    return json(await stripeStatusJson(env));
  });
}

/** public.save_stripe_keys and public.remove_stripe_keys: the keys live in the Cloudflare dashboard. */
async function stripeKeys({ actor }) {
  return run(async () => {
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin connects Stripe.');
    refuse(STRIPE_KEYS_IN_DASHBOARD);
  });
}

/** _shared/stripe.ts formBody: form-encoded with bracketed keys, empty values left out. */
function formBody(fields) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== '') params.append(k, String(v));
  return params.toString();
}
/** _shared/stripe.ts stripeRequest */
function stripeFetch(key, method, path, fields = {}) {
  const body = formBody(fields);
  return fetch(`${STRIPE_API}${path}${method === 'GET' && body ? `?${body}` : ''}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
    ...(method === 'POST' ? { body } : {}),
  });
}

/** _shared/stripe.ts describeAccountCheck: one plain sentence about whether Stripe took the key. */
function describeAccountCheck(status, b, mode) {
  b = b ?? {};
  if (status >= 200 && status < 300 && b.id) {
    const name = b.settings?.dashboard?.display_name || b.business_profile?.name || b.id;
    return { ok: true, message: `Connected to ${name} (${mode ?? 'unknown'} mode).`.slice(0, 300) };
  }
  if (status === 401) return { ok: false, message: 'Stripe didn’t accept the secret key. Paste it again from Stripe, Developers, API keys.' };
  return { ok: false, message: `Stripe answered ${status}${b.error?.message ? `: ${b.error.message}` : ''}`.slice(0, 300) };
}

/** The stripe-status Edge Function ("Check connection"), with public.record_stripe_check. */
async function checkStripe({ env, actor }) {
  if (!isSuperAdmin(actor)) return fail('Only the Super Admin can check the Stripe connection.', 403);
  const key = secretKey(env);
  if (!key) return fail(STRIPE_NOT_CONNECTED, 503, { connected: false });
  let status = 0; let body = {};
  try {
    const res = await stripeFetch(key, 'GET', '/account');
    status = res.status;
    body = await res.json().catch(() => ({}));
  } catch { status = 0; }
  const result = describeAccountCheck(status, body, stripeMode(env));
  await env.DB.prepare(`insert into billing_settings (id, stripe_check_at, stripe_check_ok, stripe_check_message) values (1, ?1, ?2, ?3)
    on conflict (id) do update set stripe_check_at = excluded.stripe_check_at, stripe_check_ok = excluded.stripe_check_ok, stripe_check_message = excluded.stripe_check_message`)
    .bind(nowIso(), result.ok ? 1 : 0, result.message.slice(0, 300)).run();
  return json(await stripeStatusJson(env));
}

// Discount codes ------------------------------------------------------------------------------------------------------

const codeOut = (c) => ({ ...c, space_ids: JSON.parse(c.space_ids || '[]'), active: c.active === 1 });
const codeByText = (env, code) => env.DB.prepare('select * from discount_codes where lower(code) = lower(?1)').bind(btrim(String(code ?? ''))).first();

/** private.code_problem */
function codeProblem(c, now = nowIso()) {
  if (!c || c.active !== 1) return 'That code isn\'t valid.';
  if (c.ends_at && c.ends_at <= now) return 'That code has ended.';
  if (c.max_uses !== null && c.use_count >= c.max_uses) return 'That code has been used up.';
  return null;
}

/** public.check_discount_code, for the signed-in member. */
async function checkCode(env, me, code) {
  const c = await codeByText(env, code);
  let problem = codeProblem(c);
  if (!problem && (await env.DB.prepare('select 1 from discount_code_uses where code_id = ?1 and profile_id = ?2').bind(c.id, me).first())) problem = 'You\'ve already used that code.';
  if (problem) return { valid: false, problem };
  return { valid: true, code: c.code, percentOff: c.percent_off, amountOffCents: c.amount_off_cents, endsAt: c.ends_at, addsToSpaces: JSON.parse(c.space_ids || '[]').length, skipsTrial: true };
}

async function checkDiscountCode({ env, actor, request }) {
  return run(async () => {
    const { code = null } = await readJson(request);
    if (!actor.signedIn) refuse('Sign in to use a code.');
    return json(await checkCode(env, actor.id, code));
  });
}

/** "the Super Admin sees discount codes": newest first. */
async function listCodes({ env, actor }) {
  if (!isSuperAdmin(actor)) return json([]);
  return json((await env.DB.prepare('select * from discount_codes order by created_at desc').all()).results.map(codeOut));
}

/** A timestamp given by the app as ISO text, or null when there is none; NaN when it can't be read. */
const when = (v) => (v === null || v === undefined || v === '' ? null : Number.isNaN(Date.parse(String(v))) ? NaN : new Date(String(v)).toISOString());
const isUuid = (s) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const optInt = (v) => (v === null || v === undefined ? null : Number.isInteger(v) ? v : NaN);
const outside = (v, lo, hi) => Number.isNaN(v) || v < lo || v > hi;

/** public.create_discount_code, with private.check_code_spaces */
async function createCode({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin makes discount codes.');
    const c = d.code === null || d.code === undefined ? null : btrim(String(d.code));
    if (c === null || !/^[A-Za-z0-9][A-Za-z0-9-]{2,31}$/.test(c)) refuse('A code is 3 to 32 letters, numbers or dashes.');
    const percent = optInt(d.percent_off); const amount = optInt(d.amount_off_cents); const maxUses = optInt(d.max_uses);
    if ((percent === null) === (amount === null)) refuse('Choose a percent off or an amount off.');
    if (percent !== null && outside(percent, 1, 100)) refuse('Percent off is 1 to 100.');
    if (amount !== null && outside(amount, 1, 100000)) refuse('The amount off is $0.01 to $1,000.');
    const ends = when(d.ends_at);
    const now = nowIso();
    if (ends !== null && (Number.isNaN(ends) || ends <= now)) refuse('Pick an end date in the future, or leave it empty.');
    if (maxUses !== null && outside(maxUses, 1, 100000)) refuse('A code can be used 1 to 100,000 times.');
    const ids = Array.isArray(d.space_ids) ? d.space_ids : [];
    if (ids.length > 10) refuse('A code can add someone to up to 10 Spaces.');
    const promo = d.stripe_promotion_code_id === null || d.stripe_promotion_code_id === undefined ? null : btrim(String(d.stripe_promotion_code_id)) || null;
    if (promo !== null && !/^promo_[A-Za-z0-9]{6,100}$/.test(promo)) refuse('A Stripe promotion code ID starts with promo_.');
    // private.check_code_spaces
    const unique = [...new Set(ids.map((x) => String(x).toLowerCase()))].sort();
    const spaces = unique.length ? (await env.DB.prepare(`select id, kind, name from spaces where id in (select value from json_each(?1))`).bind(JSON.stringify(unique)).all()).results : [];
    if (spaces.some((s) => s.kind === 'lab')) refuse('A code can never add anyone to Indie Film Lab: every Lab application is reviewed by hand.');
    if (spaces.some((s) => s.kind === 'lounge')) refuse('Everyone is in the Lounge already, so a code doesn\'t need to add it.');
    if (spaces.length !== unique.length || !unique.every(isUuid)) refuse('Space not found.');
    if (await codeByText(env, c)) refuse('That code already exists.');
    const id = crypto.randomUUID();
    const row = { id, code: c, percent_off: percent, amount_off_cents: amount, ends_at: ends, max_uses: maxUses, use_count: 0, space_ids: JSON.stringify(unique),
      stripe_promotion_code_id: promo, active: 1, created_by: actor.id, created_at: now };
    const names = spaces.map((s) => s.name).sort();
    const summary = (percent !== null ? `${percent}% off` : `$${(amount / 100).toFixed(2)} off`)
      + (ends ? `; ends ${day(ends)}` : '') + (maxUses !== null ? `; up to ${maxUses} uses` : '') + (names.length ? `; adds to ${names.join(', ')}` : '') + '.';
    await env.DB.batch([
      env.DB.prepare(`insert into discount_codes (id, code, percent_off, amount_off_cents, ends_at, max_uses, use_count, space_ids, stripe_promotion_code_id, active, created_by, created_at)
        values (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8, 1, ?9, ?10)`).bind(id, c, percent, amount, ends, maxUses, row.space_ids, promo, actor.id, now),
      auditStatement(env, actor.id, 'billing', `Made discount code ${c}`, { detail: summary }),
    ]);
    return json(codeOut(row));
  });
}

/** public.set_discount_code_active */
async function setCodeActive({ env, actor, params, request }) {
  return run(async () => {
    const { active = null } = await readJson(request);
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin manages discount codes.');
    const c = isUuid(params.id) ? await env.DB.prepare('select * from discount_codes where id = ?1').bind(params.id).first() : null;
    if (!c) refuse('Code not found.');
    const on = active === true;
    await env.DB.batch([
      env.DB.prepare('update discount_codes set active = ?2 where id = ?1').bind(c.id, on ? 1 : 0),
      auditStatement(env, actor.id, 'billing', `${on ? 'Turned on' : 'Turned off'} discount code ${c.code}`, { detail: `${c.use_count} used it.` }),
    ]);
    return json(codeOut({ ...c, active: on ? 1 : 0 }));
  });
}

// Checkout and the billing portal -------------------------------------------------------------------------------------

/** public.checkout_plan, for the signed-in member. Refuses (Problems) in its words. */
async function checkoutPlan(env, actor, tier, code) {
  const me = actor.signedIn ? actor.id : null;
  if (!me) refuse('Join the Collective first. It\'s free.');
  const p = await profileOf(env, me);
  if ((p?.is_ai ?? 0) === 1) refuse('AI accounts don\'t have memberships.');
  const plan = (await planRows(env)).find((x) => x.tier === tier);
  if (!plan) refuse('Community is free: there\'s nothing to pay.');
  const s = await subscriptionOf(env, me);
  if (subscriptionGivesAccess(s)) refuse('You already have a membership. Change it from Manage billing.');
  if (NOT_AVAILABLE_PLANS.includes(plan.tier)) refuse(STUDIO_NOT_AVAILABLE);
  if (plan.tier === TALENT_CREATOR_PLAN && !(await collectivePlusOn(env))) refuse(TALENT_CREATOR_NEEDS_PLUS);
  let codeInfo = null; let c = null;
  if (code !== null && code !== undefined && btrim(String(code)) !== '') {
    codeInfo = await checkCode(env, me, code);
    if (!codeInfo.valid) refuse(codeInfo.problem);
    c = await codeByText(env, code);
  }
  const cust = await customerOf(env, me);
  // One trial per person; a code skips the trial.
  const trial = c || cust?.trial_used_at || s ? 0 : plan.trial_days;
  return { tier: plan.tier, priceCents: plan.price_cents, trialDays: trial, stripePriceId: plan.stripe_price_id, stripeCustomerId: cust?.stripe_customer_id ?? null,
    profileId: me, codeId: c?.id ?? null, promotionCodeId: c?.stripe_promotion_code_id ?? null, code: codeInfo,
    ready: secretKey(env) !== null && plan.stripe_price_id !== null };
}

async function getCheckoutPlan({ env, actor, request }) {
  return run(async () => {
    const { tier = null, code = null } = await readJson(request);
    return json(await checkoutPlan(env, actor, tier, code));
  });
}

/** _shared/stripe.ts checkoutSessionFields: the Checkout Session for a plan, our own ids in its metadata. */
function checkoutSessionFields(plan, site, email) {
  if (!plan.stripePriceId) return { ok: false, error: 'This tier isn’t set up in Stripe yet. The Super Admin adds its price in Admin, Billing.' };
  if (plan.codeId && !plan.promotionCodeId) return { ok: false, error: 'That code isn’t set up in Stripe yet. Try again without it, or ask the Super Admin.' };
  return { ok: true, fields: {
    mode: 'subscription',
    'line_items[0][price]': plan.stripePriceId,
    'line_items[0][quantity]': 1,
    client_reference_id: plan.profileId,
    customer: plan.stripeCustomerId ?? undefined,
    customer_email: plan.stripeCustomerId ? undefined : email ?? undefined,
    'metadata[profile_id]': plan.profileId,
    'metadata[code_id]': plan.codeId ?? undefined,
    'metadata[tier]': plan.tier,
    'subscription_data[metadata][profile_id]': plan.profileId,
    'subscription_data[trial_period_days]': plan.trialDays > 0 ? plan.trialDays : undefined,
    payment_method_collection: 'always',
    'discounts[0][promotion_code]': plan.promotionCodeId ?? undefined,
    success_url: `${site}/settings?checkout=done#membership`,
    cancel_url: `${site}/settings?checkout=cancelled#membership`,
  } };
}

export const PRICE_CHANGED = 'The price has changed since this page opened. Nothing was charged. Reload the page to see it, then try again.';
export const PRICE_NOT_READY = 'This level’s new price isn’t set up for payment yet. Nothing was charged. Please try again later.';
/**
 * Whether the Stripe price saved for a plan charges exactly what we show: the same amount in US dollars, every month. Stripe
 * prices can't be edited, so after a price edit the plan needs a new one; until its id is saved in Admin, Billing, checkout
 * refuses rather than charge another amount. Any doubt (no answer, a changed or switched-off price) is a no.
 */
async function stripePriceMatches(key, plan) {
  try {
    const res = await stripeFetch(key, 'GET', `/prices/${encodeURIComponent(plan.stripePriceId)}`);
    if (!res.ok) return false;
    const p = await res.json();
    return p.active === true && p.currency === 'usd' && p.unit_amount === plan.priceCents && p.recurring?.interval === 'month' && p.recurring?.interval_count === 1;
  } catch { return false; }
}

/** The create-checkout Edge Function: a Stripe Checkout Session's address for a paid tier. */
async function createCheckout({ env, actor, request }) {
  if (!actor.signedIn) return fail('Sign in first.', 401);
  const key = secretKey(env);
  if (!key) return fail(STRIPE_NOT_CONNECTED, 503, { connected: false });
  let body;
  try { body = JSON.parse((await request.text()) || 'null') ?? {}; } catch { return fail('That request can’t be read.', 400); }
  let plan;
  try { plan = await checkoutPlan(env, actor, String(body.tier ?? ''), body.code ? String(body.code) : null); } catch (e) {
    if (e instanceof Problems) return fail(e.message, 400);
    throw e;
  }
  // The price the member was shown is the price now, or checkout doesn't open (MOD-001). The app always sends it; a page
  // opened before that is only asked to while prices can be edited.
  const guarded = await mustCheckStripePrice(env, plan.tier);
  if (body.price_cents === undefined ? guarded : body.price_cents !== plan.priceCents) return fail(PRICE_CHANGED, 409);
  const email = (await env.DB.prepare('select email from profiles where id = ?1').bind(actor.id).first())?.email ?? null;
  const built = checkoutSessionFields(plan, siteUrl(env), email);
  if (!built.ok) return fail(built.error, 409);
  if (guarded && !(await stripePriceMatches(key, plan))) return fail(PRICE_NOT_READY, 409);
  let res; let session = {};
  try { res = await stripeFetch(key, 'POST', '/checkout/sessions', built.fields); session = await res.json().catch(() => ({})); } catch { res = null; }
  if (!res?.ok || !session.url) return fail(`Stripe couldn’t open checkout${session.error?.message ? `: ${session.error.message}` : '.'}`, 502);
  return json({ url: session.url });
}

/** The billing-portal Edge Function: Stripe's own billing portal for the member's own Stripe customer. */
async function billingPortal({ env, actor }) {
  if (!actor.signedIn) return fail('Sign in first.', 401);
  const key = secretKey(env);
  if (!key) return fail(STRIPE_NOT_CONNECTED, 503, { connected: false });
  const customer = await customerOf(env, actor.id);
  if (!customer?.stripe_customer_id) return fail('You don’t have a paid membership yet. Choose a tier first.', 404);
  let res; let session = {};
  try {
    res = await stripeFetch(key, 'POST', '/billing_portal/sessions', { customer: customer.stripe_customer_id, return_url: `${siteUrl(env)}/settings#membership` });
    session = await res.json().catch(() => ({}));
  } catch { res = null; }
  if (!res?.ok || !session.url) return fail('Stripe couldn’t open the billing portal. Try again in a moment.', 502);
  return json({ url: session.url });
}

// Hand-set tiers ------------------------------------------------------------------------------------------------------

/** public.set_member_tier */
async function setMemberTier({ env, actor, params, request }) {
  return run(async () => {
    const { tier = null, ends_at: endsAt = null, note = '' } = await readJson(request);
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin sets tiers by hand.');
    const p = await profileOf(env, params.id);
    if (!p || p.deleted_at) refuse('Member not found.');
    if (p.is_ai === 1) refuse('AI accounts don\'t have tiers.');
    if (!TIERS.includes(tier)) refuse('Choose a tier.');
    const ends = when(endsAt);
    const now = nowIso();
    if (ends !== null && (Number.isNaN(ends) || ends <= now)) refuse('Pick an end date in the future, or leave it empty.');
    const text = String(note ?? '');
    if ([...text].length > 300) refuse('Keep the note under 300 characters.');
    const g = { profile_id: p.id, tier, ends_at: ends, note: text, granted_by: actor.id, granted_at: now };
    const sync = syncTierStatements(env, actor.id, p, g, await subscriptionOf(env, p.id), now);
    await env.DB.batch([
      env.DB.prepare(`insert into tier_grants (profile_id, tier, ends_at, note, granted_by, granted_at) values (?1, ?2, ?3, ?4, ?5, ?6)
        on conflict (profile_id) do update set tier = excluded.tier, ends_at = excluded.ends_at, note = excluded.note, granted_by = excluded.granted_by, granted_at = excluded.granted_at`)
        .bind(p.id, tier, ends, text, actor.id, now),
      auditStatement(env, actor.id, 'billing', `Set ${p.display_name}'s tier by hand to ${tier}`, { detail: (ends ? `Until ${day(ends)}.` : 'No end date.') + (text ? ` ${text}` : '') }),
      ...sync.statements,
    ]);
    return json({ tier: sync.tier, endsAt: ends, source: 'hand' });
  });
}

/** public.clear_member_tier */
async function clearMemberTier({ env, actor, params }) {
  return run(async () => {
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin sets tiers by hand.');
    const g = await grantOf(env, params.id);
    if (!g) refuse('This member has no hand-set tier.');
    const [p, s, name] = await Promise.all([profileOf(env, params.id), subscriptionOf(env, params.id), displayNameOf(env, params.id)]);
    const out = [env.DB.prepare('delete from tier_grants where profile_id = ?1').bind(g.profile_id)];
    // With no subscription either, the member goes back to free.
    let after = p;
    if (!s && p) { out.push(env.DB.prepare("update profiles set tier = 'community' where id = ?1").bind(p.id)); after = { ...p, tier: 'community' }; }
    out.push(auditStatement(env, actor.id, 'billing', `Removed ${name}'s hand-set tier`, { detail: `Was ${g.tier}. Billing decides from now on.` }));
    const sync = syncTierStatements(env, actor.id, after, null, s);
    await env.DB.batch([...out, ...sync.statements]);
    return json({ tier: sync.tier });
  });
}

// Ambassadors and referral links --------------------------------------------------------------------------------------

/** "Ambassadors are public", with each person's name and handle as the profiles rules let the reader see them. */
async function listAmbassadors({ env, actor }) {
  const demo = await demoOn(env);
  const { results } = await env.DB.prepare(`select a.profile_id, a.space_id, a.added_at, p.id as pid, p.display_name, p.handle from ambassadors a
    left join profiles p on p.id = a.profile_id and (p.trashed_at is null or p.id = ?1) and (p.is_demo = 0 or ?2 = 1)`).bind(actor.id ?? null, demo ? 1 : 0).all();
  return json(results.map((r) => ({ profile_id: r.profile_id, space_id: r.space_id, added_at: r.added_at, profiles: r.pid ? { display_name: r.display_name, handle: r.handle } : null })));
}

async function ambassadorCheck({ env, params }) {
  return json(await isAmbassadorRow(env, params.id));
}

/** public.set_ambassador */
async function setAmbassador({ env, actor, request }) {
  return run(async () => {
    const { member: who = null, on_program: on = null, space = null } = await readJson(request);
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin invites Ambassadors.');
    const p = typeof who === 'string' ? await profileOf(env, who) : null;
    if (!p || p.deleted_at) refuse('Member not found.');
    if (p.is_ai === 1) refuse('AI accounts can\'t be Ambassadors.');
    const now = nowIso();
    if (!on) {
      const s = await settingsRow(env);
      const out = [env.DB.prepare('delete from ambassadors where profile_id = ?1').bind(p.id)];
      if (s.referral_links_for === 'ambassadors') out.push(env.DB.prepare('update referral_links set revoked_at = ?2 where owner_id = ?1 and revoked_at is null').bind(p.id, now));
      out.push(auditStatement(env, actor.id, 'billing', `Removed ${p.display_name} from the Ambassador program`));
      await env.DB.batch(out);
      return json({ ambassador: false });
    }
    let s = null;
    const out = [];
    if (space !== null && space !== undefined) {
      s = typeof space === 'string' ? await env.DB.prepare('select id, kind, name from spaces where id = ?1').bind(space).first() : null;
      if (!s) refuse('Space not found.');
      if (s.kind !== 'group') refuse('An Ambassador hosts a group Space, never the Lounge or Indie Film Lab.');
      // Host = that Space's moderator, and nothing more.
      out.push(env.DB.prepare('insert into space_moderators (space_id, profile_id) values (?1, ?2) on conflict do nothing').bind(s.id, p.id));
      out.push(env.DB.prepare('insert into space_members (space_id, profile_id) values (?1, ?2) on conflict do nothing').bind(s.id, p.id));
    }
    const existing = await env.DB.prepare('select space_id from ambassadors where profile_id = ?1').bind(p.id).first();
    out.push(env.DB.prepare(`insert into ambassadors (profile_id, space_id, added_by, added_at) values (?1, ?2, ?3, ?4)
      on conflict (profile_id) do update set space_id = coalesce(excluded.space_id, ambassadors.space_id)`).bind(p.id, s?.id ?? null, actor.id, now));
    out.push(auditStatement(env, actor.id, 'billing', `Made ${p.display_name} an Ambassador`, { detail: s ? `Hosts ${s.name}.` : null }));
    await env.DB.batch(out);
    return json({ ambassador: true, spaceId: s?.id ?? existing?.space_id ?? null });
  });
}

async function sha256HexOf(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// Short referral links (migrations/0026_short_referral_links.sql; Joey, Nov 29, 2026). A short code is the member's handle,
// or six random letters and digits; it never changes once given. Long tokens are 43 characters, so they never look like one.
const SHORT_CODE = /^[a-z0-9_-]{3,30}$/i;
const CODE_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const randomCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('');

/** The switch short_referral_links: on only when its row says so (it starts off). It decides who gets a code; a code already
 * given keeps working when the switch is off, so links people shared never break. */
async function shortLinksOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'short_referral_links'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'short_referral_links'));
}

/** Another member's link has this code (any case). */
const codeHeldByOther = async (env, code, owner) => Boolean(await env.DB.prepare(
  'select 1 from referral_links where short_code is not null and lower(short_code) = lower(?1) and owner_id is not ?2').bind(code, owner).first());

/** The member's short code: the one an earlier link of theirs had, else their handle, else a random code that is neither
 * another link's code nor anyone's handle. */
async function shortCodeFor(env, owner) {
  const mine = await env.DB.prepare('select short_code from referral_links where owner_id = ?1 and short_code is not null order by created_at desc limit 1').bind(owner).first();
  if (mine) return mine.short_code;
  const p = await profileOf(env, owner);
  const handle = String(p?.handle ?? '').toLowerCase();
  if (SHORT_CODE.test(handle) && !isReservedHandle(handle) && !(await codeHeldByOther(env, handle, owner))) return handle;
  for (let i = 0; i < 8; i++) {
    const code = randomCode();
    if (await codeHeldByOther(env, code, owner)) continue;
    if (await env.DB.prepare('select 1 from profiles where handle = ?1 collate nocase').bind(code).first()) continue;
    return code;
  }
  refuse('Something went wrong making your link. Try again.');
}

/** A link by its short code (any case), else by its long token: private.invite_hash, compared as hex (referral_links.token_hash
 * is the SHA-256 digest's bytes). */
export const linkByToken = async (env, token, extra = '') => {
  const t = String(token ?? '');
  if (SHORT_CODE.test(t)) {
    const byCode = await env.DB.prepare(`select * from referral_links where short_code is not null and lower(short_code) = lower(?1) ${extra}`).bind(t).first();
    if (byCode) return byCode;
  }
  return env.DB.prepare(`select * from referral_links where token_hash = unhex(?1) ${extra}`).bind(await sha256HexOf(t)).first();
};

/** public.my_referral_link */
async function myReferralLink({ env, actor }) {
  if (!actor.signedIn) return json(null);
  const l = await env.DB.prepare('select * from referral_links where owner_id = ?1 and revoked_at is null').bind(actor.id).first();
  return json(l ? { id: l.id, tokenHint: l.token_hint, shortCode: l.short_code ?? null, createdAt: l.created_at, clicks: l.clicks, signups: l.signups } : null);
}

/** public.create_referral_link: the token is shown once; only its hash and last 4 characters are kept. With the
 * short_referral_links switch on, the link gets a short code instead: a member who has a link keeps it (and its counts, and its
 * long token) and gets the code added; a member with none gets a new link carrying their code. */
async function createReferralLink({ env, actor }) {
  return run(async () => {
    if (!actor.signedIn) refuse('Sign in to get a referral link.');
    if (!(await mayHaveReferralLink(env, actor.id))) refuse('Referral links are for Ambassadors right now.');
    const short = await shortLinksOn(env);
    const active = await env.DB.prepare('select * from referral_links where owner_id = ?1 and revoked_at is null').bind(actor.id).first();
    const shape = (l, extra = {}) => ({ id: l.id, tokenHint: l.token_hint, shortCode: l.short_code ?? null, createdAt: l.created_at, clicks: l.clicks, signups: l.signups, ...extra });
    if (short && active?.short_code) return json(shape(active));
    // A code moves from the member's older link, so this goes first in each batch (codes are unique).
    const freeMine = (keep) => env.DB.prepare('update referral_links set short_code = null where owner_id = ?1 and short_code is not null and id is not ?2').bind(actor.id, keep);
    if (short && active) {
      const code = await shortCodeFor(env, actor.id);
      await env.DB.batch([freeMine(active.id), env.DB.prepare('update referral_links set short_code = ?2 where id = ?1').bind(active.id, code)]);
      return json(shape({ ...active, short_code: code }));
    }
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = btoa(String.fromCharCode(...bytes)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const id = crypto.randomUUID();
    const now = nowIso();
    const code = short ? await shortCodeFor(env, actor.id) : null;
    await env.DB.batch([
      env.DB.prepare('update referral_links set revoked_at = ?2 where owner_id = ?1 and revoked_at is null').bind(actor.id, now),
      ...(code ? [freeMine(id)] : []),
      env.DB.prepare('insert into referral_links (id, owner_id, token_hash, token_hint, short_code, created_at) values (?1, ?2, unhex(?3), ?4, ?5, ?6)')
        .bind(id, actor.id, await sha256HexOf(token), token.slice(-4), code, now),
    ]);
    return json({ id, token, tokenHint: token.slice(-4), shortCode: code, createdAt: now, clicks: 0, signups: 0 });
  });
}

/** public.revoke_referral_link */
async function revokeReferralLink({ env, actor }) {
  return run(async () => {
    if (!actor.signedIn) refuse('Sign in first.');
    const r = await env.DB.prepare('update referral_links set revoked_at = ?2 where owner_id = ?1 and revoked_at is null').bind(actor.id, nowIso()).run();
    if (!r.meta.changes) refuse('You have no referral link to turn off.');
    return json(null);
  });
}

/** public.referral_click (for everyone): counts the click and names who shared the link. */
async function referralClick({ env, request }) {
  const { token = null } = await readJson(request);
  const l = await linkByToken(env, token, 'and revoked_at is null');
  if (!l) return json({ valid: false });
  await env.DB.prepare('update referral_links set clicks = clicks + 1 where id = ?1').bind(l.id).run();
  const referrer = await displayNameOf(env, l.owner_id);
  if (!(await invitePageWelcomeOn(env))) return json({ valid: true, referrer });
  const photo = await referrerPhotoOf(env, l.owner_id);
  if (!photo) return json({ valid: true, referrer });
  return json({ valid: true, referrer, referrerPhoto: photo.src, ...(photo.role ? { referrerRole: photo.role } : {}) });
}

/** The switch invite_page_welcome: on only when its row says so (it starts off; a missing row reads as off). */
async function invitePageWelcomeOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'invite_page_welcome'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'invite_page_welcome'));
}

/**
 * The invite page's photo (switch invite_page_welcome; migrations/0046_invite_page_welcome.sql), drawn as the inviter's
 * own community avatar: the picture at 400px, and their primary role id for the avatar's role-colour outline. The same
 * rule as the visitor card (profiles.js CARD_FIELDS: name, picture and roles are shown to visitors), and never for a
 * deleted, trashed or hidden demo profile. An AI account sends no role (its outline is the no-role grey). Only these two:
 * no email or any other field. Null when there is no picture.
 */
async function referrerPhotoOf(env, id) {
  const pic = await visitorPhotoOf(env, id, 400);
  return pic ? { src: pic.photo, role: pic.roleId } : null;
}

/** The switch copy_invite_link: on only when its row says so (it starts off; a missing row reads as off). */
async function copyInviteLinkOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'copy_invite_link'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'copy_invite_link'));
}

/** An invite code with the shape an /r/<code> link carries: a short code (3 to 30, as SHORT_CODE) or a long token (43). */
export const INVITE_CODE_SHAPE = /^(?:[A-Za-z0-9_-]{3,30}|[A-Za-z0-9_-]{43})$/;

/**
 * POST /billing/invite-link-check { code } (switch copy_invite_link; migrations/0051_copy_invite_link.sql): the "Copy my
 * invite link" page asks whether the code is a live invite link before it offers to copy it. { on: false } while the
 * switch is off; otherwise { on: true, valid }. Valid only for a code with an invite code's shape, on a link that isn't
 * turned off, whose member isn't deleted, trashed or a hidden demo profile, as the main site's invite lookup decides. It
 * counts no click and sends nothing about the member: not even their name.
 */
async function inviteLinkCheck({ env, request }) {
  if (!(await copyInviteLinkOn(env))) return json({ on: false });
  const raw = (await readJson(request, 2048))?.code;
  const code = typeof raw === 'string' ? raw : '';
  if (!INVITE_CODE_SHAPE.test(code)) return json({ on: true, valid: false });
  const l = await linkByToken(env, code, 'and revoked_at is null');
  if (!l) return json({ on: true, valid: false });
  const p = await env.DB.prepare('select is_demo from profiles where id = ?1 and deleted_at is null and trashed_at is null').bind(l.owner_id).first();
  if (!p || (p.is_demo === 1 && !(await demoOn(env)))) return json({ on: true, valid: false });
  return json({ on: true, valid: true });
}

/** public.claim_referral */
async function claimReferral({ env, actor, request }) {
  return run(async () => {
    const { token = null } = await readJson(request);
    if (!actor.signedIn) refuse('Join the Collective first.');
    const p = await profileOf(env, actor.id);
    const l = await linkByToken(env, token, 'and revoked_at is null');
    if (!l) refuse('That referral link isn\'t working any more.');
    if (l.owner_id === actor.id) refuse('You can\'t refer yourself.');
    if (p?.is_ai === 1) refuse('AI accounts can\'t be referred.');
    if (await env.DB.prepare('select 1 from referrals where referred_id = ?1').bind(actor.id).first()) refuse('You\'ve already said who referred you.');
    const s = await settingsRow(env);
    if (p && p.created_at < new Date(Date.now() - s.referral_window_days * 86400e3).toISOString()) refuse('Referral links count for new members only.');
    await env.DB.batch([
      env.DB.prepare('insert into referrals (referred_id, referrer_id, link_id, joined_at) values (?1, ?2, ?3, ?4)').bind(actor.id, l.owner_id, l.id, nowIso()),
      env.DB.prepare('update referral_links set signups = signups + 1 where id = ?1').bind(l.id),
    ]);
    // Green Rooms (greenRooms.js): the inviter's room, made if needed, with this new member added. Never fails the claim.
    await onNewReferral(env, l.owner_id, actor.id);
    return json({ referrer: await displayNameOf(env, l.owner_id) });
  });
}

/** public.ambassador_dashboard */
async function ambassadorDashboard({ env, actor, url }) {
  return run(async () => {
    if (!actor.signedIn) refuse('Sign in first.');
    const who = url.searchParams.get('member') || actor.id;
    if (who !== actor.id && !isSuperAdmin(actor)) refuse('Member not found.');
    const a = await env.DB.prepare('select * from ambassadors where profile_id = ?1').bind(who).first();
    if (!a && !(await mayHaveReferralLink(env, who))) refuse('This is for Ambassadors.');
    const quietBefore = new Date(Date.now() - 30 * 86400e3).toISOString();
    const [link, referrals, rewards] = await Promise.all([
      env.DB.prepare('select token_hint, short_code, clicks, signups, created_at from referral_links where owner_id = ?1 and revoked_at is null').bind(who).first(),
      env.DB.prepare(`select p.display_name, p.handle, r.joined_at, r.first_paid_at, (select max(x.created_at) from posts x where x.author_id = r.referred_id) as last_post
        from referrals r join profiles p on p.id = r.referred_id and p.deleted_at is null where r.referrer_id = ?1 order by r.joined_at desc`).bind(who).all(),
      env.DB.prepare(`select w.kind, w.amount_cents, w.status, w.created_at, coalesce(p.display_name, 'a member') as for_name
        from referral_rewards w left join profiles p on p.id = w.referral_id where w.referrer_id = ?1 order by w.created_at desc`).bind(who).all(),
    ]);
    return json({
      ambassador: Boolean(a),
      spaceId: a?.space_id ?? null,
      link: link ? { tokenHint: link.token_hint, shortCode: link.short_code ?? null, clicks: link.clicks, signups: link.signups, createdAt: link.created_at } : null,
      referrals: referrals.results.map((r) => ({ name: r.display_name, handle: r.handle, joinedAt: r.joined_at, paid: r.first_paid_at !== null, lastPostAt: r.last_post,
        quiet: (r.last_post ?? r.joined_at) < quietBefore })),
      rewards: rewards.results.map((w) => ({ kind: w.kind, amountCents: w.amount_cents, status: w.status, createdAt: w.created_at, for: w.for_name })),
      // invite_request_credit: people who sent the sign-up card through this member's link ("Invited"); only while the
      // switch is on. A count only.
      ...((await inviteRequestCreditOn(env)) ? { invited: await invitedCountFor(env, who) } : {}),
    });
  });
}

/** GET /billing/invite-counts (Super Admin): { on: false } | { on: true, members: [{ memberId, name, handle, invited,
 *  becameMembers }] }. Each inviter's two counts (invite_request_credit); counts only, no one's email. */
async function inviteCounts({ env, actor }) {
  return run(async () => {
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin sees everyone\'s invites.');
    if (!(await inviteRequestCreditOn(env))) return json({ on: false });
    return json({ on: true, members: await inviteCountsByMember(env) });
  });
}

// A Space's tier ------------------------------------------------------------------------------------------------------

/** spaces.min_tier, as the Spaces read rules show it (trashed Spaces hidden, demo Spaces only while demo content is on). */
async function spaceMinTier({ env, params }) {
  const s = await env.DB.prepare('select min_tier from spaces where id = ?1 and trashed_at is null and (is_demo = 0 or ?2 = 1)').bind(params.id, (await demoOn(env)) ? 1 : 0).first();
  return json(s?.min_tier ?? null);
}

/** Setting spaces.min_tier, with private.guard_space_tier: only the Super Admin, and an audit line when it changes. */
async function setSpaceMinTier({ env, actor, params, request }) {
  return run(async () => {
    const { tier = null } = await readJson(request);
    if (tier !== null && !TIERS.includes(tier)) refuse('Choose a tier.');
    const next = tier && tier !== 'community' ? tier : null;
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin sets the tier a Space needs.');
    const s = await env.DB.prepare('select id, name, min_tier from spaces where id = ?1 and trashed_at is null').bind(params.id).first();
    // Supabase's update reached no row for a Space it couldn't see, and read back nothing.
    if (!s) return json(null);
    if (s.min_tier !== next) {
      const was = (t, none) => (t ? `${t} and up` : none);
      await env.DB.batch([
        env.DB.prepare('update spaces set min_tier = ?2 where id = ?1').bind(s.id, next),
        auditStatement(env, actor.id, 'space', `Set who can join ${s.name}`, { detail: `${was(next, 'Every member')} (was ${was(s.min_tier, 'every member')}).` }),
      ]);
    }
    return json(next);
  });
}

// The Stripe webhook --------------------------------------------------------------------------------------------------

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
/** Same time for any two strings of equal length, so a guess can't be timed. */
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
/** _shared/stripe.ts stripeSignature: HMAC-SHA256 of "timestamp.payload" with the signing secret, as hex. */
export async function stripeSignature(payload, secret, timestamp) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${payload}`)));
}
/** _shared/stripe.ts verifyStripeSignature: "t=...,v1=..." against the raw body, within 5 minutes. */
export async function verifyStripeSignature(payload, header, secret, { toleranceSeconds = 300, nowSeconds = Math.floor(Date.now() / 1000) } = {}) {
  if (!header) return { ok: false, reason: 'No Stripe-Signature header.' };
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!Number.isFinite(t) || signatures.length === 0) return { ok: false, reason: 'The Stripe-Signature header can’t be read.' };
  if (Math.abs(nowSeconds - t) > toleranceSeconds) return { ok: false, reason: 'The event is too old (or the clock is off).' };
  const expected = await stripeSignature(payload, secret, t);
  return signatures.some((s) => safeEqual(s, expected)) ? { ok: true } : { ok: false, reason: 'The signature doesn’t match.' };
}

/** private.try_uuid: a uuid in any form Postgres reads (hyphens or not), lowercased and hyphenated; else null. */
function tryUuid(v) {
  const s = typeof v === 'string' ? v.trim().replace(/^\{|\}$/g, '') : '';
  const h = s.replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/i.test(h) || !/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(s)) return null;
  const l = h.toLowerCase();
  return `${l.slice(0, 8)}-${l.slice(8, 12)}-${l.slice(12, 16)}-${l.slice(16, 20)}-${l.slice(20)}`;
}
/** private.ts: a Stripe epoch (seconds) as a timestamp, or null when it isn't a number. */
const ts = (epoch) => (typeof epoch === 'number' && Number.isFinite(epoch) ? new Date(epoch * 1000).toISOString() : null);
const text = (v) => (v === null || v === undefined ? null : typeof v === 'string' ? v : JSON.stringify(v));

/** private.use_discount_code: the code's Spaces, its use and its count, as statements; and the outcome words. */
async function useDiscountCode(env, codeId, who, sessionId, now) {
  const c = await env.DB.prepare('select * from discount_codes where id = ?1').bind(codeId).first();
  if (!c) return { outcome: 'code not found', statements: [] };
  if (await env.DB.prepare('select 1 from discount_code_uses where code_id = ?1 and profile_id = ?2').bind(c.id, who).first()) return { outcome: 'code already used by this member', statements: [] };
  const ids = JSON.parse(c.space_ids || '[]');
  const added = [];
  const statements = [];
  for (const sid of ids) {
    const s = await env.DB.prepare('select kind, name from spaces where id = ?1').bind(sid).first();
    if (s?.kind === 'group' && !(await env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(sid, who).first())) {
      statements.push(env.DB.prepare('insert into space_members (space_id, profile_id) values (?1, ?2)').bind(sid, who));
      added.push({ id: sid, name: s.name });
    }
  }
  statements.push(
    env.DB.prepare('insert into discount_code_uses (code_id, profile_id, stripe_session_id, spaces_added, used_at) values (?1, ?2, ?3, ?4, ?5)')
      .bind(c.id, who, sessionId, JSON.stringify(added.map((a) => a.id)), now),
    env.DB.prepare('update discount_codes set use_count = use_count + 1 where id = ?1').bind(c.id),
    auditStatement(env, null, 'billing', `${await displayNameOf(env, who)} used discount code ${c.code}`,
      { detail: added.length ? `Added to ${added.map((a) => a.name).sort().join(', ')}.` : 'No Spaces added.' }),
  );
  return { outcome: 'code used', statements };
}

/** public.apply_stripe_event: applies one verified event once, in one atomic batch. Throws on what isn't an event. */
export async function applyStripeEvent(env, event) {
  const evtId = typeof event?.id === 'string' ? event.id : null;
  const evtType = typeof event?.type === 'string' ? event.type : null;
  const obj = event?.data?.object;
  if (!evtId || !/^evt_[A-Za-z0-9]{6,100}$/.test(evtId) || !evtType || obj === null || obj === undefined) throw new Error('Not a Stripe event.');
  if (await env.DB.prepare('select 1 from stripe_events where id = ?1').bind(evtId).first()) return 'already applied';
  const now = nowIso();
  const live = event.livemode === true;
  const mode = stripeMode(env);
  const record = (outcome) => env.DB.prepare('insert into stripe_events (id, type, livemode, outcome, received_at) values (?1, ?2, ?3, ?4, ?5)')
    .bind(evtId, evtType, live ? 1 : 0, outcome.slice(0, 300), now);
  if (mode !== null && live !== (mode === 'live')) {
    const outcome = `ignored: ${live ? 'live' : 'test'} event while connected in ${mode} mode`;
    await record(outcome).run();
    return outcome;
  }
  const bs = await settingsRow(env);
  const customerId = text(obj.customer);
  // Who it's about: our id in metadata or client_reference_id, else the Stripe customer we know.
  let who = tryUuid(text(obj.metadata?.profile_id)) ?? tryUuid(text(obj.client_reference_id))
    ?? (customerId ? (await env.DB.prepare('select profile_id from billing_customers where stripe_customer_id = ?1').bind(customerId).first())?.profile_id : null)
    ?? (obj.subscription !== undefined && obj.subscription !== null ? (await env.DB.prepare('select profile_id from subscriptions where stripe_subscription_id = ?1').bind(text(obj.subscription)).first())?.profile_id : null)
    ?? null;
  const p = who ? await profileOf(env, who) : null;
  if (who && (!p || p.deleted_at)) who = null;

  const out = [];
  let outcome = 'ignored';
  let sub = who ? await subscriptionOf(env, who) : null;
  const saveCustomer = () => {
    if (customerId && /^cus_/.test(customerId)) {
      out.push(env.DB.prepare(`insert into billing_customers (profile_id, stripe_customer_id, created_at) values (?1, ?2, ?3)
        on conflict (profile_id) do update set stripe_customer_id = excluded.stripe_customer_id`).bind(who, customerId, now));
    }
  };

  if (!who) {
    outcome = 'ignored: no member for this event';
  } else if (evtType === 'checkout.session.completed') {
    saveCustomer();
    outcome = 'checkout recorded';
    const codeId = tryUuid(text(obj.metadata?.code_id));
    if (codeId && ['paid', 'no_payment_required'].includes(obj.payment_status)) {
      const used = await useDiscountCode(env, codeId, who, text(obj.id), now);
      out.push(...used.statements);
      outcome += `; ${used.outcome}`;
    }
  } else if (['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'].includes(evtType)) {
    const price = text(obj.items?.data?.[0]?.price?.id) ?? text(obj.plan?.id);
    const ready = await levelTablesReady(env);
    const planTier = price ? (await env.DB.prepare('select tier from tier_plans where stripe_price_id = ?1').bind(price).first())?.tier
      ?? (ready ? (await env.DB.prepare('select plan from plan_stripe_prices where stripe_price_id = ?1').bind(price).first())?.plan : null) : null;
    if (!planTier) {
      outcome = `ignored: price ${price ?? 'missing'} isn't one of our plans`;
    } else {
      const status = evtType === 'customer.subscription.deleted' ? 'canceled' : text(obj.status);
      saveCustomer();
      if (status === 'trialing') out.push(env.DB.prepare('update billing_customers set trial_used_at = coalesce(trial_used_at, ?2) where profile_id = ?1').bind(who, now));
      let ends = ts(obj.current_period_end) ?? ts(obj.items?.data?.[0]?.current_period_end);
      // Cancelled straight away (not at the period's end): access ends when Stripe ended it.
      if (evtType === 'customer.subscription.deleted' && ts(obj.ended_at)) ends = ts(obj.ended_at);
      const cancelAtEnd = obj.cancel_at_period_end === true || obj.cancel_at_period_end === 'true';
      // The subscription keeps the member's level (tier) and the plan they pay for: Talent & Creator is level Creator.
      const level = levelOfPlan(planTier);
      out.push(env.DB.prepare(`insert into subscriptions (profile_id, stripe_subscription_id, tier, status, trial_end, current_period_end, cancel_at_period_end, grace_until, updated_at, plan)
        values (?1, ?2, ?3, ?4, ?5, ?6, ?7, null, ?8, ?9)
        on conflict (profile_id) do update set stripe_subscription_id = excluded.stripe_subscription_id, tier = excluded.tier, plan = excluded.plan, status = excluded.status,
          trial_end = excluded.trial_end, current_period_end = coalesce(excluded.current_period_end, subscriptions.current_period_end),
          cancel_at_period_end = excluded.cancel_at_period_end,
          grace_until = case when excluded.status = 'past_due' then subscriptions.grace_until else null end, updated_at = excluded.updated_at`)
        .bind(who, text(obj.id), level, status, ts(obj.trial_end), ends, cancelAtEnd ? 1 : 0, now, planTier));
      // What Stripe charges for it, before any discount: the member's own price, whatever the level costs later (MOD-001).
      // Should Stripe leave it out, a new subscription was sold at the price now; one we know already keeps what it has.
      const sold = obj.items?.data?.[0]?.price?.unit_amount ?? obj.plan?.amount
        ?? (sub?.stripe_subscription_id === text(obj.id) ? null : (await planRows(env)).find((x) => x.tier === planTier)?.price_cents);
      if (ready && Number.isInteger(sold) && sold >= 0) out.push(env.DB.prepare('update subscriptions set price_cents = ?2 where profile_id = ?1').bind(who, sold));
      sub = { profile_id: who, tier: level, plan: planTier, status, trial_end: ts(obj.trial_end), current_period_end: ends ?? sub?.current_period_end ?? null,
        cancel_at_period_end: cancelAtEnd ? 1 : 0, grace_until: status === 'past_due' ? sub?.grace_until ?? null : null };
      outcome = `subscription ${status} (${planTier})`;
    }
  } else if (evtType === 'customer.subscription.trial_will_end') {
    out.push(queueEmail(env, 'trial_ending', who, { trialEnd: ts(obj.trial_end), tier: sub?.plan ?? sub?.tier ?? null }, now));
    outcome = 'trial reminder queued';
  } else if (evtType === 'invoice.payment_failed') {
    let ends = null;
    if (sub) {
      ends = sub.grace_until ?? new Date(Date.parse(now) + bs.grace_days * 86400e3).toISOString();
      out.push(env.DB.prepare("update subscriptions set status = 'past_due', grace_until = ?2, updated_at = ?3 where profile_id = ?1").bind(who, ends, now));
      sub = { ...sub, status: 'past_due', grace_until: ends };
    }
    out.push(queueEmail(env, 'payment_failed', who, { graceUntil: ends }, now));
    outcome = `payment failed; access kept until ${ends ? day(ends) : 'unknown'}`;
  } else if (evtType === 'invoice.paid') {
    if (sub) {
      out.push(env.DB.prepare("update subscriptions set grace_until = null, status = case when status = 'past_due' then 'active' else status end, updated_at = ?2 where profile_id = ?1").bind(who, now));
      sub = { ...sub, grace_until: null, status: sub.status === 'past_due' ? 'active' : sub.status };
    }
    outcome = 'invoice paid';
    // The first real payment from someone referred earns the referrer a reward.
    if (Math.trunc(Number(obj.amount_paid ?? 0)) > 0) {
      const r = await env.DB.prepare('select * from referrals where referred_id = ?1 and first_paid_at is null').bind(who).first();
      if (r) {
        out.push(env.DB.prepare('update referrals set first_paid_at = ?2 where referred_id = ?1 and first_paid_at is null').bind(who, now));
        const referrer = await env.DB.prepare('select display_name from profiles where id = ?1 and deleted_at is null').bind(r.referrer_id).first();
        if (referrer) {
          out.push(env.DB.prepare(`insert into referral_rewards (referral_id, referrer_id, kind, amount_cents, created_at) values (?1, ?2, ?3, ?4, ?5)
            on conflict (referral_id) do nothing`).bind(r.referred_id, r.referrer_id, bs.referral_reward_kind, bs.referral_reward_cents, now));
          out.push(auditStatement(env, null, 'billing', `Referral reward for ${referrer.display_name}`,
            { detail: `${p.display_name} made a first payment. ${bs.referral_reward_kind} of ${bs.referral_reward_cents} cents, pending.` }));
          outcome += '; referral reward pending';
        }
      }
    }
  } else {
    outcome = `ignored: ${evtType}`;
  }

  if (who) out.push(...syncTierStatements(env, null, p, await grantOf(env, who), sub, now).statements);
  out.push(record(outcome));
  await env.DB.batch(out);
  return outcome;
}

/** The stripe-webhook Edge Function: Stripe's membership events, signed with the endpoint's signing secret. */
async function stripeWebhook({ env, request }) {
  const secret = webhookSecret(env);
  if (!secret) return json({ error: STRIPE_NOT_CONNECTED, connected: false }, 503);
  const payload = await request.text();
  if (payload.length > 512 * 1024) return json({ error: 'That event can’t be read.' }, 400);
  const check = await verifyStripeSignature(payload, request.headers.get('Stripe-Signature'), secret);
  if (!check.ok) return json({ error: check.reason }, 400);
  let event;
  try { event = JSON.parse(payload); } catch { return json({ error: 'That event can’t be read.' }, 400); }
  try {
    return json({ received: true, outcome: await applyStripeEvent(env, event) });
  } catch (e) {
    // A 500 makes Stripe send the event again later; each event is applied only once.
    console.error(e);
    return json({ error: 'The event couldn’t be applied.' }, 500);
  }
}

// Routes ---------------------------------------------------------------------------------------------------------------

export const billingRoutes = [
  { method: 'GET', path: '/billing/summary', module: 'billing', allow: member, handler: billingSummary },
  { method: 'GET', path: '/billing/plans', module: 'billing', allow: anyone, handler: tierPlans },
  { method: 'POST', path: '/billing/plans/:tier', module: 'billing', allow: member, handler: saveTierPlan },
  { method: 'GET', path: '/billing/settings', module: 'billing', allow: member, handler: billingSettings },
  { method: 'POST', path: '/billing/settings', module: 'billing', allow: member, handler: saveBillingSettings },
  { method: 'GET', path: '/billing/stripe', module: 'billing', allow: member, handler: stripeStatus },
  { method: 'POST', path: '/billing/stripe/keys', module: 'billing', allow: member, handler: stripeKeys },
  { method: 'POST', path: '/billing/stripe/keys/remove', module: 'billing', allow: member, handler: stripeKeys },
  { method: 'POST', path: '/billing/stripe/check', module: 'billing', allow: member, handler: checkStripe },
  { method: 'POST', path: '/billing/codes/check', module: 'billing', allow: member, handler: checkDiscountCode },
  { method: 'GET', path: '/billing/codes', module: 'billing', allow: member, handler: listCodes },
  { method: 'POST', path: '/billing/codes', module: 'billing', allow: member, handler: createCode },
  { method: 'POST', path: '/billing/codes/:id/active', module: 'billing', allow: member, handler: setCodeActive },
  { method: 'POST', path: '/billing/checkout-plan', module: 'billing', allow: member, handler: getCheckoutPlan },
  { method: 'POST', path: '/billing/checkout', module: 'billing', allow: anyone, handler: createCheckout },
  { method: 'POST', path: '/billing/portal', module: 'billing', allow: anyone, handler: billingPortal },
  { method: 'POST', path: '/billing/members/:id/tier', module: 'billing', allow: member, handler: setMemberTier },
  { method: 'POST', path: '/billing/members/:id/tier/clear', module: 'billing', allow: member, handler: clearMemberTier },
  { method: 'GET', path: '/billing/ambassadors', module: 'billing', allow: anyone, handler: listAmbassadors },
  { method: 'POST', path: '/billing/ambassadors', module: 'billing', allow: member, handler: setAmbassador },
  { method: 'GET', path: '/billing/ambassadors/:id', module: 'billing', allow: anyone, handler: ambassadorCheck },
  { method: 'GET', path: '/billing/referral-link', module: 'billing', allow: member, handler: myReferralLink },
  { method: 'POST', path: '/billing/referral-link', module: 'billing', allow: member, handler: createReferralLink },
  { method: 'POST', path: '/billing/referral-link/revoke', module: 'billing', allow: member, handler: revokeReferralLink },
  { method: 'POST', path: '/billing/referral-click', module: 'billing', allow: anyone, handler: referralClick },
  { method: 'POST', path: '/billing/invite-link-check', module: 'billing', allow: anyone, handler: inviteLinkCheck },
  { method: 'POST', path: '/billing/referral-claim', module: 'billing', allow: member, handler: claimReferral },
  { method: 'GET', path: '/billing/ambassador-dashboard', module: 'billing', allow: member, handler: ambassadorDashboard },
  { method: 'GET', path: '/billing/invite-counts', module: 'billing', allow: member, handler: inviteCounts },
  { method: 'GET', path: '/billing/spaces/:id/min-tier', module: 'billing', allow: anyone, handler: spaceMinTier },
  { method: 'POST', path: '/billing/spaces/:id/min-tier', module: 'billing', allow: member, handler: setSpaceMinTier },
  { method: 'POST', path: '/stripe-webhook', module: 'billing', allow: anyone, handler: stripeWebhook },
];
