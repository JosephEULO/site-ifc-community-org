// Outreach: the community newsletter (Brevo), phone and browser notifications (OneSignal) and the outside services'
// settings. Part of pieces 9 and 10 of moving the app to Cloudflare. Each route stands in for the Supabase function
// named next to it, as 20261117500000_newsletter_module.sql, 20261117510000_push_notifications.sql,
// 20261117520000_newsletter_on_by_default.sql, 20261117530000_newsletter_public_signup.sql,
// 20261117540000_newsletter_cards.sql and 20261117900000_onboarding_signups.sql left them, with the same refusal words
// and the same answers that supabaseOutreach.ts maps.
//
// Keys: as everywhere on Cloudflare (services.js), a key is "saved" when the data service's environment has it. The
// Newsletter needs BREVO_API_KEY, BREVO_SENDER_EMAIL and BREVO_SENDER_NAME; push needs ONESIGNAL_APP_ID and
// ONESIGNAL_API_KEY; the visitors' sign-up checks Turnstile with TURNSTILE_SECRET_KEY. The owner sets them in the
// Cloudflare dashboard; nothing here stores or reads a key back.
//
// The one outside call made here is the visitors' sign-up (the newsletter-signup Edge Function, ported whole as
// POST /newsletter/signup): Cloudflare's Turnstile check, then the confirm email through Brevo. With a key missing it
// answers as the Edge Function did (no Turnstile secret: "isn't set up yet"; no Brevo key: nothing is emailed, and the
// visitor still gets the same answer). The site's address for the confirm link comes from APP_ORIGIN, as on Supabase.
//
// What the triggers on these tables did, and where it is here:
//   * touch_account_settings (before update on account_settings): every account_settings write below sets updated_at.
//   * newsletter_merge_member (on auth.users, when a sign-in email is confirmed) belongs with the sign-in code, not here.
//   * queue_push (after insert on notifications) and push_in_member_language (before insert on push_outbox) queue a push
//     for each new notification. Notifications are written by notify.js, shared by every module; see the report for
//     the rules to add there. Not done in this file.
// Not here: the senders (send-newsletter, send-push, newsletter_claim_batch, newsletter_mark, push_claim_batch, push_mark,
// prune_push_outbox): the scheduler called them every few minutes, not the app. The deliveries and pushes queued here
// wait in newsletter_deliveries and push_outbox for them, exactly as on Supabase.
import { callPushChoice, setCallPushStatement } from '../callPush.js';
import { anyone, member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { serviceModuleReady } from './services.js';
import { gateOpen } from '../modules.js';
import { ACCOUNT_SENDER_NAME } from '../email.js';
import { signatureAreaBlock, signatureAreaOptions } from '../emailSignatureArea.js';
import { choseNewsletter, newsletterChoiceSql } from './newsletterChoice.js';
import { trackingFlag } from '../regionalTracking.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const parse = (s) => { if (s == null) return null; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return null; } };
/** Postgres left(): characters, not UTF-16 units. */
const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');
/** jsonb ->>: the value as text, or null. */
const txt = (v) => (v === undefined || v === null ? null : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));
const idArg = (v) => (typeof v === 'string' ? v : null);
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const DAY = 86400e3;

/** sha256(convert_to(text, 'UTF8')), as the bytes D1 keeps in its blob columns. */
async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
/** private.newsletter_email_hash */
const emailHash = (email) => sha256('ifc-newsletter:' + btrim(String(email ?? '')).toLowerCase());
const sameBytes = (a, b) => {
  const x = a instanceof Uint8Array ? a : new Uint8Array(a ?? []);
  const y = b instanceof Uint8Array ? b : new Uint8Array(b ?? []);
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

/** private.newsletter_today: the date in New York. */
const nyToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** private.service_module_on: its switch is on (a missing row is off) and its keys are set. */
async function serviceModuleOn(env, module) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(module).first();
  return (row?.enabled ?? 0) === 1 && serviceModuleReady(env, module);
}

async function isAi(env, id) {
  return ((await env.DB.prepare('select is_ai from profiles where id = ?1').bind(id).first())?.is_ai ?? 0) === 1;
}
const superAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';
/** private.require_newsletter_admin */
async function requireNewsletterAdmin(env, actor) {
  if (!superAdmin(actor) || (await isAi(env, actor.id))) refuse('Only the Super Admin writes and sends the newsletter.');
}

/** The single service_settings row (the table's defaults when it isn't there yet). */
async function settingsRow(env) {
  return (await env.DB.prepare('select uptime_status_url, newsletter_daily_cap, newsletter_confirm_cap from service_settings order by id desc limit 1').first())
    ?? { uptime_status_url: null, newsletter_daily_cap: 280, newsletter_confirm_cap: 50 };
}

// Who gets the newsletter ------------------------------------------------------------------------------------------------

/** private.newsletter_audience: members who haven't said no (on by default), not deleted, trashed, AI or demo. */
const AUDIENCE_SQL = `select p.id from profiles p left join account_settings s on s.profile_id = p.id
  where coalesce(s.newsletter_opt_in, 1) = 1 and p.deleted_at is null and p.trashed_at is null and p.is_ai = 0 and p.is_demo = 0`;
/** private.newsletter_visitor_audience: confirmed visitors whose address isn't a member's sign-in. */
const VISITOR_AUDIENCE_SQL = `select s.id from newsletter_subscribers s where s.confirmed_at is not null
  and not exists (select 1 from profiles p where p.email = s.email and p.deleted_at is null)`;

/** private.newsletter_signup_on */
async function signupOn(env) {
  if (!(await serviceModuleOn(env, 'newsletter')) || !(await serviceModuleOn(env, 'turnstile'))) return false;
  return ((await env.DB.prepare("select enabled from community_modules where id = 'newsletter_signup'").first())?.enabled ?? 0) === 1 && (await gateOpen(env, 'newsletter_signup'));
}

