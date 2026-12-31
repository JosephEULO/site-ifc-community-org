// The newsletter, ask first (switch newsletter_ask_first, PRIV-001): while it is on, the newsletter goes only to members who
// chose it themselves, in Settings or by confirming the public form's email before they joined. Its own small file, so outreach.js and senders.js can both use it without importing each other.
import { kitModuleOn } from '../entitlements.js';

/**
 * The extra rule for who gets the newsletter, as SQL on account_settings s and profiles p: '' while the switch is off. A
 * choice made in Settings always wins; without one, a confirmed sign-up on the public form for the same address counts.
 */
export async function newsletterChoiceSql(env) {
  return (await kitModuleOn(env, 'newsletter_ask_first')) ? ` and (s.newsletter_chosen_at is not null
    or exists (select 1 from newsletter_subscribers c where lower(c.email) = lower(p.email) and c.confirmed_at is not null))` : '';
}

/** Whether this member chose it, by the same rule (a choice in Settings, or a confirmed sign-up for their address). */
export const choseNewsletter = async (env, id) => Boolean(await env.DB.prepare(`select 1 as ok from profiles p left join account_settings s on s.profile_id = p.id
  where p.id = ?1 and (s.newsletter_chosen_at is not null or exists (select 1 from newsletter_subscribers c where lower(c.email) = lower(p.email) and c.confirmed_at is not null))`).bind(id).first());
