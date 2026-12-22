// signup_card_edit (CARDEDIT-001, owner: "Super Admin can edit the signup cards in super admin area"). The Super Admin
// edits a sign-up card in Admin, Members, Onboarding. Both routes are the Super Admin's only (a moderator gets 403), each
// edit writes one audit line in the same batch as the save, and they answer 404 module_off while the switch is off, its
// row is missing (moduleGate.js SEEDED_OFF, before migration 0075) or Onboarding is off.
//   POST /admin/onboarding/edit        { signupId, card }   names, pronouns, roles, place, work link, why joining (and its
//                                                         Other answer), social profile (KC-008, migration 0093), bio, email
//   POST /admin/onboarding/edit-photo  { signupId, photo }  replace (base64 JPEG, at most 300 KB) or remove (null) the photo
// Rules:
//   * Editing never changes a card's status and sends nothing (no email, no invite).
//   * A card whose invite was accepted (status joined) is refused (409 card_joined): the card was carried into the member's
//     profile when they joined, so an edit would change a copy nobody reads and the profile is the member's own to edit.
//   * The same checks as the sign-up form (onboarding.js checkCard): lengths, a valid link, the why-joining choices. Roles are
//     role ids from the community list (rules/profile.js roleSelectionProblems: in order, no duplicates, known and active,
//     never a custom role); the country must be one the place list knows. "Other" is not a choice: a legacy card's
//     role_other is kept as it was, for context only.
//   * Email: refused when another card or any member already uses it. The address the card arrived with is kept
//     (website_email) so the website's copy can still be read; an invited card's link is withdrawn (the old address can no
//     longer join with it) and Invite again sends a fresh one. The card stays invited.
//   * Audit (area onboarding, target the card's id): before/after carry the roles, country and why-joining choices; private
//     fields (email, names, pronouns, bio, work link, state, city, place, photo) show only as "(private)" when changed, and
//     detail.changed lists the field names. Never an address or a name.
import { anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { gateOpen } from '../modules.js';
import { countryName } from '../rules/places.js';
import { roleSelectionProblems } from '../rules/profile.js';
import { switchedOff } from './onboardingShared.js';
import { checkCard } from './onboarding.js';
import { onboardingCountryCode } from './onboardingCards.js';
import { BIO_MAX, PRONOUNS_MAX, PHOTO_MAX_BYTES, PHOTO_KEY, deleteCardPhoto } from './frontDoorV2.js';
import { checkSocial, SOCIAL_COLUMNS } from './signupSocial.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PLACE_LABEL_MAX = 200;
const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';
const PRIVATE = '(private)';
/** Fields whose values never go into the audit line. */
const PRIVATE_FIELDS = ['email', 'first_name', 'last_name', 'pronouns', 'bio', 'work_link', 'state', 'city', 'place_label', 'social_url', 'why_other'];
/** Fields whose values the audit line carries. */
const OPEN_FIELDS = ['role', 'role_2', 'role_3', 'country', 'why_joining', 'social_platform'];

/** signup_card_edit, strictly: on only when its row exists and says on, and Onboarding (its gate) is on. */
export async function signupCardEditOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'signup_card_edit'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'signup_card_edit'));
}

async function guard(env, actor, request, maxBytes) {
  if (!actor.signedIn) return { res: json({ error: 'Sign in first.' }, 401) };
  if (!isSuperAdmin(actor)) return { res: json({ error: 'Only the Super Admin can do this.' }, 403) };
  if (!(await signupCardEditOn(env))) return { res: switchedOff() };
  let body;
  try { body = (await readJson(request, maxBytes)) ?? {}; } catch { return { res: json({ error: 'That request can’t be read.' }, 400) }; }
  const signupId = String(body.signupId ?? '');
  if (!UUID.test(signupId)) return { res: json({ error: 'That sign-up can’t be found.' }, 400) };
  const row = await env.DB.prepare('select * from onboarding_signups where id = ?1').bind(signupId).first();
  if (!row) return { res: json({ error: 'That sign-up isn’t there any more.' }, 404) };
  if (row.status === 'joined') {
    return { res: json({ error: 'They have already joined, so this card can’t be edited. Their profile is theirs to edit now.', code: 'card_joined' }, 409) };
  }
  return { body, signupId, row };
}

const invalid = (field, error) => json({ error, field, code: 'invalid' }, 400);
const optText = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * The card as the Super Admin sent it, checked with the sign-up form's own rules. Answers { card } (the columns to save) or
 * { res } (a 400 naming the field).
 */