/** private.newsletter_status_json */
async function statusJson(env) {
  const audience = AUDIENCE_SQL + (await newsletterChoiceSql(env));
  const one = async (sql, ...b) => (await env.DB.prepare(sql).bind(...b).first())?.v ?? 0;
  const today = nyToday();
  const [moduleOn, signup, members, visitors, waitingVisitors, s, daily, waiting] = await Promise.all([
    serviceModuleOn(env, 'newsletter'), signupOn(env),
    one(`select count(*) as v from (${audience})`), one(`select count(*) as v from (${VISITOR_AUDIENCE_SQL})`),
    one('select count(*) as v from newsletter_subscribers where confirmed_at is null'),
    settingsRow(env),
    env.DB.prepare('select sent, confirms from newsletter_daily where day = ?1').bind(today).first(),
    one("select count(*) as v from newsletter_deliveries where status in ('queued', 'sending') and is_test = 0"),
  ]);
  const { results } = await env.DB.prepare(`select i.*,
      exists (select 1 from newsletter_deliveries d where d.issue_id = i.id and d.is_test = 1 and d.status = 'sent') as test_sent,
      exists (select 1 from newsletter_deliveries d where d.issue_id = i.id and d.is_test = 1 and d.status in ('queued', 'sending')) as test_waiting,
      (select count(*) from newsletter_deliveries d where d.issue_id = i.id and d.status in ('queued', 'sending') and d.is_test = 0) as waiting
    from newsletter_issues i order by i.created_at desc limit 30`).all();
  return {
    moduleOn, keysSaved: serviceModuleReady(env, 'newsletter'), signupOn: signup,
    memberSubscribers: members, visitorSubscribers: visitors, visitorsWaiting: waitingVisitors, subscribers: members + visitors,
    dailyCap: s.newsletter_daily_cap, sentToday: daily?.sent ?? 0, confirmsToday: daily?.confirms ?? 0, confirmCap: s.newsletter_confirm_cap,
    waiting,
    // The text only for drafts (the ones that can still be edited), to keep this small.
    issues: results.map((i) => ({
      id: i.id, subject: i.subject, body: i.status === 'draft' ? i.body : null, status: i.status, testSent: i.test_sent === 1, testWaiting: i.test_waiting === 1,
      recipients: i.recipients, sent: i.sent, failed: i.failed, createdAt: i.created_at, updatedAt: i.updated_at, queuedAt: i.queued_at, finishedAt: i.finished_at,
      waiting: i.waiting,
    })),
  };
}

// Post and event cards (20261117540000_newsletter_cards.sql) --------------------------------------------------------------

/** private.newsletter_plain: the text without links' addresses or formatting marks. */
const plain = (t) => btrim(String(t ?? '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_#>`~|]+/g, ''));
/** private.newsletter_image */
const imageOf = (pic) => {
  const src = pic && typeof pic === 'object' ? pic.src : null;
  return typeof src === 'string' && /^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._~%/+-]*\.(jpe?g|png|webp|gif)$/.test(src) ? src : null;
};
/** private.newsletter_colour */
const colourOf = (pic) => {
  const c = pic && typeof pic === 'object' ? pic.from : null;
  return typeof c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c) ? c : null;
};

/** private.newsletter_post_card: a public, live post by a real member, outside any Space that isn't public. */
async function postCard(env, id) {
  if (typeof id !== 'string' || !id) return null;
  const p = await env.DB.prepare(`select p.id, p.body, p.media, p.created_at, a.display_name, a.is_ai
    from posts p join profiles a on a.id = p.author_id left join spaces s on s.id = p.space_id
    where p.id = ?1 and p.visibility = 'public' and p.hidden_at is null and p.trashed_at is null and a.deleted_at is null and a.is_demo = 0
      and a.trashed_at is null and (p.space_id is null or s.trashed_at is null)
      and (p.space_id is null or (s.id is not null and s.trashed_at is null and s.visibility = 'public'
        and coalesce((select m.enabled from space_modules m where m.space_id = p.space_id and m.module_id = 'activity'), 1) = 1))`).bind(id).first();
  if (!p) return null;
  const text = plain(p.body);
  const first = text.split('\n')[0];
  const rest = [...text].slice(chars(first)).join('');
  const media = parse(p.media);
  return {
    kind: 'post', id: p.id,
    title: left(first !== '' ? first : 'A post from ' + p.display_name, 90),
    summary: left(btrim(rest.replace(/\s+/g, ' ')), 160) || null,
    by: p.display_name + (p.is_ai === 1 ? ' (AI)' : ''),
    date: p.created_at,
    image: media?.kind === 'image' ? imageOf(media.still) : null,
    colour: media?.kind === 'image' || media?.kind === 'video' ? colourOf(media.still) : null,
    link: '/posts/' + p.id,
  };
}

/** private.newsletter_event_card: an approved, upcoming public event that isn't demo or cancelled. */
async function eventCard(env, id) {
  if (typeof id !== 'string' || !id) return null;
  const e = await env.DB.prepare(`select e.id, e.title, e.summary, e.location, e.starts_at, e.image, e.banner
    from events e left join spaces s on s.id = e.space_id
    where e.id = ?1 and e.approval = 'approved' and e.status <> 'cancelled' and e.starts_at > ?2 and e.trashed_at is null and e.is_demo = 0
      and (e.space_id is null or (s.visibility = 'public' and s.trashed_at is null
        and coalesce((select m.enabled from space_modules m where m.space_id = e.space_id and m.module_id = 'events'), 1) = 1))
      and (coalesce((select enabled from community_modules where id = 'challenges'), 0) = 1
        or not exists (select 1 from challenges c where e.id in (c.kickoff_event_id, c.screening_event_id)))`).bind(id, nowIso()).first();
  if (!e) return null;
  const image = parse(e.image);
  const banner = parse(e.banner);
  return {
    kind: 'event', id: e.id, title: e.title, summary: e.summary, where: e.location, date: e.starts_at,
    image: imageOf(image) ?? imageOf(banner), colour: colourOf(image) ?? colourOf(banner), link: '/events/' + e.id,
  };
}

/** private.newsletter_card_now */
const cardNow = (env, card) => (card?.kind === 'post' ? postCard(env, txt(card.id)) : card?.kind === 'event' ? eventCard(env, txt(card.id)) : null);

/** jsonb equality ("is distinct from"): key order doesn't count, and dates are compared as times. */
function canon(v, key) {
  if (Array.isArray(v)) return v.map((x) => canon(x));
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k], k)]));
  if (key === 'date' && typeof v === 'string' && !Number.isNaN(Date.parse(v))) return new Date(v).toISOString();
  return v;
}
const sameCards = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

/** private.newsletter_refresh_cards: a draft's cards read again; the new list, or null when nothing changed. */
async function refreshCards(env, issue) {
  const cur = await env.DB.prepare("select cards from newsletter_issues where id = ?1 and status = 'draft'").bind(issue).first();
  const cards = parse(cur?.cards) ?? [];
  if (!cur || !Array.isArray(cards) || cards.length === 0) return null;
  const out = [];
  for (const card of cards) {
    const fresh = await cardNow(env, card);
    if (!fresh) refuse('A post or event in this newsletter is no longer public. Pick again.');
    out.push(fresh);
  }
  return sameCards(out, cards) ? null : out;
}
const refreshStatement = (env, issue, cards) => (cards ? [env.DB.prepare('update newsletter_issues set cards = ?2 where id = ?1').bind(issue, JSON.stringify(cards))] : []);

// The Super Admin's newsletter ----------------------------------------------------------------------------------------

/** public.newsletter_admin_status */
async function newsletterAdminStatus({ env, actor }) {
  return run(async () => {
    await requireNewsletterAdmin(env, actor);
    return json(await statusJson(env));
  });
}

