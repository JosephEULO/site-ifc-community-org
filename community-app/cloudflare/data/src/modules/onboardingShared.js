// Shared by the Super Admin's request-card routes (onboarding.js, onboardingCards.js, senders.js, invitationCard.js).
//   * publicCard (B1, owner Dec 18, 2026): what a card may carry to the browser. The join link's token, its expiry, who
//     invited, the referral code, the joined profile's id and the update time never travel; Copy invite link asks for the
//     link on demand (POST /admin/onboarding/link, Super Admin only, audited).
//   * onboardingAudit (B4): one audit_log line per Super Admin action on a card. Ids and counts only, never an address
//     or a name (area onboarding, target kind onboarding_signup).
//   * adminCardV2On: the admin_card_v2 switch read strictly. Unlike moduleOn, a MISSING row is OFF, so a Worker deployed
//     before migration 0064 keeps today's behaviour (and never touches archived_at).
import { auditStatement } from '../audit.js';
import { gateOpen } from '../modules.js';
import { json } from '../http.js';

/** Columns the screens never use and the browser must not get. photo_key, bio and pronouns are copied whatever
 *  front_door_v2 (PHOTO-001), so they are listed too: only the Admin list adds bio, pronouns and has_photo back, while the
 *  switch is on; the photo's storage key never leaves the data service. */
export const PRIVATE_CARD_COLUMNS = ['invite_token', 'invite_expires_at', 'invited_by', 'referral_code', 'profile_id', 'updated_at', 'photo_key', 'bio', 'pronouns',
  // signup_card_edit (migration 0075): the Admin list adds role_2, role_3, place_label and edited_at back while the switch is
  // on; website_email (the address the card arrived with) never leaves the data service.
  'role_2', 'role_3', 'place_label', 'website_email', 'edited_at',
  // approve_after_signup (migration 0083): the Admin list sends approval ('waiting' or 'approved') instead, while it is on.
  'approval_asked_at', 'approved_at', 'approved_by'];

/** A card row without its private columns (B1). */
export function publicCard(row) {
  if (!row) return row;
  const out = { ...row };
  for (const c of PRIVATE_CARD_COLUMNS) delete out[c];
  return out;
}

/** What each action is called in the audit log. */
export const AUDIT_ACTIONS = {
  invite: 'onboarding.invite',
  invite_again: 'onboarding.invite_again',
  copy_link: 'onboarding.copy_link',
  remove: 'onboarding.remove',
  archive: 'onboarding.archive',
  unarchive: 'onboarding.unarchive',
  resend: 'onboarding.resend',
  bulk_invite: 'onboarding.bulk_invite',
  approve: 'onboarding.approve',
};

const SUMMARY = {
  invite: 'Invited a request card',
  invite_again: 'Invited a request card again',
  copy_link: 'Copied a request card’s invite link',
  remove: 'Removed a request card',
  archive: 'Archived a request card',
  unarchive: 'Unarchived a request card',
  resend: 'Resent an onboarding email',
  bulk_invite: 'Bulk invited request cards',
  approve: 'Approved a finished sign-up',
};

/** The audit statement for one action (add it to the action's batch, or .run() it). detail: ids and counts only. */
export function onboardingAudit(env, actorId, what, target, detail = {}) {
  return auditStatement(env, actorId, 'onboarding', SUMMARY[what], { action: AUDIT_ACTIONS[what], kind: target ? 'onboarding_signup' : null, target: target ?? null, detail });
}

/** admin_card_v2, strictly: on only when its row exists and says on, and Onboarding (its gate) is on. */
export async function adminCardV2On(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'admin_card_v2'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'admin_card_v2'));
}

/** The same answer as a switched-off module (moduleGate.js). */
export const switchedOff = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);

/** True for D1's error when a column (archived_at before migration 0064) isn't there. */
export const missingColumn = (e) => /no such column/i.test(String(e?.message ?? e));

// ---------------------------------------------------------------------------------------------------------------------
// admin_card_v2's referral and source line (owner Dec 18, 2026: "a referral link indicator", both who referred and the
// channel). One more read per list load at most (none while off, none when no card has a code):
//   * referral: the card's code (onboarding_signups.referral_code, a member's /r/<code> link, carried over by
//     frontSiteSync) resolved to the member who owns a live link: { status: 'referred', profile: { id, handle,
//     display_name, avatar } }, { status: 'unrecognised' } for a code no live link or member answers to (revoked, wrong,
//     the member gone), or null when the card came without one. The raw code never goes to the browser.
//   * source: { source, campaign } from onboarding_signups.signup_source / signup_campaign (the website's utm_source /
//     utm_campaign or ?src=), or null. Those columns may not exist yet: select * simply doesn't carry them, so nothing fails.

const SOURCE_SLUG = /^[a-z0-9][a-z0-9_.-]{0,39}$/;
const CAMPAIGN = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}$/;
const CODE = /^[A-Za-z0-9_-]{3,64}$/;

