/**
 * Onboarding sign-ups (file 67) on the Cloudflare data service (VITE_BACKEND=cloudflare). The data service follows
 * 20261117900000_onboarding_signups.sql and the onboarding-invite function and decides who may read, invite and remove;
 * these only shape its answers the way supabaseOnboarding.ts shapes the Supabase rows, so Admin, Members, Onboarding and
 * the join page get the same objects.
 */
import { call, completeHandoff, dataUrl, sessionToken, viewAsHeaders } from '../api/cloudflareClient';
import type * as Mock from './mockOnboarding';
import { still, type PictureJson } from '../api/supabaseApi';
import type { BulkInviteResult, CardSource, SocialPlatform, EmailBatchStep, EmailPreview, Consent, InvitePreview, OnboardingSignup, PolicyRead, SignupStatus, WhyJoining } from './types';
import type { WordingVersion, WordingView } from './wording';
import type { SentCopyView } from './types';

interface Row {
  id: string; email: string; first_name: string; last_name: string; role: string; role_other: string | null; country: string;
  state: string | null; city: string; work_link: string | null; why_joining: string[]; status: SignupStatus; invited_at: string | null;
  invite_count: number; joined_at: string | null; created_at: string;
  /** Sent only while front_door_v2 is on. */
  bio?: string | null; pronouns?: string | null; has_photo?: boolean;
  emails?: OnboardingSignup['emails'];
  member?: { id: string; handle: string; display_name: string; avatar: PictureJson | null } | null;
  website?: {
    consent: Consent | null; consent_at: string | null; country_name: string | null; region_code: string | null; place_label: string | null;
    roles: string[]; policies: PolicyRead[];
  } | null;
  /** Sent only while admin_card_v2 is on. */
  archived_at?: string | null;
  referral?: { status: 'referred'; profile: { id: string; handle: string; display_name: string; avatar: PictureJson | null } } | { status: 'unrecognised' } | null;
  source?: CardSource | null;
  /** Sent only while signup_card_edit is on. */
  edited?: { role_2: string | null; role_3: string | null; place_label: string | null; edited_at: string | null; bio: string | null; pronouns: string | null };
  invite_sent_at?: string | null;
  /** KC-008: once migration 0093 is applied. */
  social?: { platform: string; url: string } | null;
  why_other?: string | null;
  /** Sent only while approve_after_signup is on. */
  approval?: 'waiting' | 'approved' | null;
}
/** The same shaping as supabaseOnboarding.ts's toSignup (the data service also sends columns the screens never see). */
const toSignup = (r: Row): OnboardingSignup => ({
  id: r.id, email: r.email, firstName: r.first_name, lastName: r.last_name, role: r.role, roleOther: r.role_other, country: r.country,
  state: r.state, city: r.city, workLink: r.work_link, whyJoining: (r.why_joining ?? []) as WhyJoining[], status: r.status,
  invitedAt: r.invited_at, inviteCount: r.invite_count, joinedAt: r.joined_at, createdAt: r.created_at,
  ...('has_photo' in r ? { bio: r.bio ?? null, pronouns: r.pronouns ?? null, hasPhoto: r.has_photo === true } : {}),
  ...('member' in r ? { member: r.member ? { id: r.member.id, handle: r.member.handle, displayName: r.member.display_name, avatar: still(r.member.avatar, r.member.display_name) } : null } : {}),
  ...('emails' in r ? { emails: r.emails ?? {} } : {}),
  ...('website' in r ? { website: r.website ? {
    consent: r.website.consent, consentAt: r.website.consent_at, countryName: r.website.country_name, regionCode: r.website.region_code,
    placeLabel: r.website.place_label, roles: r.website.roles ?? [], policies: r.website.policies ?? [],
  } : null } : {}),
  ...('archived_at' in r ? { archivedAt: r.archived_at ?? null } : {}),
  ...('referral' in r ? { referral: !r.referral ? null : r.referral.status === 'referred'
    ? { status: 'referred' as const, profile: { id: r.referral.profile.id, handle: r.referral.profile.handle, displayName: r.referral.profile.display_name, avatar: still(r.referral.profile.avatar, r.referral.profile.display_name) } }
    : { status: 'unrecognised' as const } } : {}),
  ...('source' in r ? { source: r.source ?? null } : {}),
  ...(r.edited ? { edited: { role2: r.edited.role_2 ?? null, role3: r.edited.role_3 ?? null, placeLabel: r.edited.place_label ?? null,
    editedAt: r.edited.edited_at ?? null, bio: r.edited.bio ?? null, pronouns: r.edited.pronouns ?? null } } : {}),
  ...('invite_sent_at' in r ? { inviteSentAt: r.invite_sent_at ?? null } : {}),
  ...('social' in r ? { social: r.social ? { platform: r.social.platform as SocialPlatform, url: r.social.url } : null } : {}),
  ...('why_other' in r ? { whyOther: r.why_other ?? null } : {}),
  ...('approval' in r ? { approval: r.approval ?? null } : {}),
});