/** public.save_newsletter_draft: a new draft (issue null) or changes to one; answers the status. */
async function saveNewsletterDraft({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request, 64 * 1024);
    await requireNewsletterAdmin(env, actor);
    const s = btrim(txt(d.subject) ?? '');
    const b = btrim(txt(d.body) ?? '');
    if (s === '') refuse('Give the newsletter a subject.');
    if (chars(s) > 150 || /[\r\n]/.test(s)) refuse('Keep the subject to one line of up to 150 characters.');
    if (b === '') refuse('Write the newsletter before saving it.');
    if (chars(b) > 20000) refuse('Keep the newsletter under 20,000 characters.');
    const issue = d.issue == null ? null : idArg(d.issue);
    const now = nowIso();
    if (d.issue == null) {
      await env.DB.prepare('insert into newsletter_issues (id, subject, body, created_by, created_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?5)')
        .bind(crypto.randomUUID(), s, b, actor.id, now).run();
    } else {
      const cur = await env.DB.prepare('select subject, body, status from newsletter_issues where id = ?1').bind(issue).first();
      if (!cur) refuse("That newsletter isn't there any more.");
      if (cur.status !== 'draft') refuse("That newsletter has been sent, so it can't be changed.");
      const out = [env.DB.prepare('update newsletter_issues set subject = ?2, body = ?3, updated_at = ?4 where id = ?1').bind(issue, s, b, now)];
      // A changed draft needs a new test copy before it can be sent.
      if (s !== cur.subject || b !== cur.body) {
        out.push(env.DB.prepare("delete from newsletter_deliveries where issue_id = ?1 and is_test = 1 and status in ('sent', 'failed', 'skipped')").bind(issue));
      }
      await env.DB.batch(out);
    }
    return json(await statusJson(env));
  });
}

/** public.delete_newsletter_draft */
async function deleteNewsletterDraft({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    await requireNewsletterAdmin(env, actor);
    const issue = idArg(d.issue);
    if (await env.DB.prepare("select 1 from newsletter_issues where id = ?1 and status <> 'draft'").bind(issue).first()) refuse('Only drafts can be deleted.');
    await env.DB.batch([
      env.DB.prepare('delete from newsletter_deliveries where issue_id = ?1').bind(issue),
      env.DB.prepare('delete from newsletter_issues where id = ?1').bind(issue),
    ]);
    return json(await statusJson(env));
  });
}

/** public.send_newsletter_test: one copy to the Super Admin (the cards are read again first). */
async function sendNewsletterTest({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    await requireNewsletterAdmin(env, actor);
    const issue = idArg(d.issue);
    const cards = await refreshCards(env, issue);
    if (!(await serviceModuleOn(env, 'newsletter'))) refuse('Switch the Newsletter on in Admin, Modules first.');
    if (!(await env.DB.prepare("select 1 from newsletter_issues where id = ?1 and status = 'draft'").bind(issue).first())) refuse('Only a draft can be tested.');
    if (await env.DB.prepare("select 1 from newsletter_deliveries where issue_id = ?1 and is_test = 1 and status in ('queued', 'sending')").bind(issue).first()) {
      refuse('A test copy is already on its way.');
    }
    await env.DB.batch([
      ...refreshStatement(env, issue, cards),
      env.DB.prepare('insert into newsletter_deliveries (issue_id, profile_id, is_test, created_at) values (?1, ?2, 1, ?3)').bind(issue, actor.id, nowIso()),
    ]);
    return json(await statusJson(env));
  });
}

/** public.send_newsletter: queues a copy for every member and confirmed visitor who gets it, once a test copy arrived. */
async function sendNewsletter({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    await requireNewsletterAdmin(env, actor);
    const issue = idArg(d.issue);
    const cards = await refreshCards(env, issue);
    if (!(await serviceModuleOn(env, 'newsletter'))) refuse('Switch the Newsletter on in Admin, Modules first.');
    const cur = await env.DB.prepare('select subject, status from newsletter_issues where id = ?1').bind(issue).first();
    if (!cur) refuse("That newsletter isn't there any more.");
    if (cur.status !== 'draft') refuse('That newsletter has already been sent.');
    // A test copy must have reached the Super Admin first, so a Brevo setup mistake shows up on one email, not on all.
    if (!(await env.DB.prepare("select 1 from newsletter_deliveries where issue_id = ?1 and is_test = 1 and status = 'sent'").bind(issue).first())) {
      refuse('Send yourself a test copy first, and send this once it has arrived.');
    }
    const one = async (sql) => (await env.DB.prepare(sql).bind(issue).first())?.v ?? 0;
    const audience = AUDIENCE_SQL + (await newsletterChoiceSql(env));
    const members = await one(`select count(*) as v from (${audience}) a
      where not exists (select 1 from newsletter_deliveries d where d.issue_id = ?1 and d.profile_id = a.id and d.is_test = 0)`);
    const visitors = await one(`select count(*) as v from (${VISITOR_AUDIENCE_SQL}) v
      where not exists (select 1 from newsletter_deliveries d where d.issue_id = ?1 and d.subscriber_id = v.id and d.is_test = 0)`);
    if (members + visitors === 0) refuse('No one gets the newsletter right now, so there is no one to send it to.');
    const now = nowIso();
    await env.DB.batch([
      ...refreshStatement(env, issue, cards),
      env.DB.prepare(`insert into newsletter_deliveries (issue_id, profile_id, created_at) select ?1, a.id, ?2 from (${audience}) a
        where not exists (select 1 from newsletter_deliveries d where d.issue_id = ?1 and d.profile_id = a.id and d.is_test = 0)`).bind(issue, now),
      env.DB.prepare(`insert into newsletter_deliveries (issue_id, subscriber_id, created_at) select ?1, v.id, ?2 from (${VISITOR_AUDIENCE_SQL}) v
        where not exists (select 1 from newsletter_deliveries d where d.issue_id = ?1 and d.subscriber_id = v.id and d.is_test = 0)`).bind(issue, now),
      env.DB.prepare("update newsletter_issues set status = 'sending', recipients = ?2, queued_at = ?3, updated_at = ?3 where id = ?1").bind(issue, members + visitors, now),
      auditStatement(env, actor.id, 'operations', `Sent the newsletter "${left(cur.subject, 80)}" to ${members} members and ${visitors} others`),
    ]);
    return json(await statusJson(env));
  });
}

/** public.cancel_newsletter */
async function cancelNewsletter({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    await requireNewsletterAdmin(env, actor);
    const issue = idArg(d.issue);
    if (!(await env.DB.prepare("select 1 from newsletter_issues where id = ?1 and status = 'sending'").bind(issue).first())) {
      refuse('Only a newsletter that is still sending can be stopped.');
    }
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare("update newsletter_deliveries set status = 'skipped' where issue_id = ?1 and status = 'queued'").bind(issue),
      env.DB.prepare("update newsletter_issues set status = 'cancelled', finished_at = ?2, updated_at = ?2 where id = ?1").bind(issue, now),
      auditStatement(env, actor.id, 'operations', 'Stopped sending a newsletter'),
    ]);
    return json(await statusJson(env));
  });
}

// A member's own setting ------------------------------------------------------------------------------------------------

