// newsletter_subscribers_view (NEWS-002; owner, Dec 20, 2026: the website's newsletter sign-ups shown "Under Newsletter" in
// Super Admin). The website keeps its newsletter list in its own D1 (ifc-front-site, bound here as FRONT_DB):
// newsletter_subscribers (id, email unique, source, status, ip_hash, created_at, unsubscribed_at). This reads it live, never
// copying a row into the community database, and adds the community's own visitors' list (newsletter_subscribers here).
//   GET  /admin/newsletter/subscribers?search=&page=   the list (50 a page, newest first) and the totals
//   POST /admin/newsletter/subscribers/remove           { source: 'website' | 'community', id }   takes the address off
// Both routes are the Super Admin's only (a moderator gets 403, View as is refused), and answer 404 module_off while the
// switch is off or its row is missing (moduleGate.js SEEDED_OFF, before migration 0092).
// Each person (one row per email, case-insensitive; the website's row wins when both lists have it):
//   * origin 'full_signup' when the website or the community has a sign-up card with the same email (the person filled in
//     the whole join card), with the community card's id when one matches so the screen can open it; else 'newsletter_only'.
//   * status: 'unsubscribed' when the website says so (status or unsubscribed_at), 'pending' for a community visitor who
//     hasn't confirmed, else 'subscribed'.
// Totals cover the whole list (not just the search): total, full sign-up, newsletter only, joined in the last 7 days,
// unsubscribed.
// Remove: Cloudflare has no read-only D1 binding (frontSiteSync.js), so FRONT_DB can be written. Every write to it stays
// refused (frontRead) except this one statement: the person's rows in the website's newsletter_subscribers are deleted
// (frontNewsletterDelete). The community's copy goes with the existing visitor clean-up (outreach.js dropVisitorStatements).
// Audit (R-003): every list request writes one audit_log line (area outreach). Every remove writes two: an attempt line
// (newsletter.subscriber_remove_attempt) before anything is deleted, then the outcome (newsletter.subscriber_remove, result
// done, failed or partial). Lines carry a masked address (first letter and the domain) and counts; nothing here ever logs
// an address to the Worker log.
import { anyone } from '../policies.js';
import { json, readJson } from '../http.js';
import { auditStatement } from '../audit.js';
import { gateOpen } from '../modules.js';
import { frontRead } from './frontSiteSync.js';
import { switchedOff } from './onboardingShared.js';
import { dropVisitorStatements } from './outreach.js';

const refused = (message, status) => json({ error: 'refused', errors: [message] }, status);

export const PAGE_SIZE = 50;
const DAY = 86400e3;
/** D1 takes at most 100 bound values a statement. */
const CHUNK = 90;
const SEARCH_MAX = 254;
const WEBSITE_ID = /^[A-Za-z0-9-]{1,64}$/;
const COMMUNITY_ID = /^[A-Za-z0-9-]{1,64}$/;
const STATUS = /^[a-z_]{1,20}$/;

const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin' && !actor.viewAs;
const lower = (v) => String(v ?? '').trim().toLowerCase();
const marks = (n) => Array.from({ length: n }, (_, i) => `?${i + 1}`).join(', ');

/** newsletter_subscribers_view, strictly: on only when its row exists and says on (and its gate, if any, is open). */
export async function newsletterSubscribersViewOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'newsletter_subscribers_view'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'newsletter_subscribers_view'));
}

/** "a***@example.test": enough for the audit line to tell two removals apart, never the whole address. */
export function maskEmail(email) {
  const e = lower(email);
  const at = e.lastIndexOf('@');
  if (at < 1) return '***';
  return `${e[0]}***${e.slice(at)}`;
}

/**
 * The website's database for one write only: deleting a person's rows from its newsletter list. Any other statement is
 * refused, so the rest of FRONT_DB stays read only (frontRead).
 */
export function frontNewsletterDelete(db) {
  const SQL = 'delete from newsletter_subscribers where lower(email) = ?1';
  return { run: (email) => db.prepare(SQL).bind(lower(email)).run(), sql: SQL };
}

async function inChunks(values, read) {
  const out = [];
  for (let i = 0; i < values.length; i += CHUNK) out.push(...(await read(values.slice(i, i + CHUNK))));
  return out;
}

const websiteStatus = (r) => {
  const s = lower(r.status);
  if (r.unsubscribed_at || s === 'unsubscribed') return 'unsubscribed';
  return STATUS.test(s) ? s : 'subscribed';
};

/**
 * The website's side: its newsletter rows and which of their emails have a website sign-up card. null when FRONT_DB isn't
 * bound here or can't be read (the screen then says it couldn't read the website's list).
 */
