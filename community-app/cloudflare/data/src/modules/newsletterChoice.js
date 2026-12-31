// The newsletter, ask first (switch newsletter_ask_first, PRIV-001): while it is on, the newsletter goes only to members who
// chose it themselves. Its own small file, so outreach.js and senders.js can both use it without importing each other.
import { kitModuleOn } from '../entitlements.js';

/** The extra rule for who gets the newsletter, as SQL on account_settings s: '' while the switch is off. */
export async function newsletterChoiceSql(env) {
  return (await kitModuleOn(env, 'newsletter_ask_first')) ? ' and s.newsletter_opt_in = 1 and s.newsletter_chosen_at is not null' : '';
}
