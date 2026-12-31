// A member's full copy (switch full_data_copy, PRIV-001): what GET /account/export adds to the download while it is on.
// An explicit list, never "every table": each entry is the member's own rows, found by their own id. Staff notes, who on
// the team decided something, security values (tokens, hashes, keys) and anything another member did about them (a block, a
// report) are left out on purpose; DROP removes such columns from every table, and test/privacy-care.test.mjs checks both.
import { kitModuleOn } from '../entitlements.js';
import { frontRead } from './frontSiteSync.js';
import { lowerMail, memberAddresses, OWN_CARD } from './memberAddresses.js';

/** table -> the column that holds the member's own id */
export const COPY_TABLES = {
  answer_votes: 'profile_id', applications: 'applicant_id', beta_to_test_results: 'profile_id', bug_reports: 'reporter_id', builder_points: 'profile_id',
  builder_rewards: 'profile_id', casting_calls: 'created_by', challenge_entries: 'entrant_id', challenge_votes: 'voter_id', chapter_members: 'profile_id',
  chapter_role_applications: 'profile_id', comment_reactions: 'profile_id', conduct_agreements: 'profile_id', crew_availability: 'profile_id',
  crew_gear: 'owner_id', crew_members: 'profile_id', crew_saves: 'profile_id', direct_message_reactions: 'profile_id', direct_messages: 'sender_id',
  event_rsvps: 'profile_id', feature_suggestions: 'author_id', feature_votes: 'profile_id', film_feedback: 'author_id', film_votes: 'profile_id', films: 'owner_id',
  fiscal_applications: 'applicant_id', jobs: 'created_by', live_messages: 'author_id', lounge_messages: 'author_id', member_age: 'profile_id',
  member_badges: 'profile_id', member_blocks: 'blocker_id', member_bookmarks: 'owner_id', member_places: 'profile_id', newsletter_deliveries: 'profile_id',
  notifications: 'profile_id', poll_votes: 'profile_id', privacy_union_consent: 'profile_id', profile_banner_blend_settings: 'profile_id',
  project_bookmarks: 'profile_id', project_follows: 'profile_id', project_members: 'profile_id', project_requests: 'requester_id', referral_links: 'owner_id',
  room_chat_messages: 'author_id', sanction_appeals: 'profile_id', saved_listings: 'owner_id', saved_posts: 'profile_id', space_requests: 'requested_by',
  subscriptions: 'profile_id', support_conversations: 'member_id', support_messages: 'author_id', talent_contacts: 'from_id', talent_listings: 'profile_id',
  tier_grants: 'profile_id',
  ambassadors: 'profile_id', auth_identities: 'profile_id', beta_reward_grants: 'profile_id', beta_testers_of_phase: 'profile_id', billing_customers: 'profile_id',
  builder_prefs: 'profile_id', chapter_access: 'profile_id', chapter_coordinators: 'profile_id', chapter_election_voters: 'profile_id', chapter_placements: 'profile_id',
  chapter_roles: 'profile_id', client_errors: 'profile_id', collective_plus_extras: 'profile_id', crew_requests: 'profile_id', discount_code_uses: 'profile_id',
  email_outbox: 'profile_id', engagement_settings: 'profile_id', event_checkins: 'profile_id', everyone_mentions: 'author_id', feedback_card_context: 'profile_id',
  founding_member_overrides: 'profile_id', green_room_requests: 'profile_id', insight_notes: 'viewer_id', insight_views: 'viewer_id', invite_requests: 'referrer_id',
  live_sessions: 'host_id', meeting_participants: 'profile_id', meetings: 'host_id', member_activity: 'profile_id', member_invites: 'profile_id',
  member_notice_emails: 'profile_id', member_spotlights: 'member_id', member_status: 'profile_id', member_tour: 'profile_id', member_verifications: 'member_id',
  message_reports: 'reporter_id', messenger_last_active: 'profile_id', passkeys: 'profile_id', policy_acceptances: 'profile_id', push_outbox: 'profile_id',
  referral_rewards: 'referrer_id', referrals: 'referrer_id', report_card_reviews: 'author_id', reports: 'reporter_id', rough_cut_event_entries: 'member_id',
  sessions: 'profile_id', space_invites: 'created_by', space_member_invites: 'invitee_id', space_reads: 'profile_id', stream_videos: 'created_by',
  translation_member_usage: 'profile_id',
};
/** Kept by address, not by id: what was sent to them and what was opened. */
export const COPY_BY_ADDRESS = ['email_events', 'email_sent_copies'];
/**
 * Tables with a member's id that the download leaves out, and why. test/privacy-care.test.mjs checks that every table a
 * deleted account is cleared from (memberLinks.js) is in the download, in the part every member gets (members.js), or here.
 */