/** public.my_newsletter_opt_in */
async function myNewsletterOptIn({ env, actor }) {
  let optIn = false;
  // newsletter_ask_first: nobody gets it until they chose it, so the setting reads off until then, and the page says so.
  const askFirst = (await newsletterChoiceSql(env)) !== '';
  if (actor.signedIn) {
    const r = await env.DB.prepare('select coalesce(s.newsletter_opt_in, 1) as o, s.newsletter_chosen_at as chosen, p.is_ai, p.is_demo from profiles p left join account_settings s on s.profile_id = p.id where p.id = ?1')
      .bind(actor.id).first();
    optIn = Boolean(r && r.o === 1 && r.is_ai !== 1 && r.is_demo !== 1 && (!askFirst || r.chosen || (await choseNewsletter(env, actor.id))));
  }
  return json({ optIn, available: await serviceModuleOn(env, 'newsletter'), ...(askFirst ? { askFirst } : {}) });
}

/** Insert or update one account_settings column pair (the touch trigger's updated_at included). */
const upsertSettings = (env, profileId, sets, now) => {
  const cols = Object.keys(sets);
  return env.DB.prepare(`insert into account_settings (profile_id, ${cols.join(', ')}, updated_at) values (?1, ${cols.map((_, i) => '?' + (i + 2)).join(', ')}, ?${cols.length + 2})
    on conflict (profile_id) do update set ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}, updated_at = excluded.updated_at`)
    .bind(profileId, ...cols.map((c) => sets[c]), now);
};

/** public.set_newsletter_opt_in: saying no also stops copies still waiting to go. */
async function setNewsletterOptIn({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    if (!actor.signedIn) refuse('Sign in to change your newsletter setting.');
    const want = d.optIn === true;
    const now = nowIso();
    const out = [upsertSettings(env, actor.id, { newsletter_opt_in: want ? 1 : 0, newsletter_chosen_at: now }, now)];
    if (!want) out.push(env.DB.prepare("update newsletter_deliveries set status = 'skipped' where profile_id = ?1 and status = 'queued' and is_test = 0").bind(actor.id));
    await env.DB.batch(out);
    return json(want);
  });
}

/** private.newsletter_drop_visitor */
export async function dropVisitorStatements(env, visitor) {
  if (await env.DB.prepare("select 1 from newsletter_deliveries where subscriber_id = ?1 and status = 'sending'").bind(visitor).first()) {
    return [
      env.DB.prepare('update newsletter_subscribers set confirmed_at = null, confirm_token_hash = null, consented_at = min(consented_at, ?2) where id = ?1').bind(visitor, ago(8 * DAY)),
      env.DB.prepare("update newsletter_deliveries set status = 'skipped' where subscriber_id = ?1 and status = 'queued'").bind(visitor),
    ];
  }
  return [
    env.DB.prepare('delete from newsletter_deliveries where subscriber_id = ?1').bind(visitor),
    env.DB.prepare('delete from newsletter_subscribers where id = ?1').bind(visitor),
  ];
}

/** public.unsubscribe_newsletter: the link in every newsletter; true when the token was one we sent. */
async function unsubscribeNewsletter({ env, request }) {
  const d = await readJson(request);
  const u = await env.DB.prepare('select profile_id, email_hash from newsletter_unsubscribes where token_hash = ?1').bind(await sha256(txt(d.token) ?? '')).first();
  if (!u) return json(false);
  const now = nowIso();
  if (u.profile_id) {
    await env.DB.batch([
      upsertSettings(env, u.profile_id, { newsletter_opt_in: 0, newsletter_chosen_at: now }, now),
      env.DB.prepare("update newsletter_deliveries set status = 'skipped' where profile_id = ?1 and status = 'queued' and is_test = 0").bind(u.profile_id),
    ]);
  } else {
    const hash = new Uint8Array(u.email_hash ?? []);
    const out = [env.DB.prepare('insert or ignore into newsletter_optouts (email_hash, created_at) values (?1, ?2)').bind(hash, now)];
    for (const s of (await env.DB.prepare('select id, email from newsletter_subscribers').all()).results) {
      if (sameBytes(await emailHash(s.email), hash)) out.push(...(await dropVisitorStatements(env, s.id)));
    }
    await env.DB.batch(out);
  }
  return json(true);
}

// Visitors' sign-up (20261117530000_newsletter_public_signup.sql and the newsletter-signup Edge Function) ---------------

const SIGNUP_DONE = 'Check your inbox for a link to confirm. If it doesn’t come in a few minutes, look in your spam folder.';
const SIGNUP_INVALID = 'Enter a valid email address.';
const SIGNUP_CLOSED = 'Newsletter sign-up isn’t open right now.';
const TURNSTILE_NOT_CONNECTED = 'The “I’m human” check isn’t set up yet.';
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

/** _shared/newsletterSignup.ts signupAnswer, as the data service words a refusal. */
function signupAnswer(result) {
  switch (result) {
    case 'ok': case 'send': return json({ ok: true, message: SIGNUP_DONE });
    case 'invalid': return fail(SIGNUP_INVALID, 400);
    case 'off': return fail(SIGNUP_CLOSED, 404);
    case 'slow_down': return fail('Too many sign-ups from here. Try again in an hour.', 429);
    case 'busy': return fail('Sign-ups are full for today. Try again tomorrow.', 503);
    default: return fail('That didn’t work. Try again.', 500);
  }
}
const looksLikeEmail = (v) => typeof v === 'string' && v.trim().length >= 6 && v.trim().length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v.trim());
const isTokenShape = (t) => typeof t === 'string' && t.length >= 10 && t.length <= 2048 && /^[A-Za-z0-9._:-]+$/.test(t);
const turnstileSecret = (env) => {
  const s = typeof env.TURNSTILE_SECRET_KEY === 'string' ? env.TURNSTILE_SECRET_KEY.trim() : '';
  return /^(0x|1x|2x|3x)[A-Za-z0-9_-]{16,120}$/.test(s) ? s : null;
};
/** _shared/turnstile.ts appHostnames */
const appHostnames = (appOrigin) => {
  const hosts = String(appOrigin ?? '').split(',').map((o) => { try { return new URL(o.trim()).hostname; } catch { return ''; } }).filter(Boolean);
  return hosts.length ? [...new Set([...hosts, 'localhost'])] : [];
};
/** _shared/turnstile.ts readSiteverify, for the "newsletter" action. */
function readSiteverify(status, body, hostnames) {
  const b = body ?? {};
  const codes = Array.isArray(b['error-codes']) ? b['error-codes'].map(String) : [];
  if (status !== 200) return { ok: false, message: 'The check couldn’t be confirmed just now. Try again.' };
  if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) return { ok: false, message: TURNSTILE_NOT_CONNECTED };
  if (b.success !== true) {
    return { ok: false, message: codes.includes('timeout-or-duplicate') ? 'That check has expired. Let it run again, then try again.' : 'The check didn’t pass. Let it run again, then try again.' };
  }
  if (typeof b.action === 'string' && b.action !== '' && b.action !== 'newsletter') return { ok: false, message: 'The check didn’t pass. Let it run again, then try again.' };
  if (hostnames.length && typeof b.hostname === 'string' && !hostnames.includes(b.hostname)) return { ok: false, message: 'The check didn’t pass. Let it run again, then try again.' };
  return { ok: true, message: 'Human.' };
}