async function readWebsite(env) {
  if (!env.FRONT_DB) return null;
  try {
    const front = frontRead(env.FRONT_DB);
    const has = async (table) => ((await front.prepare("select count(*) as n from sqlite_master where type = 'table' and name = ?1").bind(table).first())?.n ?? 0) > 0;
    if (!(await has('newsletter_subscribers'))) return { rows: [], cards: new Set() };
    const cols = (await front.prepare("select name from pragma_table_info('newsletter_subscribers')").all()).results.map((r) => r.name);
    const opt = ['status', 'created_at', 'unsubscribed_at'].map((c) => (cols.includes(c) ? c : `null as ${c}`));
    const rows = (await front.prepare(`select id, email, ${opt.join(', ')} from newsletter_subscribers`).all()).results;
    const emails = [...new Set(rows.map((r) => lower(r.email)).filter(Boolean))];
    const cards = new Set();
    if (emails.length && (await has('onboarding_signups'))) {
      const found = await inChunks(emails, async (part) => (await front.prepare(
        `select lower(email) as email from onboarding_signups where lower(email) in (${marks(part.length)})`).bind(...part).all()).results);
      for (const f of found) cards.add(f.email);
    }
    return { rows, cards };
  } catch (e) {
    console.error('website newsletter list unavailable', { error: e?.name ?? 'Error' });
    return null;
  }
}

/** The community's own visitors and its sign-up cards (by email, or by the address a card arrived with). */
async function readCommunity(env, emails) {
  const rows = (await env.DB.prepare('select id, email, consented_at, confirmed_at from newsletter_subscribers').all()).results;
  const want = [...new Set([...emails, ...rows.map((r) => lower(r.email))].filter(Boolean))];
  const cols = (await env.DB.prepare("select name from pragma_table_info('onboarding_signups')").all()).results.map((r) => r.name);
  const alt = cols.includes('website_email');
  const cards = new Map();
  const found = await inChunks(want, async (part) => (await env.DB.prepare(
    `select id, lower(email) as email${alt ? ', lower(website_email) as website_email' : ''} from onboarding_signups
      where lower(email) in (${marks(part.length)})${alt ? ` or lower(website_email) in (${marks(part.length)})` : ''}
      order by created_at`).bind(...part).all()).results);
  for (const c of found) {
    for (const e of [c.email, c.website_email]) if (e && want.includes(e) && !cards.has(e)) cards.set(e, c.id);
  }
  return { rows, cards };
}

/** Everyone on either list, one row per email, newest first. websiteRead: false when the website's list couldn't be read. */
export async function subscriberList(env) {
  const website = await readWebsite(env);
  const people = new Map();
  for (const r of website?.rows ?? []) {
    const email = lower(r.email);
    if (!email || people.has(email)) continue;
    people.set(email, { key: `website:${r.id}`, source: 'website', id: String(r.id), email, joinedAt: r.created_at ?? null,
      status: websiteStatus(r), unsubscribedAt: r.unsubscribed_at ?? null, sources: ['website'] });
  }
  const community = await readCommunity(env, [...people.keys()]);
  for (const r of community.rows) {
    const email = lower(r.email);
    if (!email) continue;
    const p = people.get(email);
    if (p) { if (!p.sources.includes('community')) p.sources.push('community'); continue; }
    people.set(email, { key: `community:${r.id}`, source: 'community', id: String(r.id), email, joinedAt: r.consented_at ?? null,
      status: r.confirmed_at ? 'subscribed' : 'pending', unsubscribedAt: null, sources: ['community'] });
  }
  const list = [...people.values()].map((p) => {
    const cardId = community.cards.get(p.email) ?? null;
    const full = Boolean(cardId) || Boolean(website?.cards.has(p.email));
    return { ...p, origin: full ? 'full_signup' : 'newsletter_only', cardId };
  });
  list.sort((a, b) => String(b.joinedAt ?? '').localeCompare(String(a.joinedAt ?? '')) || a.email.localeCompare(b.email));
  return { list, websiteRead: website !== null };
}

export function totalsOf(list, now = Date.now()) {
  const since = new Date(now - 7 * DAY).toISOString();
  return {
    total: list.length,
    fullSignup: list.filter((p) => p.origin === 'full_signup').length,
    newsletterOnly: list.filter((p) => p.origin === 'newsletter_only').length,
    last7Days: list.filter((p) => p.joinedAt && String(p.joinedAt) >= since).length,
    unsubscribed: list.filter((p) => p.status === 'unsubscribed').length,
  };
}

function guard(env, actor) {
  if (!actor.signedIn) return json({ error: 'Sign in first.' }, 401);
  if (!isSuperAdmin(actor)) return json({ error: 'Only the Super Admin can do this.' }, 403);
  return null;
}