export const resetDemoOnboarding: typeof Mock.resetDemoOnboarding = () => { /* nothing to reset on the live site */ };

/** GET /admin/onboarding: the newest cards first. Like the database's row rule, someone other than the Super Admin sees none. */
export const listOnboardingSignups: typeof Mock.listOnboardingSignups = async () => {
  const r = await call<{ cards: Row[] }>('/admin/onboarding');
  if (r.ok) return (r.value?.cards ?? []).map(toSignup);
  return r.error.status === 403 ? [] : null;
};

/** The card's join link (the same one the invite email carries), from POST /admin/onboarding/link (onboarding_invite_link). */
export const onboardingInviteLink: typeof Mock.onboardingInviteLink = async (_claimed, id, origin) => {
  const r = await call<{ token?: string }>('/admin/onboarding/link', { body: { signup: id, fresh: false } });
  const token = r.ok ? r.value?.token : undefined;
  if (!token) return { ok: false, errors: [(!r.ok && r.error.errors[0]) || 'The link couldn’t be made.'] };
  return { ok: true, value: `${origin}/join?invite=${token}` };
};

/** The onboarding-invite function (POST /admin/onboarding/invite); its own words come back as { error }. */
export const sendOnboardingInvite: typeof Mock.sendOnboardingInvite = async (_claimed, id, again) => {
  const r = await call('/admin/onboarding/invite', { body: { signupId: id, fresh: again } });
  if (r.ok) return { ok: true, value: null };
  // The function answers with a sentence; a bare code (offline, server_error, ...) gets the plain message instead.
  const words = r.error.error;
  return { ok: false, errors: [words && !/^[a-z_]+$/.test(words) ? words : 'The invite couldn’t be sent. Try again, or copy the invite link.'] };
};

/** approve_after_signup: the OK on a finished sign-up (POST /admin/onboarding/approve); emailed says whether their join link went out. */
export const approveOnboardingSignup: typeof Mock.approveOnboardingSignup = async (_claimed, id) => {
  const r = await call<{ emailed?: boolean }>('/admin/onboarding/approve', { body: { signupId: id } });
  return r.ok ? { ok: true, value: { emailed: r.value?.emailed === true } } : { ok: false, errors: words(r, 'They couldn’t be approved. Try again in a minute.') };
};

/** Removes a card for good (remove_onboarding_signup); the data service lets only the Super Admin do it. */
export const removeOnboardingSignup: typeof Mock.removeOnboardingSignup = async (_claimed, id) => {
  const r = await call<boolean>('/admin/onboarding/remove', { body: { signup: id } });
  return r.ok ? { ok: true, value: null } : { ok: false, errors: [r.error.errors[0] || 'The sign-up couldn’t be removed.'] };
};

/** What the join page fills in from an invite link (onboarding_invite_preview); null when the link isn't live. */
export const onboardingInvitePreview: typeof Mock.onboardingInvitePreview = async (token) => {
  const r = await call<InvitePreview | null>('/onboarding/invite-preview', { body: { token } });
  return r.ok && r.value ? r.value : null;
};

/** After joining through an invite link: that card fills the empty parts of the profile (claim_my_onboarding_signup). Never rejects. */
export const claimMyOnboardingSignup: typeof Mock.claimMyOnboardingSignup = async (_claimed, invite) => {
  try {
    const r = await call<boolean>('/onboarding/claim', { body: { invite } });
    return r.ok && r.value === true;
  } catch {
    return false;
  }
};

/**
 * A card's photo (front_door_v2), from GET /admin/onboarding/:id/photo with the Super Admin's sign-in. The photo is
 * private and never cached, so it comes as a blob for an object URL rather than as an address. null when there is none.
 */
