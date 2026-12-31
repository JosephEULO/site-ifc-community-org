// A member's full copy (switch full_data_copy, PRIV-001): what GET /account/export adds to the download while it is on.
// An explicit list, never "every table": each entry is the member's own rows, found by their own id. Staff notes, who on
// the team decided something, security values (tokens, hashes, keys) and anything another member did about them (a block, a
// report) are left out on purpose; DROP removes such columns from every table, and test/privacy-care.test.mjs checks both.
import { kitModuleOn } from '../entitlements.js';
import { frontRead } from './frontSiteSync.js';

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
};
/** Columns never copied, whatever table they're in. */
export const DROP = /(token|hash|secret|password|cipher|staff|internal|review|triage|decided|granted|resolved|reversed|moderat|stripe|payload|claim|photo_key|_by$|(^|_)ip$)/;
/** Notes the team wrote to itself, in tables that are otherwise the member's. */
const DROP_IN = { tier_grants: ['note'], builder_points: ['note', 'reverse_note'] };
const MAX_ROWS = 10_000;

const clean = (row, table) => Object.fromEntries(Object.entries(row).filter(([k, v]) => !DROP.test(k) && !DROP_IN[table]?.includes(k) && !(v instanceof ArrayBuffer) && !Array.isArray(v) && !ArrayBuffer.isView(v)));
const tablesOf = async (db) => new Set((await db.prepare("select name from sqlite_master where type = 'table'").all()).results.map((r) => r.name));

/** The website's rows for this address, read only; null when the website's database can't be read from here. */
async function websiteCopy(env, email) {
  if (!env.FRONT_DB) return null;
  try {
    const front = frontRead(env.FRONT_DB);
    const there = await tablesOf(front);
    const out = {};
    for (const [name, table] of [['signUp', 'onboarding_signups'], ['newsletter', 'newsletter_subscribers'], ['kindnessCode', 'signup_kindness_code'], ['messages', 'contact_messages'], ['emails', 'signup_events']]) {
      if (there.has(table)) out[name] = (await front.prepare(`select * from ${table} where lower(email) = ?1`).bind(email).all()).results.map((r) => clean(r));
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
  const mail = String(email ?? '').trim().toLowerCase();
  const there = await tablesOf(env.DB);
  const more = {};
  for (const [table, col] of Object.entries(COPY_TABLES)) {
    if (!there.has(table)) continue;
    const rows = (await env.DB.prepare(`select * from ${table} where ${col} = ?1 limit ${MAX_ROWS}`).bind(id).all()).results;
    if (rows.length) more[table] = rows.map((r) => clean(r, table));
  }
  const connections = (await env.DB.prepare('select requester_id, addressee_id, status, created_at, responded_at from connections where requester_id = ?1 or (addressee_id = ?1 and declined_at is null) limit 10000').bind(id).all()).results;
  if (connections.length) more.connections = connections;
  // About a decision on the member's account: what it was, why and when. Who decided stays out.
  const actions = (await env.DB.prepare('select * from member_sanctions where profile_id = ?1').bind(id).all()).results
    .map((r) => ({ level: r.level ?? null, reason: r.reason_key ?? null, status: r.status ?? null, at: r.starts_at ?? r.created_at ?? null, until: r.ends_at ?? null }));
  if (actions.length) more.accountActions = actions;
  const website = await websiteCopy(env, mail);
  return {
    everythingElse: more,
    signUpCard: (await env.DB.prepare('select * from onboarding_signups where profile_id = ?1 or lower(email) = ?2').bind(id, mail).all()).results.map((r) => clean(r)),
    newsletterList: (await env.DB.prepare('select * from newsletter_subscribers where lower(email) = ?1').bind(mail).all()).results.map((r) => clean(r)),
    website: website ?? 'We couldn’t read the website’s part just now. Try the download again later.',
  };
}