/** _shared/newsletterWords.ts: the confirm email's words in each language the site speaks (anything else: English). */
const CONFIRM_WORDS = {
  en: {
    subject: 'Confirm your sign-up for the Indie Film Collective newsletter',
    heading: 'One step left',
    body: 'Someone, hopefully you, asked for the Indie Film Collective newsletter at this address. Confirm to start getting it.',
    button: 'Confirm my sign-up',
    small: 'The link works for 3 days. If it wasn’t you, ignore this email: nothing is sent without a confirmation.',
    textIntro: 'Someone, hopefully you, asked for the Indie Film Collective newsletter at this address. Confirm to start getting it:',
  },
  es: {
    subject: 'Confirma tu suscripción al boletín del Indie Film Collective',
    heading: 'Falta un paso',
    body: 'Alguien, esperamos que tú, pidió el boletín del Indie Film Collective en esta dirección. Confirma para empezar a recibirlo.',
    button: 'Confirmar mi suscripción',
    small: 'El enlace funciona durante 3 días. Si no fuiste tú, ignora este correo: no se envía nada sin confirmación.',
    textIntro: 'Alguien, esperamos que tú, pidió el boletín del Indie Film Collective en esta dirección. Confirma para empezar a recibirlo:',
  },
  fr: {
    subject: 'Confirmez votre inscription à la newsletter de l’Indie Film Collective',
    heading: 'Plus qu’une étape',
    body: 'Quelqu’un, vous on l’espère, a demandé la newsletter de l’Indie Film Collective à cette adresse. Confirmez pour commencer à la recevoir.',
    button: 'Confirmer mon inscription',
    small: 'Le lien fonctionne pendant 3 jours. Si ce n’était pas vous, ignorez cet e-mail : rien n’est envoyé sans confirmation.',
    textIntro: 'Quelqu’un, vous on l’espère, a demandé la newsletter de l’Indie Film Collective à cette adresse. Confirmez pour commencer à la recevoir :',
  },
  pt: {
    subject: 'Confirme sua inscrição na newsletter do Indie Film Collective',
    heading: 'Falta um passo',
    body: 'Alguém, esperamos que você, pediu a newsletter do Indie Film Collective neste endereço. Confirme para começar a recebê-la.',
    button: 'Confirmar minha inscrição',
    small: 'O link funciona por 3 dias. Se não foi você, ignore este e-mail: nada é enviado sem confirmação.',
    textIntro: 'Alguém, esperamos que você, pediu a newsletter do Indie Film Collective neste endereço. Confirme para começar a recebê-la:',
  },
};
/** _shared/emailWords.ts emailLang */
const emailLang = (lang) => {
  const code = String(lang ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return ['en', 'es', 'fr', 'pt'].includes(code) ? code : 'en';
};
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** _shared/brevo.ts renderConfirmEmail */
function renderConfirmEmail(confirmUrl, w, lang, areaOpts = {}) {
  const url = escapeHtml(confirmUrl);
  // The sign-up email's signature area (EM-SIG-001): its footer has the company, the nonprofit line and the address.
  const area = signatureAreaBlock({ ...areaOpts, lang: emailLang(lang), reason: w.small });
  const html = [
    `<!doctype html><html lang="${/^[a-z]{2,3}$/.test(lang) ? lang : 'en'}"><body style="margin:0;padding:24px;background:#f6f4ef;font-family:Georgia,serif;color:#1d1b18">`,
    '<div style="max-width:600px;margin:0 auto;background:#ffffff;padding:32px;border-radius:8px">',
    `<h1 style="font-size:22px;line-height:1.3;margin:0 0 16px">${escapeHtml(w.heading)}</h1>`,
    `<p style="font-size:16px;line-height:1.6;margin:0 0 20px">${escapeHtml(w.body)}</p>`,
    `<p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;background:#1d1b18;color:#ffffff;font-family:Arial,sans-serif;font-size:15px;text-decoration:none;padding:12px 20px;border-radius:6px">${escapeHtml(w.button)}</a></p>`,
    `<p style="font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#6b665c">${escapeHtml(w.small)}</p>`,
    '</div>',
    area.html,
    '</body></html>',
  ].join('');
  return { subject: w.subject, html, text: `${w.textIntro}\n${confirmUrl}\n\n${w.small}\n\n${area.text}` };
}
/** _shared/newsletterSignup.ts confirmLink */
const confirmLink = (appOrigin, token) => {
  const site = String(appOrigin ?? 'https://community.theindiefilmcollective.org').split(',')[0].trim().replace(/\/+$/, '');
  return `${site}/newsletter/confirm?token=${encodeURIComponent(token)}`;
};
/** _shared/brevo.ts readBrevoConfig */
const brevoConfig = (env) => {
  const apiKey = typeof env.BREVO_API_KEY === 'string' ? env.BREVO_API_KEY.trim() : '';
  const senderEmail = typeof env.BREVO_SENDER_EMAIL === 'string' ? env.BREVO_SENDER_EMAIL.trim() : '';
  const senderName = (typeof env.BREVO_SENDER_NAME === 'string' ? env.BREVO_SENDER_NAME.trim() : '') || ACCOUNT_SENDER_NAME;
  return apiKey && senderEmail ? { apiKey, senderEmail, senderName } : null;
};
/** _shared/brevo.ts sendBrevoEmail for a confirm email (no unsubscribe headers): true when Brevo took it. */
async function sendConfirmEmail(env, cfg, to, email) {
  try {
    const res = await fetch(BREVO_ENDPOINT, {
      method: 'POST',
      headers: { 'api-key': cfg.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { email: cfg.senderEmail, name: cfg.senderName }, to: [{ email: to, ...(await trackingFlag(env, to)) }], subject: email.subject,
        htmlContent: email.html, textContent: email.text, tags: ['newsletter-confirm'] }),
    });
    if (res.ok) return { sent: true };
    let data = {};
    try { data = await res.json(); } catch { /* an empty answer */ }
    return { sent: false, error: `Brevo answered ${res.status}${data?.message ? `: ${data.message}` : ''}` };
  } catch (e) {
    return { sent: false, error: `Couldn't reach Brevo: ${e.message}` };
  }
}

/** public.newsletter_signup_config */
async function newsletterSignupConfig({ env }) {
  return json({ available: await signupOn(env), humanCheck: await serviceModuleOn(env, 'turnstile') });
}

/** private.newsletter_member_with_email */
const memberWithEmail = async (env, email) => (await env.DB.prepare('select id from profiles where email = ?1 and deleted_at is null order by created_at limit 1')
  .bind(btrim(email)).first())?.id ?? null;