export const LEFT_OUT = {
  'auth_handoffs.profile_id': 'a sign-in in progress, gone in minutes', 'webauthn_challenges.profile_id': 'a sign-in in progress, gone in minutes',
  'private_human_passes.profile_id': 'a security check, gone in hours', 'guide_unsubscribes.profile_id': 'only a scrambled link', 'member_notice_unsubscribes.profile_id': 'only a scrambled link',
  'newsletter_unsubscribes.profile_id': 'only a scrambled link', 'guides.profile_id': 'an AI guide’s own settings, never a member’s', 'hero_sliders.profile_id': 'an AI guide’s or a page’s picture settings',
  'guide_jobs.target_profile_id': 'a guide’s work list; what it did is in guideLog', 'guide_jobs.other_profile_id': 'a guide’s work list; what it did is in guideLog',
  'connection_sends.requester_id': 'a count for the daily limit; the connections are in the download', 'connection_sends.addressee_id': 'a count for the daily limit',
  'conversation_members.profile_id': 'which conversations are open; the messages they sent are in the download', 'direct_message_hides.profile_id': 'which messages they hid on their own screen',
  'green_room_auto_adds.profile_id': 'a note that a room was joined; the rooms are in the download', 'space_invite_uses.profile_id': 'a note that a room was joined; the rooms are in the download',
  'live_rtc_viewers.profile_id': 'a call in progress', 'meeting_rtc.profile_id': 'a call in progress', 'messenger_call_rtc.profile_id': 'a call in progress',
  'messenger_call_invites.invitee_id': 'a call in progress', 'messenger_call_invites.inviter_id': 'a call in progress', 'messenger_call_people.profile_id': 'calls with other people, in calls',
  'messenger_call_push_off.profile_id': 'whether their phone rings', 'messenger_call_pushes.caller_id': 'a ring in progress', 'messenger_call_pushes.profile_id': 'a ring in progress',
  'messenger_calls.callee_id': 'in calls', 'messenger_calls.caller_id': 'in calls', 'mentions.author_id': 'in the posts and comments they wrote', 'mentions.profile_id': 'somebody else’s words',
  'member_blocks.blocked_id': 'what another member did', 'member_bookmarks.member_id': 'what another member did', 'message_reports.author_id': 'what another member did',
  'referrals.referred_id': 'who invited them; in invitedBy', 'talent_contacts.to_id': 'somebody else’s message to them; they have it in the app',
};
/** Columns never copied, whatever table they're in. */
export const DROP = /(token|hash|secret|password|cipher|staff|internal|review|triage|decided|granted|resolved|reversed|moderat|stripe|payload|claim|photo_key|^(?!apply_).*_by$|(^|_)ip$)/;
/** Notes the team wrote to itself, in tables that are otherwise the member's. */
const DROP_IN = {
  tier_grants: ['note'], builder_points: ['note', 'reverse_note'], collective_plus_extras: ['note'], beta_testers_of_phase: ['note'], builder_rewards: ['decision_note'],
  fiscal_applications: ['decision_note'], reports: ['resolution_note'], report_card_reviews: ['hidden_reason'], rough_cut_event_entries: ['host_note'], member_activity: ['exempt_reason'],
  member_status: ['sanction_id', 'acted_by_ai'], beta_reward_grants: ['prior'], auth_identities: ['subject'], passkeys: ['credential_id', 'public_key', 'sign_count'], feedback_card_context: ['errors'], message_reports: ['body', 'author_id'], newsletter_deliveries: ['provider_message_id', 'last_error'],
  notifications: ['actor_id'], bug_reports: ['duplicate_of', 'confirmed_level', 'device_class'],
  email_outbox: ['data', 'last_error', 'provider_message_id', 'attempts'], push_outbox: ['last_error', 'attempts'], email_events: ['message_id'], email_sent_copies: ['message_id'], client_errors: ['stack'],
};
const MAX_ROWS = 10_000;

const clean = (row, table) => Object.fromEntries(Object.entries(row).filter(([k, v]) => !DROP.test(k) && !DROP_IN[table]?.includes(k) && !(v instanceof ArrayBuffer) && !Array.isArray(v) && !ArrayBuffer.isView(v)));
const tablesOf = async (db) => new Set((await db.prepare("select name from sqlite_master where type = 'table'").all()).results.map((r) => r.name));