export const onboardingCardPhoto: typeof Mock.onboardingCardPhoto = async (_claimed, id) => {
  await completeHandoff();
  const token = sessionToken();
  if (!token) return null;
  try {
    const path = `/admin/onboarding/${encodeURIComponent(id)}/photo`;
    const res = await fetch(`${dataUrl()}${path}`, { headers: { ...viewAsHeaders(path), Authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('image/')) return null;
    return await res.blob();
  } catch {
    return null;
  }
};

/** The data service's own sentence, or the plain message for a bare code. */
const words = (r: { ok: false; error: { error?: string; errors: string[] } }, plain: string) => {
  const w = r.error.errors[0] || r.error.error;
  return [w && !/^[a-z_]+$/.test(w) ? w : plain];
};

/** admin_card_v2: archive or unarchive a card (POST /admin/onboarding/archive, Super Admin only, audited). */
export const archiveOnboardingSignup: typeof Mock.archiveOnboardingSignup = async (_claimed, id, archived) => {
  const r = await call('/admin/onboarding/archive', { body: { signupId: id, archived } });
  return r.ok ? { ok: true, value: null } : { ok: false, errors: words(r, 'The card couldn’t be archived.') };
};

/** admin_card_v2: send one onboarding email again (POST /admin/onboarding/resend); only emails with a sender. */
export const resendOnboardingEmail: typeof Mock.resendOnboardingEmail = async (_claimed, id, email) => {
  const r = await call('/admin/onboarding/resend', { body: { signupId: id, email } });
  return r.ok ? { ok: true, value: null } : { ok: false, errors: words(r, 'The email couldn’t be resent. Try again in a few minutes.') };
};

/** admin_card_v2: invite many cards at once (POST /admin/onboarding/bulk-invite, at most 20). */
export const bulkInviteOnboarding: typeof Mock.bulkInviteOnboarding = async (_claimed, ids) => {
  const r = await call<BulkInviteResult>('/admin/onboarding/bulk-invite', { body: { signupIds: ids } });
  if (r.ok && r.value) return { ok: true, value: { sent: r.value.sent ?? [], failed: r.value.failed ?? [], skipped: r.value.skipped ?? [] } };
  return { ok: false, errors: r.ok ? ['The invites couldn’t be sent.'] : words(r, 'The invites couldn’t be sent.') };
};

/** signup_card_edit: save the Super Admin's edit of a card (POST /admin/onboarding/edit). Never changes its status, sends nothing. */
export const updateOnboardingSignup: typeof Mock.updateOnboardingSignup = async (_claimed, id, e) => {
  const r = await call('/admin/onboarding/edit', { body: { signupId: id, card: { email: e.email, first_name: e.firstName, last_name: e.lastName,
    pronouns: e.pronouns, roles: e.roles, country: e.country, state: e.state, city: e.city, place_label: e.placeLabel, work_link: e.workLink,
    why_joining: e.whyJoining, bio: e.bio, social_platform: e.socialPlatform, social_url: e.socialUrl, why_other: e.whyOther } } });
  if (r.ok) return { ok: true, value: null };
  return { ok: false, errors: words(r, 'The card couldn’t be saved.'), ...(r.error.field ? { field: r.error.field } : {}), ...(r.error.code ? { code: r.error.code } : {}) };
};

/** signup_card_edit: replace the card's photo with a JPEG (base64, at most 300 KB) or remove it (null). */
export const updateOnboardingPhoto: typeof Mock.updateOnboardingPhoto = async (_claimed, id, photo) => {
  const r = await call('/admin/onboarding/edit-photo', { body: { signupId: id, photo } });
  if (r.ok) return { ok: true, value: null };
  return { ok: false, errors: words(r, 'The photo couldn’t be saved.'), ...(r.error.code ? { code: r.error.code } : {}) };
};

/** email_send_controls: send (or resend) one onboarding email from the card (POST /admin/onboarding/email/send). */
export const sendOnboardingEmail: typeof Mock.sendOnboardingEmail = async (_claimed, id, email) => {
  const r = await call<{ resent?: boolean }>('/admin/onboarding/email/send', { body: { signupId: id, email } });
  return r.ok ? { ok: true, value: { resent: r.value?.resent === true } } : { ok: false, errors: words(r, 'The email couldn’t be sent. Try again in a few minutes.') };
};

/** email_send_controls: one step of a batch (POST /admin/onboarding/email/batch); dryRun only counts. */
export const batchSendOnboardingEmail: typeof Mock.batchSendOnboardingEmail = async (_claimed, req) => {
  const r = await call<Partial<EmailBatchStep>>('/admin/onboarding/email/batch', { body: req });
  if (!r.ok) return { ok: false, errors: words(r, 'The batch couldn’t be sent. Try again in a few minutes.') };
  const v = r.value ?? {};
  const skipped = { unsubscribed: 0, alreadySent: 0, noEmail: 0, notEligible: 0, ...(v.skipped ?? {}) };
  return { ok: true, value: { toSend: v.toSend, done: v.done ?? req.dryRun === true, stopped: v.stopped ?? null, remaining: v.remaining ?? 0,
    sentNow: v.sentNow ?? 0, failedNow: v.failedNow ?? 0, sent: v.sent ?? 0, failed: v.failed ?? 0, skipped } };
};

/** email_send_controls: the exact email for this person, links turned off (GET /admin/onboarding/email/preview). */
export const onboardingEmailPreview: typeof Mock.onboardingEmailPreview = async (_claimed, id, email, version) => {
  const v = version ? `&version=${encodeURIComponent(version)}` : '';
  const r = await call<Partial<EmailPreview>>(`/admin/onboarding/email/preview?signupId=${encodeURIComponent(id)}&email=${encodeURIComponent(email)}${v}`);
  if (!r.ok || typeof r.value?.html !== 'string') return null;
  return { subject: String(r.value.subject ?? ''), html: r.value.html, text: String(r.value.text ?? ''),
    wording: { id: r.value.wording?.id ?? null, version: Number(r.value.wording?.version ?? 0) } };
};

/** The wording editor (EMAILSEND-002): the built-in, live and draft words and every version (GET /admin/onboarding/email/wording). */
export const onboardingEmailWording: typeof Mock.onboardingEmailWording = async (_claimed, email) => {
  const r = await call<Partial<WordingView>>(`/admin/onboarding/email/wording?email=${encodeURIComponent(email)}`);
  if (!r.ok || !r.value?.live || !Array.isArray(r.value.fields)) return null;
  const v = r.value;
  return { email, fields: v.fields ?? [], builtIn: v.builtIn ?? { subject: '', blocks: {} }, live: v.live as WordingVersion, draft: (v.draft as WordingVersion | null) ?? null, versions: v.versions ?? [] };
};
/** Save the words as a new DRAFT (nothing changes in sends until it is approved). */
export const saveOnboardingEmailWording: typeof Mock.saveOnboardingEmailWording = async (_claimed, email, w) => {
  const r = await call<{ version?: WordingVersion }>('/admin/onboarding/email/wording', { body: { email, subject: w.subject, blocks: w.blocks } });
  return r.ok && r.value?.version ? { ok: true, value: r.value.version } : { ok: false, errors: r.ok ? ['The draft couldn’t be saved. Try again.'] : words(r, 'The draft couldn’t be saved. Try again.') };
};
/** "Approve and use": from now on every send of this email uses that version. */
export const approveOnboardingEmailWording: typeof Mock.approveOnboardingEmailWording = async (_claimed, email, versionId) => {
  const r = await call('/admin/onboarding/email/wording/approve', { body: { email, versionId } });
  return r.ok ? { ok: true, value: null } : { ok: false, errors: words(r, 'The words couldn’t be approved. Try again.') };
};
/** An older version (or 'built-in') copied into a new draft. */
export const restoreOnboardingEmailWording: typeof Mock.restoreOnboardingEmailWording = async (_claimed, email, versionId) => {
  const r = await call<{ version?: WordingVersion }>('/admin/onboarding/email/wording/restore', { body: { email, versionId } });
  return r.ok && r.value?.version ? { ok: true, value: r.value.version } : { ok: false, errors: r.ok ? ['That version couldn’t be restored. Try again.'] : words(r, 'That version couldn’t be restored. Try again.') };
};

/** email_insights: a card's kept copies of one email and the one asked for (GET /admin/onboarding/email/sent-copy). */
export const onboardingSentCopy: typeof Mock.onboardingSentCopy = async (_claimed, id, email, copyId) => {
  const c = copyId ? `&copyId=${encodeURIComponent(copyId)}` : '';
  const r = await call<Partial<SentCopyView>>(`/admin/onboarding/email/sent-copy?signupId=${encodeURIComponent(id)}&email=${encodeURIComponent(email)}${c}`);
  if (!r.ok || !Array.isArray(r.value?.copies)) return null;
  return { copies: r.value.copies, copy: r.value.copy ?? null };
};