/** public.newsletter_signup_request: the limits, then a one-time token when there's an email to send. */
async function signupRequest(env, address, ip) {
  if (!(await signupOn(env))) return { result: 'off' };
  const e = btrim(String(address ?? '')).toLowerCase();
  if (chars(e) > 254 || !/^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(e)) return { result: 'invalid' };
  const eh = await emailHash(e);
  const ipText = btrim(String(ip ?? ''));
  const ih = ipText === '' ? null : await sha256('ifc-newsletter-ip:' + ipText);
  // Old attempts and sign-ups never confirmed go (private.newsletter_prune_visitors).
  await env.DB.batch([
    env.DB.prepare('delete from newsletter_signup_attempts where created_at < ?1').bind(ago(DAY)),
    env.DB.prepare(`delete from newsletter_subscribers where confirmed_at is null and consented_at < ?1
      and not exists (select 1 from newsletter_deliveries d where d.subscriber_id = newsletter_subscribers.id and d.status = 'sending')`).bind(ago(7 * DAY)),
  ]);
  if (ih && ((await env.DB.prepare('select count(*) as v from newsletter_signup_attempts where ip_hash = ?1 and created_at > ?2').bind(ih, ago(3600e3)).first())?.v ?? 0) >= 5) {
    return { result: 'slow_down' };
  }
  // Confirm emails' own daily limit (Admin), and Brevo's 300 a day with the newsletter (private.newsletter_brevo_room).
  const day = await env.DB.prepare('select sent, confirms, invites from newsletter_daily where day = ?1').bind(nyToday()).first();
  const cap = (await env.DB.prepare('select newsletter_confirm_cap as v from service_settings order by id desc limit 1').first())?.v ?? 50;
  if ((day?.confirms ?? 0) >= cap || 300 - ((day?.sent ?? 0) + (day?.confirms ?? 0) + (day?.invites ?? 0)) <= 0) return { result: 'busy' };
  const now = nowIso();
  await env.DB.prepare('insert into newsletter_signup_attempts (ip_hash, email_hash, created_at) values (?1, ?2, ?3)').bind(ih, eh, now).run();
  // At most three confirm emails a day to one address.
  if (((await env.DB.prepare('select count(*) as v from newsletter_signup_attempts where email_hash = ?1 and created_at > ?2').bind(eh, ago(DAY)).first())?.v ?? 0) > 3) {
    return { result: 'ok' };
  }
  const memberId = await memberWithEmail(env, e);
  // A member who already gets it, or a visitor already confirmed: nothing to send.
  if (memberId) {
    const s = await env.DB.prepare('select newsletter_opt_in as v, newsletter_chosen_at as chosen from account_settings where profile_id = ?1').bind(memberId).first();
    // newsletter_ask_first: a member who never chose isn't getting it yet, so they get the confirm email like anyone else.
    if ((s?.v ?? 1) === 1 && (s?.chosen || (await newsletterChoiceSql(env)) === '' || (await choseNewsletter(env, memberId)))) return { result: 'ok' };
  }
  const sub = await env.DB.prepare('select id, confirmed_at from newsletter_subscribers where email = ?1').bind(e).first();
  if (!memberId && sub?.confirmed_at) return { result: 'ok' };
  const tok = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
  const th = await sha256(tok);
  if (sub) await env.DB.prepare('update newsletter_subscribers set consented_at = ?2, confirm_token_hash = ?3 where id = ?1').bind(sub.id, now, th).run();
  else await env.DB.prepare('insert into newsletter_subscribers (id, email, consented_at, confirm_token_hash) values (?1, ?2, ?3, ?4)').bind(crypto.randomUUID(), e, now, th).run();
  return { result: 'send', email: e, token: tok };
}

/** The newsletter-signup Edge Function: POST { email, token, lang } from the site's sign-up box. */
async function signUpForNewsletter({ env, request }) {
  let body;
  try { body = await readJson(request); } catch { return fail('That request can’t be read.', 400); }
  if (!looksLikeEmail(body.email)) return fail(SIGNUP_INVALID, 400);
  if (!(await signupOn(env))) return fail(SIGNUP_CLOSED, 404);
  // Cloudflare sets this and a visitor can't; any other header could be made up, so none is used.
  const ip = request.headers.get('CF-Connecting-IP')?.trim() || null;
  if (await serviceModuleOn(env, 'turnstile')) {
    const secret = turnstileSecret(env);
    if (!secret) return fail(TURNSTILE_NOT_CONNECTED, 503);
    if (!isTokenShape(body.token)) return fail('Finish the quick “I’m human” check first.', 400);
    const form = new URLSearchParams({ secret, response: body.token, idempotency_key: crypto.randomUUID() });
    if (ip) form.set('remoteip', ip);
    try {
      const res = await fetch(SITEVERIFY, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
      const outcome = readSiteverify(res.status, await res.json().catch(() => null), appHostnames(env.APP_ORIGIN));
      if (!outcome.ok) return fail(outcome.message, 403);
    } catch {
      return fail('The check couldn’t be confirmed just now. Try again.', 502);
    }
  }
  const r = await signupRequest(env, body.email, ip);
  if (r.result === 'send') {
    // The language the site showed them: their confirm email and newsletters come in it. English otherwise.
    const lang = emailLang(typeof body.lang === 'string' ? body.lang : null);
    await env.DB.prepare('update newsletter_subscribers set lang = ?2 where email = ?1').bind(r.email, lang).run();
    const cfg = brevoConfig(env);
    if (cfg) {
      const sent = await sendConfirmEmail(env, cfg, r.email, renderConfirmEmail(confirmLink(env.APP_ORIGIN, r.token), CONFIRM_WORDS[lang], lang, signatureAreaOptions(env)));
      // public.newsletter_count_sent
      if (sent.sent) {
        await env.DB.prepare('insert into newsletter_daily (day, confirms) values (?1, 1) on conflict (day) do update set confirms = newsletter_daily.confirms + 1').bind(nyToday()).run();
      } else console.error(`newsletter signup: the confirm email wasn't sent. ${sent.error}`);
    }
  } else if (r.result === 'ok') {
    // When there was nothing to send, wait about as long as a send takes, so the time to answer gives nothing away.
    await new Promise((done) => setTimeout(done, 250 + Math.floor(Math.random() * 400)));
  }
  return signupAnswer(r.result);
}

/** public.confirm_newsletter_signup: the link in the confirm email (the page has a button, so scanners can't press it). */
async function confirmNewsletterSignup({ env, request }) {
  const d = await readJson(request);
  const token = txt(d.token) ?? '';
  if (!/^[0-9a-f]{64}$/.test(token)) return json(false);
  const sub = await env.DB.prepare('select id, email, consented_at from newsletter_subscribers where confirm_token_hash = ?1').bind(await sha256(token)).first();
  if (!sub || sub.consented_at < ago(3 * DAY)) return json(false);
  const now = nowIso();
  const out = [env.DB.prepare('delete from newsletter_optouts where email_hash = ?1').bind(await emailHash(sub.email))];
  const memberId = await memberWithEmail(env, sub.email);
  if (memberId) {
    out.push(upsertSettings(env, memberId, { newsletter_opt_in: 1, newsletter_chosen_at: now }, now),
      env.DB.prepare('delete from newsletter_deliveries where subscriber_id = ?1').bind(sub.id),
      env.DB.prepare('delete from newsletter_subscribers where id = ?1').bind(sub.id));
  } else {
    out.push(env.DB.prepare('update newsletter_subscribers set confirmed_at = coalesce(confirmed_at, ?2), confirm_token_hash = null where id = ?1').bind(sub.id, now));
  }
  await env.DB.batch(out);
  return json(true);
}

/** public.newsletter_visitors: the newest 50 addresses, or those containing the search. */
async function newsletterVisitors({ env, actor, url }) {
  return run(async () => {
    await requireNewsletterAdmin(env, actor);
    const q = btrim(url.searchParams.get('search') ?? '').toLowerCase();
    const { results } = await env.DB.prepare(`select id, email, consented_at, confirmed_at from newsletter_subscribers
      where ?1 = '' or instr(email, ?1) > 0 order by consented_at desc limit 50`).bind(q).all();
    return json(results.map((s) => ({ id: s.id, email: s.email, consentedAt: s.consented_at, confirmedAt: s.confirmed_at })));
  });
}

/** public.remove_newsletter_visitor */
async function removeNewsletterVisitor({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    await requireNewsletterAdmin(env, actor);
    const visitor = idArg(d.visitor);
    if (await env.DB.prepare('select 1 from newsletter_subscribers where id = ?1').bind(visitor).first()) {
      await env.DB.batch([...(await dropVisitorStatements(env, visitor)), auditStatement(env, actor.id, 'operations', 'Removed an address from the newsletter')]);
    }
    return json(await statusJson(env));
  });
}

