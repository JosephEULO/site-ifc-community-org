/**
 * The preview's onboarding sign-ups: a few sample cards in this browser, so Admin, Members, Onboarding can be tried.
 * Inviting marks a card invited without sending anything; the link is the preview's own join page.
 */
import { adminStore } from '../api/adminStore';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { getRole } from '../taxonomy';
import { englishCountryName, isCountryCode } from '../location/countries';
import { SOCIAL_PLATFORMS, SOCIAL_URL_MAX, WHY_JOINING, WHY_OTHER_MAX, type SocialPlatform, type BulkInviteResult, type CardEditResult, type EmailBatchStep, type EmailPreview, type InvitePreview, type OnboardingSignup, type SentCopyView, type SeriesEmailEvents, type SignupCardEdit } from './types';
import { builtInWording, drawLinks, wordingFields, editableEmail, fillWording, validateWording, type Wording, type WordingVersion, type WordingView } from './wording';

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const AGREED = '2026-12-18T15:04:05.000Z';
const at = (minutes: number) => new Date(Date.parse(AGREED) - minutes * 60_000).toISOString();
const later = (minutes: number) => at(-minutes);
/** A drawn, made-up portrait for the preview (no real person): a head and shoulders on a warm backdrop. */
const portrait = (bg: string, skin: string, hair: string, top: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect width="160" height="160" fill="${bg}"/><circle cx="80" cy="66" r="30" fill="${skin}"/><path d="M48 62c0-22 14-34 32-34s32 12 32 34c-6-12-18-18-32-18s-26 6-32 18z" fill="${hair}"/><path d="M26 160c4-34 26-50 54-50s50 16 54 50z" fill="${top}"/></svg>`;
const NIA_PHOTO = portrait('#3b2a1e', '#8d5a3b', '#1d1410', '#fcc01a');
const SAM_PICTURE = 'data:image/svg+xml;utf8,' + encodeURIComponent(portrait('#1b2f3a', '#e0b48f', '#3a2618', '#8ab4f8'));
/** One email's events for the preview (email_tracking), newest first as the data service sends them. */
/** admin_card_v2: the made-up member whose referral link Alex used. */
const MAYA = { id: 'm-maya-chen', handle: 'mayachen', displayName: 'Maya Chen', avatar: { from: '#2a2118', to: '#0b0b0d', alt: 'Maya Chen' } };
const mail = (e: Partial<SeriesEmailEvents>): SeriesEmailEvents => ({ sent: [], delivered: [], opened: [], clicks: [], bounce: null, complained: null, unsubscribed: null, ...e });
const seed = (): OnboardingSignup[] => [
  // Made-up people. Alex's card is what the copy from the website makes (the country as its code); front door v2 adds what the
  // website holds: the agreement, the policies read, the place as picked, the other role.
  { id: 'ob-0', email: 'alex.rivera@example.test', firstName: 'Alex', lastName: 'Rivera', role: 'Director', roleOther: null, country: 'US', state: 'New Jersey', city: 'Newark', workLink: 'https://vimeo.com/example-alex', whyJoining: ['find_collaborators', 'cast_or_crew'], status: 'invited', invitedAt: later(20), inviteCount: 1, joinedAt: null, createdAt: AGREED, archivedAt: null, inviteSentAt: later(20), referral: { status: 'referred', profile: MAYA }, source: { source: 'instagram', campaign: 'fall-festival' }, bio: 'Short films about neighbors, shot on weekends.', pronouns: 'they/them', hasPhoto: false,
    // Email tracking: the website's confirmation (0) and the invite (1) were opened and clicked; 2 to 7 are still to come.
    emails: {
      0: mail({ sent: [later(0)], delivered: [later(0)], opened: [later(3), later(1)], clicks: [{ link: 'https://example.test/confirm', at: later(1) }] }),
      1: mail({ sent: [later(20)], delivered: [later(20)], opened: [later(26)], clicks: [{ link: 'https://example.test/join', at: later(27) }] }),
    },
    website: { consent: 'launch-v2', consentAt: AGREED, countryName: 'United States', regionCode: 'NJ', placeLabel: 'Newark, New Jersey, United States', roles: ['Editor'], policies: [
      { doc: 'terms-of-service', version: '1', steps: { opened: at(6) } },
      { doc: 'privacy-policy', version: '1', steps: { opened: at(5) } },
      { doc: 'code-of-conduct', version: '1', steps: { opened: at(4), reached_end: at(2), confirmed: at(1) } },
    ] } },
  { id: 'ob-1', email: 'nia.reyes@example.test', firstName: 'Nia', lastName: 'Reyes', role: 'Cinematographer', roleOther: null, country: 'United States', state: 'New Jersey', city: 'Newark', workLink: 'https://vimeo.com/example-reel', whyJoining: ['find_collaborators', 'find_paid_work'], status: 'new', invitedAt: null, inviteCount: 0, joinedAt: null, createdAt: ago(0), archivedAt: null, referral: null, source: { source: 'festival-qr', campaign: null }, bio: 'I light small stories with big feelings.', pronouns: 'she/her', hasPhoto: true,
    emails: { 0: mail({ sent: [ago(0)], bounce: { kind: 'hard_bounce', at: ago(0) } }) } },
  { id: 'ob-2', email: 'tomas.oliveira-dos-santos-pereira@example.test', firstName: 'Tomás', lastName: 'Oliveira dos Santos Pereira', role: 'other', roleOther: 'Foley artist and location sound recordist', country: 'Brazil', state: 'São Paulo', city: 'São Paulo', workLink: null, whyJoining: ['learn_and_grow', 'cast_or_crew', 'get_work_seen', 'come_to_events'], status: 'new', invitedAt: null, inviteCount: 0, joinedAt: null, createdAt: ago(1), archivedAt: null, referral: { status: 'unrecognised' }, source: null,
    website: { consent: null, consentAt: null, countryName: 'Brazil', regionCode: '27', placeLabel: null, roles: [], policies: [] } },
  { id: 'ob-3', email: 'amelie.durand@example.test', firstName: 'Amélie', lastName: 'Durand', role: 'Music & Composing', roleOther: null, country: 'France', state: null, city: 'Lyon', workLink: 'https://soundcloud.com/example', whyJoining: ['find_collaborators'], status: 'invited', approval: 'waiting', invitedAt: ago(2), inviteCount: 1, joinedAt: null, createdAt: ago(3), archivedAt: null, inviteSentAt: ago(2), referral: null, source: { source: 'newsletter', campaign: null },
    emails: { 0: mail({ sent: [ago(3)], delivered: [ago(3)] }), 1: mail({ sent: [ago(2)], delivered: [ago(2)], opened: [ago(1.9)] }), 2: mail({ sent: [ago(0.1)], delivered: [ago(0.1)] }) },
    website: { consent: 'launch-v1', consentAt: ago(3), countryName: 'France', regionCode: null, placeLabel: null, roles: [], policies: [] } },
  { id: 'ob-4', email: 'sam.lee@example.test', firstName: 'Sam', lastName: 'Lee', role: 'Student / Emerging', roleOther: null, country: 'Canada', state: 'Ontario', city: 'Toronto', workLink: null, whyJoining: ['learn_and_grow'], status: 'joined', invitedAt: ago(6), inviteCount: 1, joinedAt: ago(5), createdAt: ago(7), archivedAt: null, inviteSentAt: ago(6), referral: null, source: null,
    // Joined: the card shows Sam's own community picture.
    member: { id: 'm-sam-lee', handle: 'samlee', displayName: 'Sam Lee', avatar: { from: '#2a2118', to: '#0b0b0d', alt: 'Sam Lee', src: SAM_PICTURE } } },
  // admin_card_v2: invited before email tracking was on, so the invite shows "Sent <date>, no tracking"; referred by Maya.
  { id: 'ob-5', email: 'jordan.mbeki@example.test', firstName: 'Jordan', lastName: 'Mbeki', role: 'Producer', roleOther: null, country: 'United States', state: 'New Jersey', city: 'Camden', workLink: 'https://example.test/jordan', whyJoining: ['find_paid_work', 'get_work_seen'], status: 'invited', invitedAt: ago(4), inviteCount: 1, joinedAt: null, createdAt: ago(5), archivedAt: null, inviteSentAt: ago(4), referral: { status: 'referred', profile: MAYA }, source: null, pronouns: 'he/him', bio: 'Small crews, real locations.', hasPhoto: false,
    website: { consent: 'launch-v2', consentAt: ago(5), countryName: 'United States', regionCode: 'NJ', placeLabel: 'Camden, New Jersey, United States', roles: ['Writer'], policies: [] } },
  // admin_card_v2: an archived request, shown only under the Archived filter.
  { id: 'ob-6', email: 'riley.ortiz@example.test', firstName: 'Riley', lastName: 'Ortiz', role: 'Editor', roleOther: null, country: 'United States', state: 'New Jersey', city: 'Jersey City', workLink: null, whyJoining: ['learn_and_grow'], status: 'new', invitedAt: null, inviteCount: 0, joinedAt: null, createdAt: ago(9), archivedAt: ago(8), referral: null, source: null },
];
const V2_ONLY = new Set(['ob-5', 'ob-6']);
let cards: OnboardingSignup[] = seed();
const tokens = new Map<string, string>();
/** signup_card_edit: photos the Super Admin put on a card in this browser. */
const photos = new Map<string, Blob>();

export function resetDemoOnboarding() { cards = seed(); tokens.clear(); photos.clear(); mockVersions.length = 0; }

export async function listOnboardingSignups(viewer: Viewer): Promise<OnboardingSignup[] | null> {
  if (viewer.member?.platformRole !== 'super_admin') return [];
  // Like the data service: what the Super Admin edited comes only while signup_card_edit is on (a card never edited says so).
  const edits = adminStore.isModuleOn('signup_card_edit');
  const approval = adminStore.isModuleOn('finish_signup_first') && adminStore.isModuleOn('approve_after_signup');
  const withEdits = ({ edited, approval: ok, ...rest }: OnboardingSignup): OnboardingSignup => withEdited(approval && ok ? { ...rest, approval: ok } : rest, edited);
  const withEdited = (c: OnboardingSignup, edited: OnboardingSignup['edited']): OnboardingSignup => (edits
    ? { ...c, edited: edited ?? { role2: null, role3: null, placeLabel: null, editedAt: null, bio: c.bio ?? null, pronouns: c.pronouns ?? null } } : { ...c });
  // Like the data service: archived_at, referral and source come only while admin_card_v2 is on; off, the preview shows
  // today's sample cards (no Jordan, no archived card), so the current card is exactly as before.
  if (adminStore.isModuleOn('admin_card_v2')) return cards.map(withEdits);
  return cards.filter((c) => !V2_ONLY.has(c.id)).map(({ archivedAt: _a, referral: _r, source: _s, inviteSentAt: _i, ...c }) => withEdits(c));
}

export async function onboardingInviteLink(viewer: Viewer, id: string, origin: string): Promise<WriteResult<string>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do that.'] };
  const c = cards.find((x) => x.id === id);
  if (!c || c.status === 'joined') return { ok: false, errors: ['They have already joined.'] };
  if (!tokens.has(id)) tokens.set(id, Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join(''));
  return { ok: true, value: `${origin}/join?invite=${tokens.get(id)}` };
}

export async function sendOnboardingInvite(viewer: Viewer, id: string, _again: boolean): Promise<WriteResult<null>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do that.'] };
  const c = cards.find((x) => x.id === id);
  if (!c) return { ok: false, errors: ['That sign-up isn’t there any more.'] };
  if (c.archivedAt) return { ok: false, errors: ['That card is archived. Unarchive it first.'] };
  if (c.status !== 'joined') c.status = 'invited';
  c.invitedAt = new Date().toISOString();
  c.inviteSentAt = c.invitedAt;
  c.inviteCount += 1;
  return { ok: true, value: null };
}

/** approve_after_signup: the OK on a finished sign-up (the preview emails nobody). */
export async function approveOnboardingSignup(viewer: Viewer, id: string): Promise<WriteResult<{ emailed: boolean }>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do that.'] };
  const c = cards.find((x) => x.id === id);
  if (!c) return { ok: false, errors: ['That sign-up isn’t there any more.'] };
  c.approval = 'approved';
  if (c.status === 'new') { c.status = 'invited'; c.invitedAt = new Date().toISOString(); }
  return { ok: true, value: { emailed: true } };
}

/** Removes a card for good (Code check L1). */
export async function removeOnboardingSignup(viewer: Viewer, id: string): Promise<WriteResult<null>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do that.'] };
  cards = cards.filter((c) => c.id !== id);
  tokens.delete(id);
  return { ok: true, value: null };
}

export async function onboardingInvitePreview(token: string): Promise<InvitePreview | null> {
  const id = [...tokens.entries()].find(([, t]) => t === token)?.[0];
  const c = cards.find((x) => x.id === id && x.status !== 'joined');
  return c ? { email: c.email, firstName: c.firstName, lastName: c.lastName } : null;
}

export async function claimMyOnboardingSignup(_viewer: Viewer, _invite: string): Promise<boolean> { return false; }

/** A card's photo (front_door_v2), only Nia's in the preview; the others show initials. */
export async function onboardingCardPhoto(_viewer: Viewer, id: string): Promise<Blob | null> {
  // The preview's one card photo is drawn (made up); a browser without object URLs (the tests) shows initials.
  const c = cards.find((x) => x.id === id);
  if (c?.hasPhoto && photos.has(id)) return photos.get(id) ?? null;
  return c?.hasPhoto && id === 'ob-1' && typeof URL.createObjectURL === 'function' ? new Blob([NIA_PHOTO], { type: 'image/svg+xml' }) : null;
}

/** admin_card_v2: archive or unarchive a card (the preview keeps it in this browser). */
export async function archiveOnboardingSignup(viewer: Viewer, id: string, archived: boolean): Promise<WriteResult<null>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do that.'] };
  const c = cards.find((x) => x.id === id);
  if (!c) return { ok: false, errors: ['That sign-up isn’t there any more.'] };
  c.archivedAt = archived ? new Date().toISOString() : null;
  return { ok: true, value: null };
}

/** admin_card_v2: send one email again. The preview sends nothing; only the invite (email 1) has a sender here. */
export async function resendOnboardingEmail(viewer: Viewer, id: string, email: string): Promise<WriteResult<null>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do that.'] };
  const c = cards.find((x) => x.id === id);
  if (!c) return { ok: false, errors: ['That sign-up isn’t there any more.'] };
  if (email !== '1') return { ok: false, errors: ['That email isn’t set up to send from here yet.'] };
  if (c.status !== 'invited') return { ok: false, errors: ['Only an invited card can be resent.'] };
  return sendOnboardingInvite(viewer, id, false);
}

/** admin_card_v2: invite many cards at once (at most 20); joined and archived cards are skipped. */
export async function bulkInviteOnboarding(viewer: Viewer, ids: string[]): Promise<WriteResult<BulkInviteResult>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do that.'] };
  if (ids.length > 20) return { ok: false, errors: ['Pick at most 20 cards at a time.'] };
  const out: BulkInviteResult = { sent: [], failed: [], skipped: [] };
  for (const id of [...new Set(ids)]) {
    const c = cards.find((x) => x.id === id);
    if (!c || c.archivedAt || c.status === 'joined') { out.skipped.push(id); continue; }
    (await sendOnboardingInvite(viewer, id, c.status === 'invited')).ok ? out.sent.push(id) : out.failed.push(id);
  }
  return { ok: true, value: out };
}

const URL_RE = /^https?:\/\/\S+$/i;
const SOCIAL_URL_RE = /^https:\/\/[^\s/?#]+\.\S*$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const chars = (v: string) => [...v].length;
/** The data service's own words for a refused card edit (signupCardEdit.js), so the preview answers the same way. */
function editProblem(c: OnboardingSignup, e: SignupCardEdit): { error: string; field: string; code?: string } | null {
  const email = e.email.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) return { error: 'Check this field.', field: 'email' };
  if (!e.firstName.trim() || chars(e.firstName.trim()) > 60) return { error: 'Check this field.', field: 'first_name' };
  if (!e.lastName.trim() || chars(e.lastName.trim()) > 60) return { error: 'Check this field.', field: 'last_name' };
  const ids = [...e.roles]; while (ids.length && !ids[ids.length - 1]) ids.pop();
  if (!ids.length || !ids[0]) return { error: 'Choose a primary role.', field: 'role' };
  if (ids.some((x) => !x)) return { error: 'Roles must be filled in order: primary, then secondary, then third.', field: 'role' };
  if (ids.length > 3) return { error: 'Choose at most 3 roles.', field: 'role' };
  if (new Set(ids).size !== ids.length) return { error: 'Each role can only be chosen once.', field: 'role' };
  if (ids.some((x) => !getRole(x)?.active)) return { error: 'Choose roles from the community list.', field: 'role' };
  if (!isCountryCode(e.country)) return { error: 'Choose a country from the list.', field: 'country' };
  if (chars(e.state.trim()) > 80) return { error: 'Check this field.', field: 'state' };
  if (!e.city.trim() || chars(e.city.trim()) > 80) return { error: 'Check this field.', field: 'city' };
  if (e.workLink.trim() && (e.workLink.trim().length > 300 || !URL_RE.test(e.workLink.trim()))) return { error: 'Check this field.', field: 'work_link' };
  if (e.whyJoining.some((w) => !WHY_JOINING.includes(w))) return { error: 'Check this field.', field: 'why_joining' };
  if (chars(e.pronouns.trim()) > 40) return { error: 'Pronouns can be at most 40 characters.', field: 'pronouns' };
  if (chars(e.bio.trim()) > 160) return { error: 'The bio can be at most 160 characters.', field: 'bio' };
  if (chars(e.placeLabel.trim()) > 200) return { error: 'The place can be at most 200 characters.', field: 'place_label' };
  // KC-008: the social profile (both or neither; https only) and the Other reason.
  const link = e.socialUrl.trim();
  if (e.socialPlatform || link) {
    if (!SOCIAL_PLATFORMS.includes(e.socialPlatform as SocialPlatform)) return { error: 'Check this field.', field: 'social_platform' };
    if (link.length > SOCIAL_URL_MAX || !SOCIAL_URL_RE.test(link)) return { error: 'Use a full https:// address.', field: 'social_url' };
  }
  if (chars(e.whyOther.trim()) > WHY_OTHER_MAX) return { error: 'Check this field.', field: 'why_other' };
  if (email !== c.email && cards.some((x) => x.id !== c.id && x.email === email)) return { error: 'Another card already uses that email.', field: 'email', code: 'email_taken_card' };
  return null;
}

/** signup_card_edit: the Super Admin edits a card (the preview keeps it in this browser). Never changes its status, sends nothing. */
export async function updateOnboardingSignup(viewer: Viewer, id: string, e: SignupCardEdit): Promise<CardEditResult> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do this.'] };
  const c = cards.find((x) => x.id === id);
  if (!c) return { ok: false, errors: ['That sign-up isn’t there any more.'] };
  if (c.status === 'joined') return { ok: false, errors: ['They have already joined, so this card can’t be edited. Their profile is theirs to edit now.'], code: 'card_joined' };
  const p = editProblem(c, e);
  if (p) return { ok: false, errors: [p.error], field: p.field, ...(p.code ? { code: p.code } : {}) };
  const labels = e.roles.filter(Boolean).map((x) => getRole(x)?.label ?? x);
  const email = e.email.trim().toLowerCase();
  if (email !== c.email) tokens.delete(id);
  Object.assign(c, { email, firstName: e.firstName.trim(), lastName: e.lastName.trim(), role: labels[0], country: englishCountryName(e.country),
    state: e.state.trim() || null, city: e.city.trim(), workLink: e.workLink.trim() || null, whyJoining: [...new Set(e.whyJoining)].sort(),
    bio: e.bio.trim() || null, pronouns: e.pronouns.trim() || null,
    social: e.socialPlatform && e.socialUrl.trim() ? { platform: e.socialPlatform, url: e.socialUrl.trim() } : null, whyOther: e.whyOther.trim() || null });
  c.edited = { role2: labels[1] ?? null, role3: labels[2] ?? null, placeLabel: e.placeLabel.trim() || null, editedAt: new Date().toISOString(), bio: c.bio ?? null, pronouns: c.pronouns ?? null };
  return { ok: true, value: null };
}

/** signup_card_edit: replace (a JPEG, base64, at most 300 KB) or remove (null) a card's photo. */
export async function updateOnboardingPhoto(viewer: Viewer, id: string, photo: string | null): Promise<CardEditResult> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do this.'] };
  const c = cards.find((x) => x.id === id);
  if (!c) return { ok: false, errors: ['That sign-up isn’t there any more.'] };
  if (c.status === 'joined') return { ok: false, errors: ['They have already joined, so this card can’t be edited. Their profile is theirs to edit now.'], code: 'card_joined' };
  if (photo === null) { photos.delete(id); c.hasPhoto = false; }
  else {
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(photo), (ch) => ch.charCodeAt(0)); } catch { return { ok: false, errors: ['The photo must be a JPEG.'], field: 'photo' }; }
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) return { ok: false, errors: ['The photo must be a JPEG.'], field: 'photo' };
    if (bytes.length > 300 * 1024) return { ok: false, errors: ['The photo can be at most 300 KB.'], field: 'photo' };
    photos.set(id, new Blob([bytes as BlobPart], { type: 'image/jpeg' }));
    c.hasPhoto = true;
  }
  c.edited = { ...(c.edited ?? { role2: null, role3: null, placeLabel: null, bio: c.bio ?? null, pronouns: c.pronouns ?? null }), editedAt: new Date().toISOString() };
  return { ok: true, value: null };
}

/** email_send_controls, in the preview: the emails that can go from the card (only the invite, email 1, has a sender here). */
const SENDABLE_HERE = new Set(['1']);
const batchDone = new Map<string, Set<string>>();
const wentOut = (c: OnboardingSignup, email: string) => Boolean(c.emails?.[email as '1']?.sent.length) || (email === '1' && Boolean(c.inviteSentAt));
const isUnsubscribed = (c: OnboardingSignup) => Object.values(c.emails ?? {}).some((e) => e?.unsubscribed || e?.complained);

/** email_send_controls: Send now / Resend from the card; nothing leaves the preview. */
export async function sendOnboardingEmail(viewer: Viewer, id: string, email: string): Promise<WriteResult<{ resent: boolean }>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do that.'] };
  if (!SENDABLE_HERE.has(email)) return { ok: false, errors: ['That email isn’t set up to send from here yet.'] };
  const c = cards.find((x) => x.id === id);
  if (!c) return { ok: false, errors: ['That sign-up isn’t there any more.'] };
  if (c.status === 'joined') return { ok: false, errors: ['They have already joined.'] };
  if (c.archivedAt) return { ok: false, errors: ['That card is archived. Unarchive it first.'] };
  if (isUnsubscribed(c)) return { ok: false, errors: ['This person unsubscribed, so no email goes to them.'] };
  const resent = wentOut(c, email);
  const r = await sendOnboardingInvite(viewer, id, false);
  return r.ok ? { ok: true, value: { resent } } : r;
}

/** email_send_controls: one step of a batch (five at a time, as the data service does); dryRun only counts. */
export async function batchSendOnboardingEmail(viewer: Viewer, req: { batchId: string; email: string; signupIds: string[]; includeSent: boolean; dryRun?: boolean }): Promise<WriteResult<EmailBatchStep>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do that.'] };
  if (!SENDABLE_HERE.has(req.email)) return { ok: false, errors: ['That email isn’t set up to send from here yet.'] };
  const done = batchDone.get(req.batchId) ?? new Set<string>();
  batchDone.set(req.batchId, done);
  const skipped = { unsubscribed: 0, alreadySent: 0, noEmail: 0, notEligible: 0 };
  const eligible: string[] = [];
  for (const id of [...new Set(req.signupIds)]) {
    if (done.has(id)) continue;
    const c = cards.find((x) => x.id === id);
    if (!c || c.status === 'joined' || c.archivedAt) { skipped.notEligible += 1; continue; }
    if (!c.email) { skipped.noEmail += 1; continue; }
    if (isUnsubscribed(c)) { skipped.unsubscribed += 1; continue; }
    if (!req.includeSent && wentOut(c, req.email)) { skipped.alreadySent += 1; continue; }
    eligible.push(id);
  }
  if (req.dryRun) return { ok: true, value: { toSend: eligible.length, done: true, stopped: null, remaining: eligible.length, sentNow: 0, failedNow: 0, sent: done.size, failed: 0, skipped } };
  let sentNow = 0;
  for (const id of eligible.slice(0, 5)) { done.add(id); if ((await sendOnboardingInvite(viewer, id, false)).ok) sentNow += 1; }
  const remaining = Math.max(0, eligible.length - Math.min(5, eligible.length));
  return { ok: true, value: { done: remaining === 0, stopped: null, remaining, sentNow, failedNow: 0, sent: done.size, failed: 0, skipped } };
}

/** The preview's wording versions (EMAILSEND-002), newest first; kept in memory, gone on reload, like the preview's sends. */
interface MockVersion extends WordingVersion { id: string; status: 'draft' | 'approved'; createdBy: string; approvedBy: string | null }
const mockVersions: MockVersion[] = [];
const mockLive = () => mockVersions.filter((v) => v.status === 'approved').sort((a, b) => String(b.approvedAt).localeCompare(String(a.approvedAt)) || b.version - a.version)[0] ?? null;
const notSuper = (viewer: Viewer) => viewer.member?.platformRole !== 'super_admin';

/** email_send_controls: the invite as this person would get it, in the live words (or the version asked for); links go nowhere. */
export async function onboardingEmailPreview(viewer: Viewer, id: string, email: string, version?: string): Promise<EmailPreview | null> {
  if (notSuper(viewer) || !SENDABLE_HERE.has(email)) return null;
  const c = cards.find((x) => x.id === id);
  if (!c) return null;
  const chosen = version === 'built-in' ? null : version ? mockVersions.find((v) => v.id === version) : mockLive();
  if (version && version !== 'built-in' && !chosen) return null;
  const w = fillWording(chosen ?? builtInWording(email), { firstName: c.firstName });
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const lines = (t: string) => esc(t).replace(/\n/g, '<br>');
  // The heading's *word* is drawn gold, as the branded layout does.
  const heading = esc(w.blocks.heading ?? '').replace(/\*([^*]+)\*/g, '<span style="color:#fcc01a">$1</span>');
  const b = w.blocks;
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#0b0b0d;color:#f2f1ee;font-family:Helvetica,Arial,sans-serif">
<div style="max-width:600px;margin:0 auto"><h1 style="font-family:Georgia,serif">${heading}</h1>
<p>${lines(b.greeting ?? '')}</p><p>${drawLinks(lines(b.body ?? ''), (words) => `<a href="#" aria-disabled="true" data-preview-inert="true" style="color:#fcc01a">${words}</a>`)}</p><p><a href="#" aria-disabled="true" data-preview-inert="true" style="display:inline-block;background:#fcc01a;color:#0b0b0d;padding:12px 20px;text-decoration:none">${esc(b.button ?? '')}</a></p>
<p style="font-size:12px;color:#8a8a8f">${lines(b.small ?? '')}</p>
<p style="font-size:12px;color:#8a8a8f">Indie Film Collective<br>Incorporated nonprofit · Federal 501(c)(3) recognition pending</p>
<p style="font-size:12px"><a href="#" aria-disabled="true" data-preview-inert="true" style="color:#fcc01a">Unsubscribe</a></p></div></body></html>`;
  return { subject: w.subject, html, text: `${b.greeting}\n\n${drawLinks(b.body ?? '')}\n\nJoin here: [link turned off in the preview]\n\n${b.small}`,
    wording: { id: chosen?.id ?? null, version: chosen?.version ?? 0 } };
}