/** The website's rows for their own addresses, read only; null when the website's database can't be read from here. */
async function websiteCopy(env, addresses) {
  if (!env.FRONT_DB) return null;
  try {
    const front = frontRead(env.FRONT_DB);
    const there = await tablesOf(front);
    const out = {};
    for (const [name, table] of [['signUp', 'onboarding_signups'], ['newsletter', 'newsletter_subscribers'], ['kindnessCode', 'signup_kindness_code'], ['messages', 'contact_messages'], ['emails', 'signup_events']]) {
      if (there.has(table)) out[name] = (await front.prepare(`select * from ${table} where lower(email) in (select value from json_each(?1))`).bind(JSON.stringify(addresses)).all()).results.map((r) => clean(r));
    }
    return out;
  } catch (e) {
    console.error('full copy: the website’s database could not be read', { error: e?.name ?? 'Error' });
    return null;
  }
}

/** What the switch adds to the export, or nothing while it is off. */
export async function fullCopy(env, id, email) {
  if (!(await kitModuleOn(env, 'full_data_copy'))) return {};
  const mail = lowerMail(email);
  const { account, website } = await memberAddresses(env, id, email);
  const there = await tablesOf(env.DB);
  const more = {}; const cutShort = [];
  const keep = (table, rows) => {
    if (rows.length > MAX_ROWS) { rows.length = MAX_ROWS; cutShort.push(table); }
    if (rows.length) more[table] = rows.map((r) => clean(r, table));
  };
  for (const [table, col] of Object.entries(COPY_TABLES)) {
    if (there.has(table)) keep(table, (await env.DB.prepare(`select * from ${table} where ${col} = ?1 limit ${MAX_ROWS + 1}`).bind(id).all()).results);
  }
  for (const table of COPY_BY_ADDRESS) {
    if (there.has(table)) keep(table, (await env.DB.prepare(`select * from ${table} where lower(email) in (select value from json_each(?1)) limit ${MAX_ROWS + 1}`).bind(JSON.stringify(account)).all()).results);
  }
  const connections = (await env.DB.prepare(`select requester_id, addressee_id, status, created_at, responded_at from connections where requester_id = ?1 or (addressee_id = ?1 and declined_at is null) limit ${MAX_ROWS + 1}`).bind(id).all()).results;
  keep('connections', connections);
  if (there.has('messenger_calls')) {
    keep('calls', (await env.DB.prepare(`select case when caller_id = ?1 then 'you called' else 'you were called' end as direction, kind, status, created_at, answered_at, ended_at
      from messenger_calls where caller_id = ?1 or callee_id = ?1 limit ${MAX_ROWS + 1}`).bind(id).all()).results);
  }
  if (there.has('referrals') && (await env.DB.prepare('select 1 as ok from referrals where referred_id = ?1').bind(id).first())) more.invitedBy = 'You joined through another member’s invite.';
  // About a decision on the member's account: what it was, why and when. Who decided stays out, and so does one nobody has
  // decided yet or that was turned down: they see the same decisions in the app (memberActions.js mySanctions).
  const actions = (await env.DB.prepare("select * from member_sanctions where profile_id = ?1 and status in ('active', 'lifted', 'expired', 'overturned')").bind(id).all()).results
    .map((r) => ({ level: r.level ?? null, reason: r.reason_key ?? null, status: r.status ?? null, at: r.starts_at ?? r.created_at ?? null, until: r.ends_at ?? null }));
  if (actions.length) more.accountActions = actions;
  const site = await websiteCopy(env, website);
  return {
    everythingElse: more,
    signUpCard: (await env.DB.prepare(`select * from onboarding_signups where ${OWN_CARD}`).bind(id, mail).all()).results.map((r) => clean(r)),
    newsletterList: (await env.DB.prepare('select * from newsletter_subscribers where lower(email) in (select value from json_each(?1))').bind(JSON.stringify(account)).all()).results.map((r) => clean(r)),
    website: site ?? 'We couldn’t read the website’s part just now. Try the download again later.',
    ...(cutShort.length ? { cutShort: { lists: cutShort, note: `These lists are longer than ${MAX_ROWS} lines, so the rest isn’t in this file. Write to us and we’ll send it.` } } : {}),
  };
}