/** public.newsletter_card_choices: recent public posts (newest first) and upcoming public events (soonest first). */
async function newsletterCardChoices({ env, actor }) {
  return run(async () => {
    await requireNewsletterAdmin(env, actor);
    const posts = (await env.DB.prepare(`select id from posts where visibility = 'public' and hidden_at is null and trashed_at is null and created_at > ?1
      order by created_at desc limit 40`).bind(ago(45 * DAY)).all()).results;
    const events = (await env.DB.prepare('select id from events where starts_at > ?1 order by starts_at limit 40').bind(nowIso()).all()).results;
    const postCards = (await Promise.all(posts.map((p) => postCard(env, p.id)))).filter(Boolean).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const eventCards = (await Promise.all(events.map((e) => eventCard(env, e.id)))).filter(Boolean).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    return json({ posts: postCards, events: eventCards });
  });
}

/** public.set_newsletter_cards: up to 6 posts and events in a draft; answers the status with the cards. */
async function setNewsletterCards({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    await requireNewsletterAdmin(env, actor);
    const issue = idArg(d.issue);
    const cur = await env.DB.prepare('select status, cards from newsletter_issues where id = ?1').bind(issue).first();
    if (!cur) refuse("That newsletter isn't there any more.");
    if (cur.status !== 'draft') refuse("That newsletter has been sent, so it can't be changed.");
    const picks = d.picks ?? [];
    if (!Array.isArray(picks)) refuse('Pick posts and events from the list.');
    if (picks.length > 6) refuse('Pick up to 6 posts and events.');
    const out = [];
    for (const pick of picks) {
      const card = await cardNow(env, pick && typeof pick === 'object' ? { kind: pick.kind, id: pick.id } : null);
      if (!card) refuse('Only public posts and upcoming public events can go in the newsletter.');
      if (out.some((o) => o.id === card.id)) continue;
      out.push(card);
    }
    const writes = [env.DB.prepare('update newsletter_issues set cards = ?2, updated_at = ?3 where id = ?1').bind(issue, JSON.stringify(out), nowIso())];
    // Changed cards need a new test copy before it can be sent.
    if (!sameCards(out, parse(cur.cards) ?? [])) {
      writes.push(env.DB.prepare("delete from newsletter_deliveries where issue_id = ?1 and is_test = 1 and status in ('sent', 'failed', 'skipped')").bind(issue));
    }
    await env.DB.batch(writes);
    return json({ ...(await statusJson(env)), cards: out });
  });
}

/** public.newsletter_admin_cards: each of the newest 30 issues' cards. */
async function newsletterAdminCards({ env, actor }) {
  return run(async () => {
    await requireNewsletterAdmin(env, actor);
    const { results } = await env.DB.prepare('select id, cards from newsletter_issues order by created_at desc limit 30').all();
    return json(Object.fromEntries(results.map((i) => [i.id, parse(i.cards) ?? []])));
  });
}

// The outside services' settings ----------------------------------------------------------------------------------------

/** private.service_settings_json */
async function serviceSettingsJson(env) {
  const s = await settingsRow(env);
  return { uptimeStatusUrl: s.uptime_status_url, newsletterDailyCap: s.newsletter_daily_cap, newsletterConfirmCap: s.newsletter_confirm_cap,
    brevoKeysSaved: serviceModuleReady(env, 'newsletter'), oneSignalKeysSaved: serviceModuleReady(env, 'push_notifications') };
}

/** public.service_settings */
async function serviceSettings({ env, actor }) {
  return run(async () => {
    if (!superAdmin(actor)) refuse('Only the Super Admin sees these settings.');
    return json(await serviceSettingsJson(env));
  });
}

/** (text)::integer, null when it can't be read (the function caught the cast error). */
const intOrNull = (t) => (t !== null && /^\s*[+-]?\d+\s*$/.test(t) && Math.abs(Number(t)) <= 2147483647 ? Number(t) : null);

/** public.save_service_settings: only the settings sent are changed. */
async function saveServiceSettings({ env, actor, request }) {
  return run(async () => {
    const { settings = null } = await readJson(request);
    if (!superAdmin(actor) || (await isAi(env, actor.id))) refuse("Only the Super Admin changes these settings.");
    const s = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
    const now = nowIso();
    const out = [env.DB.prepare('insert or ignore into service_settings (id) values (1)')];
    if ('uptimeStatusUrl' in s) {
      const url = btrim(txt(s.uptimeStatusUrl) ?? '') || null;
      if (url !== null && (chars(url) > 300 || !/^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[A-Za-z0-9._~%/-]*)?$/.test(url))) {
        refuse("Paste the status page's full address, starting with https://.");
      }
      out.push(env.DB.prepare('update service_settings set uptime_status_url = ?1, updated_at = ?2, updated_by = ?3').bind(url, now, actor.id));
    }
    if ('newsletterDailyCap' in s) {
      const cap = intOrNull(txt(s.newsletterDailyCap));
      if (cap === null || cap < 1 || cap > 300) refuse("The daily limit is a number from 1 to 300 (Brevo's free plan sends 300 a day).");
      out.push(env.DB.prepare('update service_settings set newsletter_daily_cap = ?1, updated_at = ?2, updated_by = ?3').bind(cap, now, actor.id));
    }
    if ('newsletterConfirmCap' in s) {
      const cap = intOrNull(txt(s.newsletterConfirmCap));
      if (cap === null || cap < 1 || cap > 300) refuse("The confirm emails' daily limit is a number from 1 to 300.");
      out.push(env.DB.prepare('update service_settings set newsletter_confirm_cap = ?1, updated_at = ?2, updated_by = ?3').bind(cap, now, actor.id));
    }
    out.push(auditStatement(env, actor.id, 'operations', "Changed the outside services' settings"));
    await env.DB.batch(out);
    return json(await serviceSettingsJson(env));
  });
}