/** The wording editor's view in the preview (the same shape as the data service's). */
export async function onboardingEmailWording(viewer: Viewer, email: string): Promise<WordingView | null> {
  if (notSuper(viewer) || !editableEmail(email)) return null;
  const live = mockLive();
  const newest = mockVersions[0];
  const draft = newest && newest.status === 'draft' && newest.version > (live?.version ?? 0) ? newest : null;
  return {
    email, fields: wordingFields(email), builtIn: builtInWording(email),
    live: live ?? { id: null, version: 0, ...builtInWording(email), approvedAt: null },
    draft,
    versions: mockVersions.map((v) => ({ id: v.id, version: v.version, status: v.status, live: v.id === live?.id, restoredFrom: v.restoredFrom ?? null,
      createdBy: v.createdBy, createdAt: v.createdAt ?? '', approvedBy: v.approvedBy, approvedAt: v.approvedAt ?? null })),
  };
}

function addMockVersion(viewer: Viewer, w: Wording, restoredFrom: number | null): MockVersion {
  const v: MockVersion = { id: crypto.randomUUID(), version: (mockVersions[0]?.version ?? 0) + 1, subject: w.subject.trim(), blocks: { ...w.blocks },
    status: 'draft', createdBy: viewer.member?.displayName ?? 'You', createdAt: new Date().toISOString(), approvedBy: null, approvedAt: null, restoredFrom };
  mockVersions.unshift(v);
  return v;
}