async function listSubscribers({ env, actor, url }) {
  const blocked = guard(env, actor);
  if (blocked) return blocked;
  if (!(await newsletterSubscribersViewOn(env))) return switchedOff();
  const search = lower(url.searchParams.get('search')).slice(0, SEARCH_MAX);
  const asked = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
  const { list, websiteRead } = await subscriberList(env);
  const matched = search ? list.filter((p) => p.email.includes(search)) : list;
  const pages = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
  const page = Math.min(Math.max(Number.isFinite(asked) ? asked : 1, 1), pages);
  const rows = matched.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const totals = totalsOf(list);
  // R-003: every look at the list is recorded. Never the search text (it may be part of an address), only that there was one.
  await auditStatement(env, actor.id, 'outreach', 'Viewed the newsletter subscribers', {
    action: 'newsletter.subscribers_view', kind: 'newsletter_subscribers',
    detail: { page, shown: rows.length, matched: matched.length, total: totals.total, searched: search !== '', websiteRead },
  }).run();
  return json({ rows, totals, page, pages, pageSize: PAGE_SIZE, matched: matched.length, websiteRead });
}

async function removeSubscriber({ env, actor, request }) {
  const blocked = guard(env, actor);
  if (blocked) return blocked;
  if (!(await newsletterSubscribersViewOn(env))) return switchedOff();
  let body;
  try { body = (await readJson(request)) ?? {}; } catch { return refused('That request can’t be read.', 400); }
  const source = body.source === 'website' || body.source === 'community' ? body.source : null;
  const id = typeof body.id === 'string' || typeof body.id === 'number' ? String(body.id) : '';
  if (!source || !(source === 'website' ? WEBSITE_ID : COMMUNITY_ID).test(id)) return refused('That subscriber can’t be found.', 400);
  if (source === 'website' && !env.FRONT_DB) return refused('The website’s list can’t be reached from here.', 503);
  const row = source === 'website'
    ? await frontRead(env.FRONT_DB).prepare('select id, email from newsletter_subscribers where id = ?1').bind(id).first()
    : await env.DB.prepare('select id, email from newsletter_subscribers where id = ?1').bind(id).first();
  if (!row) return refused('That subscriber isn’t on the list any more.', 404);
  const email = lower(row.email);
  const { list } = await subscriberList(env);
  const person = list.find((p) => p.email === email);

  // Audit first (R-003): the website's database is not in the community's batch, so the attempt is recorded on its own,
  // before anything is deleted. If it can't be written, nothing is removed. The outcome follows as a second line (done,
  // failed or partial), so every attempt leaves a trace even when a later step fails. Lines are appended, never updated.
  const attempt = crypto.randomUUID();
  const base = { attempt, source, address: maskEmail(email), origin: person?.origin ?? null };
  const target = `${source}:${id}`;
  const outcome = (summary, detail) => auditStatement(env, actor.id, 'outreach', summary, {
    action: 'newsletter.subscriber_remove', kind: 'newsletter_subscriber', target, detail: { ...base, ...detail },
  });
  const recordOutcome = async (summary, detail) => {
    try { await outcome(summary, detail).run(); } catch (e) { console.error('newsletter remove outcome not recorded', { error: e?.name ?? 'Error' }); }
  };
  await auditStatement(env, actor.id, 'outreach', 'Started removing a newsletter subscriber', {
    action: 'newsletter.subscriber_remove_attempt', kind: 'newsletter_subscriber', target, detail: { ...base, result: 'attempted' },
  }).run();

  // The website's rows (another database, so not in the batch below); the community's copy and the outcome line after.
  let website = 0;
  if (env.FRONT_DB) {
    try {
      website = (await frontNewsletterDelete(env.FRONT_DB).run(email))?.meta?.changes ?? 0;
    } catch (e) {
      console.error('website newsletter remove failed', { error: e?.name ?? 'Error' });
      await recordOutcome('Could not remove a newsletter subscriber', { result: 'failed', step: 'website', removedWebsite: 0, removedCommunity: 0 });
      return refused('The website’s list couldn’t be changed. Nothing was removed. Try again.', 502);
    }
  }
  const mine = (await env.DB.prepare('select id, email from newsletter_subscribers').all()).results.filter((r) => lower(r.email) === email);
  const statements = [];
  for (const r of mine) statements.push(...(await dropVisitorStatements(env, r.id)));
  statements.push(outcome('Removed a newsletter subscriber', { result: 'done', removedWebsite: website, removedCommunity: mine.length }));
  try {
    await env.DB.batch(statements);
  } catch (e) {
    console.error('community newsletter remove failed', { error: e?.name ?? 'Error' });
    await recordOutcome('Partly removed a newsletter subscriber', { result: 'partial', step: 'community', removedWebsite: website, removedCommunity: 0 });
    return refused('The website’s list was changed, but the community’s copy couldn’t be. Try again.', 500);
  }
  return json({ ok: true, removed: { website, community: mine.length } });
}

export const newsletterSubscriberRoutes = [
  { method: 'GET', path: '/admin/newsletter/subscribers', module: 'newsletter_subscribers_view', allow: anyone, handler: listSubscribers },
  { method: 'POST', path: '/admin/newsletter/subscribers/remove', module: 'newsletter_subscribers_view', allow: anyone, handler: removeSubscriber },
];
