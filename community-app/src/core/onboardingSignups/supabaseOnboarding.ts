/** The live backend for onboarding sign-ups (file 67): the database decides who may read and invite. */
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import type { BulkInviteResult, CardEditResult, EmailBatchStep, EmailPreview, InvitePreview, OnboardingSignup, SignupCardEdit, SignupStatus, WhyJoining } from './types';
import type { Wording, WordingVersion, WordingView } from './wording';
import type { SentCopyView } from './types';

interface Row {
  id: string; email: string; first_name: string; last_name: string; role: string; role_other: string | null; country: string;
  state: string | null; city: string; work_link: string | null; why_joining: string[]; status: SignupStatus; invited_at: string | null;
  invite_count: number; joined_at: string | null; created_at: string;
}
const COLUMNS = 'id, email, first_name, last_name, role, role_other, country, state, city, work_link, why_joining, status, invited_at, invite_count, joined_at, created_at';
const toSignup = (r: Row): OnboardingSignup => ({
  id: r.id, email: r.email, firstName: r.first_name, lastName: r.last_name, role: r.role, roleOther: r.role_other, country: r.country,
  state: r.state, city: r.city, workLink: r.work_link, whyJoining: (r.why_joining ?? []) as WhyJoining[], status: r.status,
  invitedAt: r.invited_at, inviteCount: r.invite_count, joinedAt: r.joined_at, createdAt: r.created_at,
});

export function resetDemoOnboarding() { /* nothing to reset on the live site */ }

export async function listOnboardingSignups(_claimed: Viewer): Promise<OnboardingSignup[] | null> {
  const { data, error } = await supabase().from('onboarding_signups').select(COLUMNS).order('created_at', { ascending: false }).limit(500);
  return error ? null : (data as unknown as Row[]).map(toSignup);
}

/** The card's join link (the same one the invite email carries). */
export async function onboardingInviteLink(_claimed: Viewer, id: string, origin: string): Promise<WriteResult<string>> {
  const { data, error } = await supabase().rpc('onboarding_invite_link', { signup: id, fresh: false });
  const token = (data as { token?: string } | null)?.token;
  if (error || !token) return { ok: false, errors: [error?.message || 'The link couldn’t be made.'] };
  return { ok: true, value: `${origin}/join?invite=${token}` };
}

export async function sendOnboardingInvite(_claimed: Viewer, id: string, again: boolean): Promise<WriteResult<null>> {
  const { error } = await supabase().functions.invoke('onboarding-invite', { body: { signupId: id, fresh: again } });
  if (!error) return { ok: true, value: null };
  let message = 'The invite couldn’t be sent. Try again, or copy the invite link.';
  try { const body = await (error as { context?: Response })?.context?.json(); if (body?.error) message = body.error; } catch { /* keep the plain message */ }
  return { ok: false, errors: [message] };
}

/** Removes a card for good; the database lets only the Super Admin do it. */
export async function removeOnboardingSignup(_claimed: Viewer, id: string): Promise<WriteResult<null>> {
  const { error } = await supabase().rpc('remove_onboarding_signup', { signup: id });
  return error ? { ok: false, errors: [error.message || 'The sign-up couldn’t be removed.'] } : { ok: true, value: null };
}

export async function onboardingInvitePreview(token: string): Promise<InvitePreview | null> {
  const { data, error } = await supabase().rpc('onboarding_invite_preview', { token });
  return error || !data ? null : (data as InvitePreview);
}

/** After joining through an invite link: that card fills the empty parts of the profile. True when it was used. */
export async function claimMyOnboardingSignup(_claimed: Viewer, invite: string): Promise<boolean> {
  const { data, error } = await supabase().rpc('claim_my_onboarding_signup', { invite });
  return !error && data === true;
}

/** A card's photo (front_door_v2): only the Cloudflare data service has them. */
export async function onboardingCardPhoto(_claimed: Viewer, _id: string): Promise<Blob | null> { return null; }

/** admin_card_v2's actions run on the Cloudflare data service only; the Supabase backend refuses them plainly. */
const NOT_HERE = 'This works on the Cloudflare data service only.';
export async function archiveOnboardingSignup(_viewer: Viewer, _id: string, _archived: boolean): Promise<WriteResult<null>> { return { ok: false, errors: [NOT_HERE] }; }
export async function resendOnboardingEmail(_viewer: Viewer, _id: string, _email: string): Promise<WriteResult<null>> { return { ok: false, errors: [NOT_HERE] }; }
export async function bulkInviteOnboarding(_viewer: Viewer, _ids: string[]): Promise<WriteResult<BulkInviteResult>> { return { ok: false, errors: [NOT_HERE] }; }
/** signup_card_edit runs on the Cloudflare data service only. */
export async function updateOnboardingSignup(_viewer: Viewer, _id: string, _edit: SignupCardEdit): Promise<CardEditResult> { return { ok: false, errors: [NOT_HERE] }; }
export async function updateOnboardingPhoto(_viewer: Viewer, _id: string, _photo: string | null): Promise<CardEditResult> { return { ok: false, errors: [NOT_HERE] }; }
export async function sendOnboardingEmail(_viewer: Viewer, _id: string, _email: string): Promise<WriteResult<{ resent: boolean }>> { return { ok: false, errors: [NOT_HERE] }; }
export async function batchSendOnboardingEmail(_viewer: Viewer, _req: { batchId: string; email: string; signupIds: string[]; includeSent: boolean; dryRun?: boolean }): Promise<WriteResult<EmailBatchStep>> { return { ok: false, errors: [NOT_HERE] }; }
export async function onboardingEmailPreview(_viewer: Viewer, _id: string, _email: string, _version?: string): Promise<EmailPreview | null> { return null; }
export async function onboardingEmailWording(_viewer: Viewer, _email: string): Promise<WordingView | null> { return null; }
export async function saveOnboardingEmailWording(_viewer: Viewer, _email: string, _w: Wording): Promise<WriteResult<WordingVersion>> { return { ok: false, errors: [NOT_HERE] }; }
export async function approveOnboardingEmailWording(_viewer: Viewer, _email: string, _versionId: string): Promise<WriteResult<null>> { return { ok: false, errors: [NOT_HERE] }; }
export async function restoreOnboardingEmailWording(_viewer: Viewer, _email: string, _versionId: string): Promise<WriteResult<WordingVersion>> { return { ok: false, errors: [NOT_HERE] }; }
export async function onboardingSentCopy(_viewer: Viewer, _id: string, _email: string, _copyId?: string): Promise<SentCopyView | null> { return null; }