/** Save as a new draft (checked the same way as the data service). */
export async function saveOnboardingEmailWording(viewer: Viewer, email: string, w: Wording): Promise<WriteResult<WordingVersion>> {
  if (notSuper(viewer)) return { ok: false, errors: ['Only the Super Admin can do this.'] };
  if (!editableEmail(email)) return { ok: false, errors: ['That email’s words can’t be changed here.'] };
  if (validateWording(email, w).length) return { ok: false, errors: ['Some of the words can’t be saved. Fix the marked parts.'] };
  return { ok: true, value: addMockVersion(viewer, w, null) };
}

/** "Approve and use" in the preview. */
export async function approveOnboardingEmailWording(viewer: Viewer, _email: string, versionId: string): Promise<WriteResult<null>> {
  if (notSuper(viewer)) return { ok: false, errors: ['Only the Super Admin can do this.'] };
  const v = mockVersions.find((x) => x.id === versionId);
  if (!v) return { ok: false, errors: ['That version can’t be found.'] };
  if (v.status !== 'draft') return { ok: false, errors: ['That version was already approved. Restore it to use it again.'] };
  v.status = 'approved'; v.approvedBy = viewer.member?.displayName ?? 'You'; v.approvedAt = new Date().toISOString();
  return { ok: true, value: null };
}