async function sha256Hex(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A source slug or campaign as the screen may show it, or null. */
export function cleanSource(source, campaign) {
  const s = typeof source === 'string' ? source.trim().toLowerCase() : '';
  if (!SOURCE_SLUG.test(s)) return null;
  const c = typeof campaign === 'string' ? campaign.trim() : '';
  return { source: s, campaign: CAMPAIGN.test(c) ? c : null };
}

/**
 * For the list, once it knows admin_card_v2 is on (its own read carries the switch): { referralOf(row), sourceOf(row) }.
 * Who owns each code is one read, and none when no card has a code. A code matches a live link by its short code (any
 * case) or its long token (referral_links.token_hash), whose owner's profile is still there.
 */
export async function cardExtrasV2(env, rows) {
  const codes = [...new Set(rows.map((r) => (typeof r.referral_code === 'string' ? r.referral_code.trim() : '')).filter((c) => CODE.test(c)))];
  const hashes = await Promise.all(codes.map((c) => sha256Hex(c)));
  const lower = codes.map((c) => c.toLowerCase());
  const { results } = codes.length ? await env.DB.prepare(`select l.short_code as code, lower(hex(l.token_hash)) as hash,
      p.id as pid, p.handle, p.display_name, p.avatar
    from referral_links l join profiles p on p.id = l.owner_id and p.deleted_at is null
    where l.revoked_at is null and ((l.short_code is not null and lower(l.short_code) in (select value from json_each(?1)))
      or lower(hex(l.token_hash)) in (select value from json_each(?2)))`).bind(JSON.stringify(lower), JSON.stringify(hashes)).all() : { results: [] };
  const owners = new Map();
  for (const x of results) {
    let avatar = null;
    try { avatar = x.avatar ? JSON.parse(x.avatar) : null; } catch { /* no picture */ }
    const profile = { id: x.pid, handle: x.handle, display_name: x.display_name, avatar };
    if (x.code) owners.set('c:' + String(x.code).toLowerCase(), profile);
    if (x.hash) owners.set('h:' + x.hash, profile);
  }
  const byCode = new Map(codes.map((c, i) => [c, owners.get('c:' + lower[i]) ?? owners.get('h:' + hashes[i]) ?? null]));
  return {
    referralOf(row) {
      const c = typeof row.referral_code === 'string' ? row.referral_code.trim() : '';
      if (!c) return null;
      const profile = CODE.test(c) ? byCode.get(c) : null;
      return profile ? { status: 'referred', profile } : { status: 'unrecognised' };
    },
    sourceOf(row) { return cleanSource(row.signup_source, row.signup_campaign); },
  };
}

/**
 * Email 1 (the invite) as RECORDED, not assumed (owner, Dec 20, 2026: cards said "Sent" for emails that never went out).
 * A card's invited_at alone is not proof: cards brought over from the old site can carry one with no email behind it.
 * An invite counts as sent only when the data service wrote it down at the moment Brevo (or the fallback) took it:
 *   * audit_log onboarding.invite, onboarding.invite_again, onboarding.resend, onboarding.email_send and
 *     onboarding.email_resend, whose target is the card (each is written in the same batch as the send, after it went out);
 *   * audit_log onboarding.bulk_invite, whose detail.ids lists the cards it sent;
 *   * email_send_batch_items rows with outcome 'sent' (migration 0072; read only once that table exists).
 * Answers a Map of card id to the latest recorded send time (ISO). Ids and times only; nothing is logged.
 */
export const INVITE_SEND_ACTIONS = ['onboarding.invite', 'onboarding.invite_again', 'onboarding.resend', 'onboarding.email_send', 'onboarding.email_resend'];
export async function inviteSendsFor(env, ids) {
  const out = new Map();
  const want = [...new Set(ids.filter(Boolean))];
  if (!want.length) return out;
  const keep = (id, at) => { if (id && at && (!out.has(id) || at > out.get(id))) out.set(id, at); };
  const list = JSON.stringify(want);
  const { results: one } = await env.DB.prepare(`select target_id as id, max(coalesce(at, created_at)) as at from audit_log
    where action in (select value from json_each(?1)) and target_id in (select value from json_each(?2)) group by target_id`)
    .bind(JSON.stringify(INVITE_SEND_ACTIONS), list).all();
  for (const r of one) keep(r.id, r.at);
  const { results: bulk } = await env.DB.prepare(`select j.value as id, max(coalesce(a.at, a.created_at)) as at
    from audit_log a, json_each(a.detail, '$.ids') j
    where a.action = 'onboarding.bulk_invite' and json_type(a.detail, '$.ids') = 'array' and j.value in (select value from json_each(?1))
    group by j.value`).bind(list).all();
  for (const r of bulk) keep(r.id, r.at);
  const hasBatch = (await env.DB.prepare("select count(*) as n from sqlite_master where type = 'table' and name = 'email_send_batch_items'").first())?.n > 0;
  if (hasBatch) {
    const { results: batch } = await env.DB.prepare(`select signup_id as id, max(coalesce(finished_at, created_at)) as at from email_send_batch_items
      where outcome = 'sent' and series = '1' and signup_id in (select value from json_each(?1)) group by signup_id`).bind(list).all();
    for (const r of batch) keep(r.id, r.at);
  }
  return out;
}
