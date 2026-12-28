/**
 * A member's private activity score (Joey, Nov 17: "Make the buzz score viewable just for that member to see no one
 * else"). Only the member sees their own; the database works it out for whoever asks and no one else
 * (supabase/migrations/20261117800000_member_score.sql). No rankings anywhere.
 */

/**
 * The score's name on screen (Joey, Nov 17: "SparkScore"; it was Buzz Score). It is a name, so it stays the same in
 * every language. This is the one place to change it; every sentence that names it takes it from here, and a language
 * can still give it its own form under memberScore:name. The code and the database keep calling it member_score.
 */
export const MEMBER_SCORE_NAME = 'SparkScore';

/** The parts of the score, in the order the card lists them, with what each is worth and how many count. */
export const SCORE_PARTS = [
  { key: 'photo', each: 3, cap: 1 },
  { key: 'bio', each: 3, cap: 1 },
  { key: 'role', each: 2, cap: 1 },
  { key: 'place', each: 2, cap: 1 },
  { key: 'posts', each: 2, cap: 5 },
  { key: 'answered', each: 3, cap: 5 },
  { key: 'comments', each: 1, cap: 10 },
  { key: 'connections', each: 1, cap: 10 },
  { key: 'projects_started', each: 5, cap: 2 },
  { key: 'projects_joined', each: 5, cap: 2 },
  { key: 'challenge_entries', each: 5, cap: 2 },
  { key: 'challenge_votes', each: 1, cap: 5 },
  { key: 'events', each: 2, cap: 5 },
  // Check-ins (Joey, Nov 30: "a new spark score category for check ins"): in-person events checked in to with the
  // Engagement Tracker, only while its switch is on.
  { key: 'check_ins', each: 3, cap: 5 },
] as const;
export type ScorePartKey = (typeof SCORE_PARTS)[number]['key'];

export interface ScorePart { key: ScorePartKey; count: number; points: number; max: number }
export interface MemberScore {
  /** 0 to 100. */
  score: number;
  parts: ScorePart[];
}

/** The card groups the parts so the breakdown stays short. */
export const SCORE_GROUPS: { id: string; parts: ScorePartKey[] }[] = [
  { id: 'profile', parts: ['photo', 'bio', 'role', 'place'] },
  { id: 'posts', parts: ['posts', 'answered'] },
  { id: 'comments', parts: ['comments'] },
  { id: 'connections', parts: ['connections'] },
  { id: 'projects', parts: ['projects_started', 'projects_joined'] },
  { id: 'challenges', parts: ['challenge_entries', 'challenge_votes'] },
  { id: 'events', parts: ['events'] },
  { id: 'check_ins', parts: ['check_ins'] },
];

/**
 * Points for each part from its count, with its cap. Parts whose feature is switched off are left out, and the score is
 * the points out of what's left, scaled to 100 (as the database does).
 */
export function scoreFromCounts(counts: Partial<Record<ScorePartKey, number>>, off: ReadonlySet<ScorePartKey> = new Set()): MemberScore {
  const parts = SCORE_PARTS.filter((p) => !off.has(p.key)).map((p) => {
    const count = Math.max(0, counts[p.key] ?? 0);
    return { key: p.key, count, points: Math.min(count, p.cap) * p.each, max: p.cap * p.each };
  });
  const total = parts.reduce((n, p) => n + p.points, 0);
  const available = parts.reduce((n, p) => n + p.max, 0);
  return { score: available ? Math.round((total * 100) / available) : 0, parts };
}

/** The two parts with the most room left, cheapest to grow first: what the tips suggest. */
export function nextSteps(score: MemberScore, howMany = 2): ScorePart[] {
  const room = (p: ScorePart) => p.max - p.points;
  const each = (p: ScorePart) => SCORE_PARTS.find((x) => x.key === p.key)?.each ?? 1;
  return score.parts.filter((p) => room(p) > 0).sort((a, b) => each(b) - each(a) || room(b) - room(a)).slice(0, howMany);
}