/** An older version, or the built-in words, as a new draft. */
export async function restoreOnboardingEmailWording(viewer: Viewer, email: string, versionId: string): Promise<WriteResult<WordingVersion>> {
  if (notSuper(viewer)) return { ok: false, errors: ['Only the Super Admin can do this.'] };
  if (!editableEmail(email)) return { ok: false, errors: ['That email’s words can’t be changed here.'] };
  const from = versionId === 'built-in' ? { version: 0, ...builtInWording(email) } : mockVersions.find((x) => x.id === versionId);
  if (!from) return { ok: false, errors: ['That version can’t be found.'] };
  return { ok: true, value: addMockVersion(viewer, from, from.version) };
}


/**
 * email_insights in the preview: a card's invite counts as one kept copy when it went out (recorded, or reported by
 * Brevo), drawn in the live words with every link off. The data service keeps the words each send really used.
 */
export async function onboardingSentCopy(viewer: Viewer, id: string, email: string, copyId?: string): Promise<SentCopyView | null> {
  if (notSuper(viewer) || email !== '1') return null;
  const c = cards.find((x) => x.id === id);
  if (!c) return null;
  const at = c.emails?.['1']?.sent[0] ?? c.inviteSentAt ?? null;
  if (!at) return { copies: [], copy: null };
  const live = mockLive();
  const copies = [{ id: `copy-${id}`, sentAt: at, wordingVersion: live?.version ?? 0 }];
  if (copyId && copyId !== copies[0]!.id) return null;
  const p = await onboardingEmailPreview(viewer, id, '1');
  return { copies, copy: p ? { ...copies[0]!, subject: p.subject, html: p.html, text: p.text.replace('[link turned off in the preview]', '[link turned off in the copy]') } : null };
}