// Phone and browser notifications (20261117510000_push_notifications.sql) -------------------------------------------------

/** public.push_config: whether push is on, the public OneSignal app id for signed-in members, and their own choice. */
async function pushConfig({ env, actor }) {
  const on = await serviceModuleOn(env, 'push_notifications');
  const appId = actor.signedIn && on && typeof env.ONESIGNAL_APP_ID === 'string' && env.ONESIGNAL_APP_ID.trim() !== '' ? env.ONESIGNAL_APP_ID.trim() : null;
  const optIn = actor.signedIn ? ((await env.DB.prepare('select push_opt_in as v from account_settings where profile_id = ?1').bind(actor.id).first())?.v ?? 0) === 1 : false;
  // calls: their choice about "X is calling you" (messenger_call_push); left out while that switch is off.
  const calls = actor.signedIn && on ? await callPushChoice(env, actor.id) : undefined;
  return json({ available: on && serviceModuleReady(env, 'push_notifications'), appId, optIn, ...(calls === undefined ? {} : { calls }) });
}

/** public.set_push_opt_in: turning it off also drops pushes still waiting. */
async function setPushOptIn({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    if (!actor.signedIn) refuse('Sign in to change your notification settings.');
    const want = d.optIn === true;
    if (want && !(await serviceModuleOn(env, 'push_notifications'))) refuse("Phone and browser notifications aren't switched on yet.");
    const now = nowIso();
    const out = [upsertSettings(env, actor.id, { push_opt_in: want ? 1 : 0 }, now)];
    if (!want) out.push(env.DB.prepare("update push_outbox set status = 'skipped' where profile_id = ?1 and status = 'queued'").bind(actor.id));
    await env.DB.batch(out);
    return json(want);
  });
}

/** POST /push/calls { on }: the Calls choice in Settings (messenger_call_push). Turning it off always works. */
async function setPushCalls({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    if (!actor.signedIn) refuse('Sign in to change your notification settings.');
    const on = d.on === true;
    if (on && (await callPushChoice(env, actor.id)) === undefined) refuse("Call notifications aren't switched on yet.");
    await setCallPushStatement(env, actor.id, on).run();
    return json(on);
  });
}

/** public.push_admin_status */
async function pushAdminStatus({ env, actor }) {
  return run(async () => {
    if (!superAdmin(actor)) refuse('Only the Super Admin sees this.');
    const one = async (sql, ...b) => (await env.DB.prepare(sql).bind(...b).first())?.v ?? 0;
    const since = ago(DAY);
    return json({
      moduleOn: await serviceModuleOn(env, 'push_notifications'),
      keysSaved: serviceModuleReady(env, 'push_notifications'),
      membersOptedIn: await one('select count(*) as v from account_settings s join profiles p on p.id = s.profile_id where s.push_opt_in = 1 and p.deleted_at is null'),
      sentToday: await one("select count(*) as v from push_outbox where status = 'sent' and sent_at > ?1", since),
      failedToday: await one("select count(*) as v from push_outbox where status = 'failed' and created_at > ?1", since),
      waiting: await one("select count(*) as v from push_outbox where status in ('queued', 'sending')"),
    });
  });
}

// Routes ------------------------------------------------------------------------------------------------------------

export const outreachRoutes = [
  { method: 'GET', path: '/newsletter/admin', module: 'newsletter', allow: member, handler: newsletterAdminStatus },
  { method: 'POST', path: '/newsletter/drafts', module: 'newsletter', allow: anyone, handler: saveNewsletterDraft },
  { method: 'POST', path: '/newsletter/drafts/delete', module: 'newsletter', allow: anyone, handler: deleteNewsletterDraft },
  { method: 'POST', path: '/newsletter/test', module: 'newsletter', allow: anyone, handler: sendNewsletterTest },
  { method: 'POST', path: '/newsletter/send', module: 'newsletter', allow: anyone, handler: sendNewsletter },
  { method: 'POST', path: '/newsletter/cancel', module: 'newsletter', allow: anyone, handler: cancelNewsletter },
  { method: 'GET', path: '/newsletter/me', module: 'newsletter', allow: anyone, handler: myNewsletterOptIn },
  { method: 'POST', path: '/newsletter/me', module: 'newsletter', allow: anyone, handler: setNewsletterOptIn },
  { method: 'POST', path: '/newsletter/unsubscribe', module: 'newsletter', allow: anyone, handler: unsubscribeNewsletter },
  { method: 'GET', path: '/newsletter/signup', module: 'newsletter', allow: anyone, handler: newsletterSignupConfig },
  { method: 'POST', path: '/newsletter/signup', module: 'newsletter', allow: anyone, handler: signUpForNewsletter },
  { method: 'POST', path: '/newsletter/confirm', module: 'newsletter', allow: anyone, handler: confirmNewsletterSignup },
  { method: 'GET', path: '/newsletter/visitors', module: 'newsletter', allow: member, handler: newsletterVisitors },
  { method: 'POST', path: '/newsletter/visitors/remove', module: 'newsletter', allow: anyone, handler: removeNewsletterVisitor },
  { method: 'GET', path: '/newsletter/cards/choices', module: 'newsletter', allow: member, handler: newsletterCardChoices },
  { method: 'GET', path: '/newsletter/cards', module: 'newsletter', allow: member, handler: newsletterAdminCards },
  { method: 'POST', path: '/newsletter/cards', module: 'newsletter', allow: anyone, handler: setNewsletterCards },
  { method: 'GET', path: '/service-settings', module: 'services', allow: member, handler: serviceSettings },
  { method: 'POST', path: '/service-settings', module: 'services', allow: anyone, handler: saveServiceSettings },
  { method: 'GET', path: '/push/config', module: 'push_notifications', allow: anyone, handler: pushConfig },
  { method: 'POST', path: '/push/opt-in', module: 'push_notifications', allow: anyone, handler: setPushOptIn },
  { method: 'POST', path: '/push/calls', module: 'push_notifications', allow: anyone, handler: setPushCalls },
  { method: 'GET', path: '/push/admin', module: 'push_notifications', allow: member, handler: pushAdminStatus },
];