async function checkEdit(env, b) {
  // Roles: up to three role ids from the community list, primary first.
  const ids = Array.isArray(b.roles) ? b.roles.map((r) => (typeof r === 'string' ? r.trim() : '')) : [];
  while (ids.length && ids[ids.length - 1] === '') ids.pop();
  if (!ids.length || ids[0] === '') return { res: invalid('role', 'Choose a primary role.') };
  if (ids.some((id) => id === '')) return { res: invalid('role', 'Roles must be filled in order: primary, then secondary, then third.') };
  const problems = await roleSelectionProblems(env, ids.map((roleId, i) => ({ roleId, rank: i + 1 })));
  if (problems.length) return { res: invalid('role', problems[0]) };
  const { results: found } = await env.DB.prepare(`select id, label, custom from roles where id in (${ids.map((_, i) => '?' + (i + 1)).join(', ')})`).bind(...ids).all();
  const byId = new Map(found.map((r) => [r.id, r]));
  const labels = ids.map((id) => byId.get(id));
  if (labels.some((r) => !r || r.custom === 1 || String(r.label).trim().toLowerCase() === 'other')) {
    return { res: invalid('role', 'Choose roles from the community list.') };
  }
  // Country: a code (or name) the place list knows; the card keeps the country's name, as the sign-up form sends it.
  const code = onboardingCountryCode(optText(b.country));
  if (code === null) return { res: invalid('country', 'Choose a country from the list.') };
  // The sign-up form's own checks (lengths, the link, the why-joining choices).
  const { card, field } = checkCard({ email: b.email, first_name: b.first_name, last_name: b.last_name, role: labels[0].label,
    country: countryName(code), state: b.state, city: b.city, work_link: b.work_link, why_joining: b.why_joining });
  if (!card) return { res: invalid(field, 'Check this field.') };
  const pronouns = optText(b.pronouns);
  if ([...pronouns].length > PRONOUNS_MAX) return { res: invalid('pronouns', `Pronouns can be at most ${PRONOUNS_MAX} characters.`) };
  const bio = optText(b.bio);
  if ([...bio].length > BIO_MAX) return { res: invalid('bio', `The bio can be at most ${BIO_MAX} characters.`) };
  const place = optText(b.place_label);
  if ([...place].length > PLACE_LABEL_MAX) return { res: invalid('place_label', `The place can be at most ${PLACE_LABEL_MAX} characters.`) };
  // KC-008: the social profile (platform + https address) and the Other reason (migration 0093).
  const social = checkSocial(b);
  if (social.field) return { res: invalid(social.field, social.field === 'social_url' ? 'Use a full https:// address.' : 'Check this field.') };
  const { role_other: _kept, ...cols } = card;
  return { card: { social_platform: social.social_platform, social_url: social.social_url, why_other: social.why_other, ...cols, state: cols.state || null, work_link: cols.work_link || null, role_2: labels[1]?.label ?? null,
    role_3: labels[2]?.label ?? null, pronouns: pronouns || null, bio: bio || null, place_label: place || null } };
}

/** The audit line's before/after: the open fields' values, "(private)" for a changed private field. */
function auditDiff(row, next, fields) {
  const changed = fields.filter((f) => (row[f] ?? null) !== (next[f] ?? null));
  const before = {}; const after = {};
  for (const f of changed) {
    if (OPEN_FIELDS.includes(f)) {
      before[f] = f === 'why_joining' ? JSON.parse(row[f] ?? '[]') : (row[f] ?? null);
      after[f] = f === 'why_joining' ? JSON.parse(next[f] ?? '[]') : (next[f] ?? null);
    } else { before[f] = PRIVATE; after[f] = PRIVATE; }
  }
  return { changed, before, after };
}

/** The guarded save: only when the card is unchanged since it was read and still not joined. The audit line goes in the
 *  same batch and only lands when this call's update did (its own edited_at). */
function guardedBatch(env, row, set, now, audit, extra = []) {
  const cols = Object.keys(set);
  const assign = cols.map((c, i) => `${c} = ?${i + 4}`).join(', ');
  const update = env.DB.prepare(`update onboarding_signups set ${assign}, edited_at = ?2, updated_at = ?2
    where id = ?1 and status <> 'joined' and updated_at is ?3`).bind(row.id, now, row.updated_at ?? null, ...cols.map((c) => set[c]));
  // row.id is a checked UUID and now an ISO time: neither can carry a quote.
  const landed = `exists (select 1 from onboarding_signups where id = '${row.id}' and edited_at = '${now}')`;
  const { sql, params } = audit;
  return [update, ...extra.map((s) => s(landed)), env.DB.prepare(sql(landed)).bind(...params)];
}

/** auditStatement's insert (audit.js, the same columns and values), made conditional on `landed` so the line exists only
 *  when this call's save did. */
function conditionalAudit(actorId, signupId, summary, action, detail, before, after) {
  const at = new Date().toISOString();
  return {
    sql: (landed) => `insert into audit_log (actor_id, area, action, detail, created_at, at, summary, target_kind, target_id, before, after)
      select ?1, 'onboarding', ?2, ?3, ?4, ?4, ?5, 'onboarding_signup', ?6, ?7, ?8 where ${landed}`,
    params: [actorId, action, JSON.stringify(detail), at, summary, signupId, JSON.stringify(before), JSON.stringify(after)],
  };
}

