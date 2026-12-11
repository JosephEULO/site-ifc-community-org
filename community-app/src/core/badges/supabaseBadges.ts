/** Badges on the real backend (file 68): the database awards them, answers for the signed-in member, and keeps pins. */
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { isBadgeId, type MyBadge, type PinnedBadge } from './types';

export function resetDemoBadges() { /* nothing to reset on the live site */ }

export async function getMyBadges(claimed: Viewer): Promise<MyBadge[] | null> {
  if (!claimed.member) return null;
  const { data, error } = await supabase().rpc('my_badges');
  if (error || !data) return null;
  return (data as MyBadge[]).filter((b) => isBadgeId(b.id));
}

export async function pinMyBadge(_claimed: Viewer, id: string, pin: boolean): Promise<WriteResult<null>> {
  const { data, error } = await supabase().rpc('pin_my_badge', { badge: id, pin });
  return error || data !== true ? { ok: false, errors: ['That badge couldn’t be changed. Try again.'] } : { ok: true, value: null };
}

export async function getPinnedBadges(memberId: string): Promise<PinnedBadge[]> {
  const { data, error } = await supabase().rpc('member_pinned_badges', { member: memberId });
  return error || !data ? [] : (data as PinnedBadge[]).filter((b) => isBadgeId(b.id));
}
