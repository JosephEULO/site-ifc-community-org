// What the Super Admin edited about the member levels (MOD-001, switch member_levels_editor, migration 0087): the reads other
// parts of the data service need. The routes that change them are modules/memberLevels.js.
import { gateOpen } from './modules.js';
import { switchRowExists } from './entitlements.js';

/** The levels with their built-in names (core.json Tiers), talent_creator being the plan that holds Talent and Creator. */
export const LEVEL_NAMES = Object.freeze({
  community: 'Community', storyteller: 'Collective+ Emerging', talent: 'Collective+ Talent', filmmaker: 'Collective+ Creator',
  talent_creator: 'Collective+ Talent & Creator', studio: 'Studio',
});

/** member_levels_editor, strictly: on only when its row exists and says on. */
export async function memberLevelsEditorOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'member_levels_editor'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'member_levels_editor'));
}
/** Whether migration 0087 has run (its tables and column are there), whatever the switch says. */
export const levelTablesReady = (env) => switchRowExists(env, 'member_levels_editor');

/** A level's name for an email: the Super Admin's while the switch is on, else null (the email keeps its built-in one). */
export async function editedLevelName(env, id) {
  if (!Object.hasOwn(LEVEL_NAMES, id) || !(await memberLevelsEditorOn(env))) return null;
  return (await env.DB.prepare('select name from member_level_words where level = ?1').bind(id).first())?.name ?? null;
}

/** The edited prices in force, plan to cents: none while the switch is off, so prices are then the ones in tier_plans. */
export async function editedPrices(env) {
  if (!(await memberLevelsEditorOn(env))) return new Map();
  return new Map((await env.DB.prepare('select plan, price_cents from member_level_prices').all()).results.map((r) => [r.plan, r.price_cents]));
}

/**
 * Whether checkout must compare the Stripe price with ours first: the editor is on, or this plan's price was ever edited.
 * (Switched off again, the Stripe price saved for the edited amount may still be there while the shown price is the old one.)
 */
export async function mustCheckStripePrice(env, plan) {
  if (!(await levelTablesReady(env))) return false;
  if (await memberLevelsEditorOn(env)) return true;
  return Boolean(await env.DB.prepare('select 1 from member_level_prices where plan = ?1').bind(plan).first());
}
