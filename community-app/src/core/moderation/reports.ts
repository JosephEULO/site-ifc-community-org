/**
 * Reasons for reporting a post or comment (milestone 3). The database keeps the same list
 * (supabase/migrations/20261112101300_reports.sql); keep the two the same. The labels here are the English names
 * (screens word them from moderation.json); reportReasonLabel() and the messages below follow the language on screen.
 */
import { t } from '@/core/i18n';

export const REPORT_REASONS = [
  { id: 'spam', label: 'Spam or scam', hint: 'Ads, fake offers, or the same thing posted over and over.' },
  { id: 'harassment', label: 'Harassment or bullying', hint: 'Attacks, insults or pile-ons aimed at someone.' },
  { id: 'hate', label: 'Hate or discrimination', hint: 'Against people for who they are.' },
  { id: 'sexual', label: 'Sexual content', hint: 'Nudity or sexual material that does not belong here.' },
  { id: 'violence', label: 'Violence or threats', hint: 'Threatening or encouraging harm.' },
  { id: 'privacy', label: 'Private information', hint: 'Someone’s address, phone number or likeness shared without their permission.' },
  { id: 'copyright', label: 'Someone else’s work without permission', hint: 'Footage, music or writing used without credit or permission.' },
  { id: 'other', label: 'Something else', hint: 'Tell the moderators what is wrong.' },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]['id'];

export const MAX_REPORT_NOTE = 500;

export function reportReasonLabel(id: string): string {
  return t(`core:Moderation.reasons.${REPORT_REASONS.some((r) => r.id === id) ? id : 'other'}`);
}

/** What a report needs before it can be sent, in plain words. */
export function reportProblems(reason: string | null | undefined, note: string): string[] {
  const problems: string[] = [];
  if (!reason || !REPORT_REASONS.some((r) => r.id === reason)) problems.push(t('core:Moderation.pickReason'));
  if (note.trim().length > MAX_REPORT_NOTE) problems.push(t('core:Moderation.noteLong', { max: MAX_REPORT_NOTE }));
  if (reason === 'other' && !note.trim()) problems.push(t('core:Moderation.sayWhat'));
  return problems;
}

/** Invite link limits (plan, section 2b): 14 days and 25 uses by default; at most 90 days and 1000 uses. */
export const INVITE_DEFAULT_DAYS = 14;
export const INVITE_MAX_DAYS = 90;
export const INVITE_DEFAULT_USES = 25;
export const INVITE_MAX_USES = 1000;

export function inviteProblems(days: number, maxUses: number): string[] {
  const problems: string[] = [];
  if (!Number.isInteger(days) || days < 1 || days > INVITE_MAX_DAYS) problems.push(t('core:Moderation.inviteDays', { max: INVITE_MAX_DAYS }));
  if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > INVITE_MAX_USES) problems.push(t('core:Moderation.inviteUses', { max: INVITE_MAX_USES }));
  return problems;
}

/** The plain-English message for a link that no longer works. */
export const INVITE_STATUS_MESSAGE: Record<'expired' | 'used_up' | 'revoked' | 'invalid', string> = {
  get expired() { return t('core:Moderation.invite.expired'); },
  get used_up() { return t('core:Moderation.invite.usedUp'); },
  get revoked() { return t('core:Moderation.invite.revoked'); },
  get invalid() { return t('core:Moderation.invite.invalid'); },
};
