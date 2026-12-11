/** The member score on the real backend: public.my_member_score() answers for the signed-in member only. */
import { supabase } from '../api/supabaseClient';
import type * as Mock from './mockMemberScore';
import { SCORE_PARTS, type MemberScore, type ScorePart } from './types';

const KNOWN = new Set<string>(SCORE_PARTS.map((p) => p.key));

export const getMyMemberScore: typeof Mock.getMyMemberScore = async (claimed) => {
  if (!claimed.member) return null;
  const { data, error } = await supabase().rpc('my_member_score');
  if (error || !data) return null;
  const raw = data as { score: number; parts: ScorePart[] };
  return { score: raw.score, parts: raw.parts.filter((p) => KNOWN.has(p.key)) } satisfies MemberScore;
};
