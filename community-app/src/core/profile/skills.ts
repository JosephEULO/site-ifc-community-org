/**
 * Skills module (Joey, 2026-11-15: "Lets make skills seperate from roles. and list them on members profiles").
 * Roles say what someone is (Director, Actor, Gaffer); skills say what they can do (Steadicam, Color grading,
 * Stage combat). A member picks from the suggestions below or adds their own. The database checks the same limits
 * (profiles.skills, supabase/migrations/20261115120000_profile_skills.sql).
 */
import { rankedRoles } from '@/core/taxonomy';
import type { RoleSelection } from '@/core/types';

export const MAX_SKILLS = 25;
export const MAX_SKILL_LENGTH = 40;

export interface SkillGroup {
  id: string;
  label: string;
  /** The role departments or categories whose members see this group first. */
  forDepartments: string[];
  forCategories?: string[];
  skills: string[];
}

/** Suggested skills, grouped by department. Members can add anything else themselves. */
export const SKILL_GROUPS: SkillGroup[] = [
  { id: 'directing', label: 'Directing', forDepartments: ['directing'], skills: ['Directing actors', 'Shot listing', 'Storyboarding', 'Blocking', 'Rehearsal', 'Documentary interviewing'] },
  { id: 'producing', label: 'Producing', forDepartments: ['producing'], skills: ['Budgeting', 'Scheduling', 'Location scouting', 'Permits', 'Fundraising', 'Crowdfunding', 'Festival strategy', 'Distribution'] },
  { id: 'writing', label: 'Writing', forDepartments: ['writing'], skills: ['Screenwriting', 'Script development', 'Script editing', 'Treatments', 'Pitch decks', 'Story editing'] },
  { id: 'camera', label: 'Camera', forDepartments: ['camera'], skills: ['Cinematography', 'Camera operating', 'Steadicam', 'Gimbal', 'Handheld', 'Focus pulling', 'Drone pilot (licensed)', 'Underwater filming', 'Live multicam'] },
  { id: 'lighting-grip', label: 'Lighting & Grip', forDepartments: ['lighting-grip'], skills: ['Lighting design', 'Low-budget lighting', 'Rigging', 'Dolly grip', 'DMX lighting control', 'Generator operation'] },
  { id: 'sound', label: 'Sound', forDepartments: ['sound'], skills: ['Production sound', 'Boom operating', 'Wireless mics', 'Sound design', 'Dialogue editing', 'Foley', 'Mixing', 'ADR'] },
  { id: 'post', label: 'Editing & Post', forDepartments: ['post'], skills: ['Editing', 'Color grading', 'Visual effects', 'Motion graphics', 'Compositing', 'Subtitling', 'DaVinci Resolve', 'Premiere Pro', 'Final Cut Pro', 'Avid Media Composer', 'After Effects'] },
  { id: 'art', label: 'Art, costume & makeup', forDepartments: ['art'], skills: ['Production design', 'Set dressing', 'Props', 'Costume design', 'Sewing', 'Makeup', 'SFX makeup', 'Hair styling'] },
  { id: 'performance', label: 'Performance', forDepartments: [], forCategories: ['actor'], skills: ['Improv', 'Stage combat', 'Stunts', 'Dance', 'Singing', 'Accents and dialects', 'Voice acting', 'Self-taping', 'Teleprompter'] },
  { id: 'music', label: 'Music', forDepartments: [], forCategories: ['artist'], skills: ['Film scoring', 'Composing', 'Music supervision', 'Songwriting', 'Music production'] },
  { id: 'general', label: 'Other', forDepartments: [], skills: ['Photography', 'Social media video', 'Teaching and workshops', 'Live streaming', 'Animation', 'AI-assisted filmmaking', 'Translation'] },
];

/** Tidies a list of skills: trims, squeezes spaces, drops empties and repeats (ignoring case), keeps the first MAX_SKILLS. */
export function normalizeSkills(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const s = raw.replace(/\s+/g, ' ').trim();
    const key = s.toLowerCase();
    if (!s || s.length > MAX_SKILL_LENGTH || seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length === MAX_SKILLS) break;
  }
  return out;
}

/** What's wrong with a list before it's saved (the same rules as the database). */
export function skillProblems(list: string[]): string[] {
  const problems: string[] = [];
  if (list.length > MAX_SKILLS) problems.push(`Up to ${MAX_SKILLS} skills.`);
  if (list.some((s) => s.trim().length === 0)) problems.push('A skill can’t be empty.');
  if (list.some((s) => s.trim().length > MAX_SKILL_LENGTH)) problems.push(`Each skill can be up to ${MAX_SKILL_LENGTH} characters.`);
  return problems;
}

export const sameSkills = (a: string[], b: string[]) => a.length === b.length && a.every((s, i) => s === b[i]);

/** The suggestion groups, with the ones that match the member's roles first (primary role's department first). */
export function suggestedGroupsFor(roles: RoleSelection[]): { group: SkillGroup; matches: boolean }[] {
  const ranked = rankedRoles(roles);
  const score = (g: SkillGroup) => {
    const i = ranked.findIndex((r) => (r.department && g.forDepartments.includes(r.department)) || (g.forCategories ?? []).includes(r.categoryId));
    return i === -1 ? Infinity : i;
  };
  return SKILL_GROUPS
    .map((group, order) => ({ group, order, s: score(group) }))
    .sort((a, b) => a.s - b.s || a.order - b.order)
    .map(({ group, s }) => ({ group, matches: s !== Infinity }));
}
