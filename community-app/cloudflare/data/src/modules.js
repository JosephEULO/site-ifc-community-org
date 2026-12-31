import { MODULE_CATALOG } from './moduleCatalog.js';

// Nested switches: a feature's gate is the module it folds under in Admin > Modules (the catalog's `gate`; core areas and
// the menu groups are never gates). While the gate is off the feature counts as off everywhere, but its own row is left
// as it is, so switching the gate back on brings back exactly what was set before.
const GATES = new Map(MODULE_CATALOG.modules.filter((m) => m.gate).map((m) => [m.id, m.gate]));
const DEFAULT_ON = new Map(MODULE_CATALOG.modules.map((m) => [m.id, m.defaultOn]));

/** The switch a feature folds under, or null (for tests and the catalog endpoint). */
export const gateOf = (id) => GATES.get(id) ?? null;

/**
 * Whether the switch `id` folds under is on. True for a switch with no gate. A gate with no row reads as the app reads
 * it: on unless the module starts off (its catalog defaultOn). Gates are one level deep, so this is one read.
 */
export async function gateOpen(env, id) {
  const gate = GATES.get(id);
  if (!gate) return true;
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(gate).first();
  return row ? row.enabled === 1 : DEFAULT_ON.get(gate) !== false;
}

// Module switches: a missing row means on, like private.module_on(). A feature also needs its gate on (gateOpen).
export async function moduleOn(env, id) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first();
  return (row ? row.enabled === 1 : true) && (await gateOpen(env, id));
}

/** What a switch with no row reads as: the catalog's default, the same as both Super Admin screens show. */
export const startsOn = (id) => DEFAULT_ON.get(id) !== false;

/** A satellite app's switch (src/apps.js): its row, else its default, so an app that starts off is off until switched on. */
export async function appSwitchOn(env, id) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first();
  return row ? row.enabled === 1 : startsOn(id);
}

/**
 * The founding member feedback switches (FOUNDER-001, migrations/0091_founder_feedback.sql): a missing row means off, so
 * nothing below reads a column the migration hasn't made yet.
 */
const startsOffOn = async (env, id) => {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first();
  return row?.enabled === 1 && (await gateOpen(env, id));
};
/** New members start with "Show when I'm online" off. */
export const quietOnlineDotOn = (env) => startsOffOn(env, 'quiet_online_dot');
/** Members may show the chat button only in Messages. */
export const chatIconSettingOn = (env) => startsOffOn(env, 'chat_icon_setting');
/** Members choose their handle while setting up, and get one early change inside the 30 days. */
export const handleChoiceOn = (env) => startsOffOn(env, 'handle_choice');
/** Emails to members who are away when someone reaches out (NOTICE-001, migrations/0079_member_notice_emails.sql). */
export const memberNoticeEmailsOn = (env) => startsOffOn(env, 'member_notice_emails');

/**
 * Reactions on comments (migrations/0010_comment_reactions.sql). Unlike most switches a missing row means off: this
 * module starts off, and the app's MODULES_OFF_BY_DEFAULT reads it the same way.
 */
export async function commentReactionsOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'comment_reactions'").first();
  return row?.enabled === 1;
}
