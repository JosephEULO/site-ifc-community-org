// email_insights (EMAILSEND-003, owner Dec 20, 2026; migration 0074, off to start): the switch, the sent copies and their
// clean-up. Kept free of senders.js so the send path and the daily jobs can read it without an import cycle.
//   * The switch reads on only when its row says so (a missing row reads off), its parent onboarding is on, and
//     email_tracking is on too (emailTracking.js emailTrackingOn, which also needs migration 0063's table).
//   * A sent copy is what a send said, kept so the Super Admin can look at it later: the card, the email, the address it
//     went to, the wording version and the merge values (the first name), the layout and Brevo's message id. Never a join
//     token, an unsubscribe token or any link: emailSentCopy.js draws the copy again with a placeholder join link and
//     every link turned off. Written best effort: a failed write never fails the send.
//   * Copies go with the card (onboardingCards.js removeCard), with the account (operations.js eraseStatements) and after
//     12 months (runSentCopyRetention, in the daily email-retention job).
import { gateOpen } from '../modules.js';
import { emailTrackingOn, RETENTION_DAYS } from './emailTracking.js';

/** Whether migration 0074 has made the copies table. */
export async function sentCopiesExist(env) {
  return Boolean(await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = 'email_sent_copies'").first());
}

/** The switch, strictly: its row on, onboarding on, email_tracking on, and migration 0074's table there. */
export async function emailInsightsOn(env) {
  try {
    const row = await env.DB.prepare("select enabled from community_modules where id = 'email_insights'").first();
    return row?.enabled === 1 && (await gateOpen(env, 'email_insights')) && (await emailTrackingOn(env)) && (await sentCopiesExist(env));
  } catch { return false; }
}

/**
 * Keeps what a send said (only the values it was drawn with; see the top of this file). `wording` is the version the send
 * used ({ id, version }) or null for the built-in words. Never throws.
 */
export async function recordSentCopy(env, { signupId, series, email, wording, firstName, v2, messageId, sentAt }) {
  try {
    await env.DB.prepare(`insert into email_sent_copies (id, signup_id, series, email, wording_id, wording_version, first_name, layout, message_id, sent_at)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`).bind(crypto.randomUUID(), signupId ?? null, String(series),
      String(email ?? '').trim().toLowerCase().slice(0, 254), wording?.id ?? null, Number(wording?.version ?? 0),
      firstName ? String(firstName).slice(0, 120) : null, v2 ? 'v2' : 'legacy', messageId ? String(messageId).slice(0, 200) : null, sentAt).run();
    return true;
  } catch (e) {
    console.error(`email-sent-copy: not kept. ${e?.message ?? e}`);
    return false;
  }
}

/** A card's copies, for removing the card (a statement for the caller's batch; only once the table exists). */
export const forgetCardCopiesStatement = (env, signupId) => env.DB.prepare('delete from email_sent_copies where signup_id = ?1').bind(signupId);

/**
 * An account's copies, for deleting the account: those kept for its cards (by card id, so a copy sent to an address the
 * card no longer has goes too), then those sent to its cards' addresses and to its own address. Runs before the cards go.
 */
export const forgetAccountCopiesStatements = (env, profileId, email) => [
  env.DB.prepare('delete from email_sent_copies where signup_id in (select id from onboarding_signups where profile_id = ?1)').bind(profileId),
  env.DB.prepare('delete from email_sent_copies where email in (select lower(email) from onboarding_signups where profile_id = ?1)').bind(profileId),
  env.DB.prepare('delete from email_sent_copies where email = ?1').bind(String(email ?? '').trim().toLowerCase()),
];

/** Copies older than 12 months go (whatever the switch, once the table exists). Counts only. */
export async function runSentCopyRetention(env, at = new Date()) {
  if (!(await sentCopiesExist(env))) return 0;
  const cutoff = new Date(at.getTime() - RETENTION_DAYS * 86400e3).toISOString();
  const r = await env.DB.prepare('delete from email_sent_copies where sent_at < ?1').bind(cutoff).run();
  return r.meta?.changes ?? 0;
}