async function editCard({ env, actor, request }) {
  const g = await guard(env, actor, request);
  if (g.res) return g.res;
  const { row, signupId } = g;
  const b = g.body.card && typeof g.body.card === 'object' ? g.body.card : null;
  if (!b) return json({ error: 'Nothing to save.' }, 400);
  const checked = await checkEdit(env, b);
  if (checked.res) return checked.res;
  const next = checked.card;
  const emailChanged = next.email !== row.email;
  if (emailChanged) {
    const [other, member] = await env.DB.batch([
      env.DB.prepare('select 1 as x from onboarding_signups where email = ?1 and id <> ?2').bind(next.email, signupId),
      env.DB.prepare('select 1 as x from profiles where lower(email) = ?1').bind(next.email),
    ]);
    if (other.results.length) return json({ error: 'Another card already uses that email.', field: 'email', code: 'email_taken_card' }, 409);
    if (member.results.length) return json({ error: 'A member already uses that email.', field: 'email', code: 'email_taken_member' }, 409);
  }
  const fields = ['email', 'first_name', 'last_name', 'pronouns', 'role', 'role_2', 'role_3', 'country', 'state', 'city', 'place_label', 'work_link', 'why_joining', 'bio'];
  // KC-008: the social profile and the Other reason, only once migration 0093 has added their columns (the row has them).
  if (SOCIAL_COLUMNS.every((c) => c in row)) fields.push(...SOCIAL_COLUMNS);
  const { changed, before, after } = auditDiff(row, next, fields);
  if (!changed.length) return json({ ok: true, changed: [] });
  const set = {};
  for (const f of changed) set[f] = next[f];
  const extra = [];
  if (emailChanged) {
    set.website_email = row.website_email ?? row.email;
    // An invited card's link went to the old address: withdrawn, so only Invite again (to the new one) can let them in.
    if (row.invite_token !== null && row.invite_token !== undefined) { set.invite_token = null; set.invite_expires_at = null; }
    // The email tracking history follows the card to its new address.
    extra.push((landed) => env.DB.prepare(`update email_events set email = ?1 where email = ?2 and ${landed}`).bind(next.email, row.email));
  }
  const now = nowIso();
  const audit = conditionalAudit(actor.id, signupId, 'Edited a request card', 'onboarding.edit',
    { changed, emailChanged, linkWithdrawn: 'invite_token' in set }, before, after);
  let results;
  try {
    results = await env.DB.batch(guardedBatch(env, row, set, now, audit, extra));
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message ?? e))) return json({ error: 'Another card already uses that email.', field: 'email', code: 'email_taken_card' }, 409);
    throw e;
  }
  if (!results[0].meta.changes) return json({ error: 'This card changed while you were editing. Reload and try again.', code: 'conflict' }, 409);
  return json({ ok: true, changed, editedAt: now, status: row.status });
}

const JPEG = (bytes) => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

function decodeBase64(s) {
  const t = String(s).replace(/^data:image\/jpeg;base64,/i, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(t)) return null;
  try {
    const bin = atob(t);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch { return null; }
}

async function editPhoto({ env, actor, request }) {
  const g = await guard(env, actor, request, 512 * 1024);
  if (g.res) return g.res;
  const { row, signupId } = g;
  if (!env.MEDIA) return json({ error: 'Photos can’t be stored right now.' }, 503);
  const remove = g.body.photo === null;
  let key = null;
  if (!remove) {
    const bytes = typeof g.body.photo === 'string' ? decodeBase64(g.body.photo) : null;
    if (!bytes || !JPEG(bytes)) return invalid('photo', 'The photo must be a JPEG.');
    if (bytes.length > PHOTO_MAX_BYTES) return invalid('photo', `The photo can be at most ${PHOTO_MAX_BYTES / 1024} KB.`);
    key = `signup/${crypto.randomUUID()}.jpg`;
    if (!PHOTO_KEY.test(key)) throw new Error('photo key');
    await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
  } else if (!row.photo_key) return json({ ok: true, changed: [] });
  const now = nowIso();
  const audit = conditionalAudit(actor.id, signupId, remove ? 'Removed a request card’s photo' : 'Replaced a request card’s photo',
    'onboarding.edit_photo', { changed: ['photo'], removed: remove }, { photo: row.photo_key ? PRIVATE : null }, { photo: remove ? null : PRIVATE });
  let results;
  try {
    results = await env.DB.batch(guardedBatch(env, row, { photo_key: key }, now, audit));
  } catch (e) {
    if (key) await deleteCardPhoto(env, key);
    throw e;
  }
  if (!results[0].meta.changes) {
    if (key) await deleteCardPhoto(env, key);
    return json({ error: 'This card changed while you were editing. Reload and try again.', code: 'conflict' }, 409);
  }
  if (row.photo_key) await deleteCardPhoto(env, row.photo_key);
  return json({ ok: true, changed: ['photo'], editedAt: now, hasPhoto: !remove });
}

export const signupCardEditRoutes = [
  { method: 'POST', path: '/admin/onboarding/edit', module: 'signup_card_edit', allow: anyone, handler: editCard },
  { method: 'POST', path: '/admin/onboarding/edit-photo', module: 'signup_card_edit', allow: anyone, handler: editPhoto },
];
