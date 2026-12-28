// member_levels_editor (MOD-001; owner, Dec 23, 2026: "Member levels in module should be editable and collapsible as a
// section"): the Super Admin's own name, Unlocks list and monthly price for a member level (migration 0087).
// Which modules a level opens is not here: that is module_access, saved by admin.js setModuleAccess as always.
//   GET  /member-levels                   each level's edited name and list, and its price now; for everyone, like /tier-plans
//   POST /admin/member-levels/:id         { name, unlocks }; empty means the built-in wording again
//   POST /admin/member-levels/:id/price   { price_cents, was_cents }: for new sign-ups only
// The two POSTs are the Super Admin's only, and each edit writes one audit line in the same batch. All answer 404 module_off
// while the switch is off or its row is missing (moduleGate.js SEEDED_OFF): the built-in words and the prices in tier_plans
// then apply everywhere at once. Stored level ids never change.
// A price edit writes member_level_prices and nothing else: no subscription row and nothing in Stripe. Members who already pay
// keep the price their subscription was sold at (subscriptions.price_cents, billing.js).
import { anyone, superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { LEVEL_NAMES, memberLevelsEditorOn } from '../levelEdits.js';
import { planRows } from './billing.js';

export const NAME_MAX = 40;
export const UNLOCKS_MAX = 8;
export const UNLOCK_MAX = 80;
/** $0.50 is the least Stripe charges in US dollars; $500 a month is far above any level, so a slipped digit is caught. */
export const PRICE_MIN = 50;
export const PRICE_MAX = 50000;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const off = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);
const parseList = (s) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : null; } catch { return null; } };
const tidy = (s) => s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
const chars = (s) => [...s].length;
const money = (cents) => `$${(cents / 100).toFixed(2)}`;
const known = (id) => Object.hasOwn(LEVEL_NAMES, id);
const bodyOf = async (request) => { const b = await readJson(request); return b && typeof b === 'object' ? b : {}; };

const wordRows = async (env) => new Map((await env.DB.prepare('select level, name, unlocks from member_level_words').all()).results
  .map((r) => [r.level, { name: r.name ?? null, unlocks: r.unlocks ? parseList(r.unlocks) : null }]));

async function list({ env }) {
  if (!(await memberLevelsEditorOn(env))) return off();
  const [words, plans] = await Promise.all([wordRows(env), planRows(env)]);
  return json(Object.keys(LEVEL_NAMES).map((id) => ({
    id, name: words.get(id)?.name ?? null, unlocks: words.get(id)?.unlocks ?? null, price_cents: plans.find((p) => p.tier === id)?.price_cents ?? null,
  })));
}

async function saveWords({ env, actor, params, request }) {
  if (!(await memberLevelsEditorOn(env))) return off();
  const id = params.id;
  if (!known(id)) return refused('Unknown level.');
  const { name: rawName = '', unlocks: rawUnlocks = [] } = await bodyOf(request);
  if (typeof rawName !== 'string' || !Array.isArray(rawUnlocks) || rawUnlocks.some((u) => typeof u !== 'string')) return refused('That didn’t look right. Check the name and the list.');
  const typed = tidy(rawName);
  if (chars(typed) > NAME_MAX) return refused(`Keep the name to ${NAME_MAX} characters.`);
  const unlocks = [...new Set(rawUnlocks.map(tidy).filter(Boolean))];
  if (unlocks.length > UNLOCKS_MAX) return refused(`Keep the Unlocks list to ${UNLOCKS_MAX} lines.`);
  if (unlocks.some((u) => chars(u) > UNLOCK_MAX)) return refused(`Keep each Unlocks line to ${UNLOCK_MAX} characters.`);
  const name = typed === LEVEL_NAMES[id] ? '' : typed;
  const rows = await wordRows(env);
  // Two levels with one name would make every screen that names a level unclear.
  const taken = name && Object.keys(LEVEL_NAMES).some((other) => other !== id
    && [LEVEL_NAMES[other], rows.get(other)?.name].some((n) => n && n.toLowerCase() === name.toLowerCase()));
  if (taken) return refused('Another level already has that name.');
  const next = { name: name || null, unlocks: unlocks.length ? unlocks : null };
  const before = rows.get(id) ?? { name: null, unlocks: null };
  if (JSON.stringify(before) === JSON.stringify(next)) return json({ id, ...next });
  await env.DB.batch([
    next.name || next.unlocks
      ? env.DB.prepare(`insert into member_level_words (level, name, unlocks, updated_at) values (?1, ?2, ?3, ?4)
          on conflict (level) do update set name = excluded.name, unlocks = excluded.unlocks, updated_at = excluded.updated_at`)
        .bind(id, next.name, next.unlocks ? JSON.stringify(next.unlocks) : null, nowIso())
      : env.DB.prepare('delete from member_level_words where level = ?1').bind(id),
    auditStatement(env, actor.id, 'module', `Changed the wording of the level ${LEVEL_NAMES[id]}`, {
      kind: 'member_level', target: id, before, after: next, action: 'member_level.words',
      detail: `Name: ${before.name ?? 'built in'} → ${next.name ?? 'built in'}. Unlocks: ${(before.unlocks ?? ['built in']).join(', ')} → ${(next.unlocks ?? ['built in']).join(', ')}`,
    }),
  ]);
  return json({ id, ...next });
}

async function savePrice({ env, actor, params, request }) {
  if (!(await memberLevelsEditorOn(env))) return off();
  const id = params.id;
  if (!known(id)) return refused('Unknown level.');
  if (id === 'community') return refused('Community is always free.');
  const { price_cents: cents, was_cents: was } = await bodyOf(request);
  if (!Number.isInteger(cents)) return refused('Type the price in dollars and cents, like 12.99.');
  if (cents < PRICE_MIN || cents > PRICE_MAX) return refused(`A monthly price is ${money(PRICE_MIN)} to ${money(PRICE_MAX)}.`);
  const now = (await planRows(env)).find((p) => p.tier === id).price_cents;
  // The old price the Super Admin was shown and confirmed is still the price: two people editing at once can't cross.
  if (was !== now) return refused(`The price is ${money(now)} now. Check it and try again.`, 409);
  if (cents === now) return json({ id, price_cents: now });
  await env.DB.batch([
    // The row stays even when it is set back to the first price: mustCheckStripePrice reads it.
    env.DB.prepare(`insert into member_level_prices (plan, price_cents, updated_at) values (?1, ?2, ?3)
      on conflict (plan) do update set price_cents = excluded.price_cents, updated_at = excluded.updated_at`).bind(id, cents, nowIso()),
    auditStatement(env, actor.id, 'billing', `Changed the price of ${LEVEL_NAMES[id]}`, {
      kind: 'member_level', target: id, before: { price_cents: now }, after: { price_cents: cents }, action: 'member_level.price',
      detail: `${money(now)} → ${money(cents)} a month, for new sign-ups only. Members who already pay keep their price.`,
    }),
  ]);
  return json({ id, price_cents: cents });
}

export const memberLevelRoutes = [
  { method: 'GET', path: '/member-levels', module: 'member_levels_editor', allow: anyone, handler: list },
  { method: 'POST', path: '/admin/member-levels/:id', module: 'member_levels_editor', allow: superAdmin, handler: saveWords },
  { method: 'POST', path: '/admin/member-levels/:id/price', module: 'member_levels_editor', allow: superAdmin, handler: savePrice },
];
