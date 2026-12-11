/**
 * The member score (SparkScore) on the Cloudflare data service (pieces 9 and 10 of App-Switch-Map.md): GET /member-score
 * answers for the signed-in member only, by the rules of supabase/migrations/20261117800000_member_score.sql.
 */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockMemberScore';
import { SCORE_PARTS, type MemberScore, type ScorePart } from './types';

const KNOWN = new Set<string>(SCORE_PARTS.map((p) => p.key));

export const getMyMemberScore: typeof Mock.getMyMemberScore = async (claimed) => {
  if (!claimed.member) return null;
  const r = await call<{ score: number; parts: ScorePart[] } | null>('/member-score');
  if (!r.ok || !r.value) return null;
  return { score: r.value.score, parts: r.value.parts.filter((p) => KNOWN.has(p.key)) } satisfies MemberScore;
};
