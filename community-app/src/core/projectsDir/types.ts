import type { MemberCard } from '../collab/types';

/** The five stages (Joey's mockup 08 defaults, 2026-11-16). */
export const STAGES = [
  { key: 'development', label: 'In Development' },
  { key: 'pre_production', label: 'Pre-Production' },
  { key: 'production', label: 'In Production' },
  { key: 'post_production', label: 'Post-Production' },
  { key: 'completed', label: 'Completed' },
] as const;
export type StageKey = (typeof STAGES)[number]['key'];
export const stageLabel = (k: StageKey) => STAGES.find((s) => s.key === k)?.label ?? 'In Development';

export const FORMATS = ['Short', 'Feature', 'Series', 'Anthology', 'Documentary', 'Music Video', 'Web Series', 'Other'] as const;
export type ProjectFormat = (typeof FORMATS)[number] | '';

/** Need tags, in the order of the Collaboration Opportunities card. */
export const NEEDS = [
  { key: 'crew', label: 'Crew Needed', short: 'Crew', icon: 'casting' },
  { key: 'cast', label: 'Cast Needed', short: 'Cast', icon: 'masks' },
  { key: 'collaborators', label: 'Collaborators Wanted', short: 'Collaborators', icon: 'users' },
  { key: 'locations', label: 'Locations Needed', short: 'Locations', icon: 'globe' },
  { key: 'writers', label: 'Writers Room', short: 'Writers', icon: 'quote' },
] as const;
export type NeedKey = (typeof NEEDS)[number]['key'];

export interface ProjectDirEntry {
  id: string;
  stageKey: StageKey;
  genre: string;
  format: ProjectFormat;
  location: string;
  needs: NeedKey[];
  featuredRank: number | null;
  interested: number;
  iAmInterested: boolean;
  saved: boolean;
  teamSize: number;
  faces: MemberCard[];
  createdAt: string;
}

export interface ProjectFormInput {
  title: string;
  summary: string;
  stageKey: StageKey;
  genre: string;
  format: ProjectFormat;
  location: string;
  lookingFor: string[];
  needs: NeedKey[];
}

export const FEATURED_PROJECT_LIMIT = 8;

/** Old free-text stages, read the same way the database reads them. */
export function stageKeyFrom(text: string): StageKey {
  if (/complete|released|finished|wrapped|festival|distribution/i.test(text)) return 'completed';
  if (/post|edit|picture lock|color|mix/i.test(text)) return 'post_production';
  if (/pre/i.test(text)) return 'pre_production';
  if (/production|shooting|filming|casting/i.test(text)) return 'production';
  return 'development';
}

export function projectProblems(i: ProjectFormInput): string[] {
  const e: string[] = [];
  if (i.title.trim().length < 3 || i.title.trim().length > 100) e.push('Project titles need 3 to 100 characters.');
  if (i.summary.trim().length < 10 || i.summary.trim().length > 300) e.push('Describe the project in 10 to 300 characters.');
  if (!STAGES.some((s) => s.key === i.stageKey)) e.push('Choose a stage.');
  if (i.format && !(FORMATS as readonly string[]).includes(i.format)) e.push('Choose a format.');
  if (i.genre.trim().length > 40) e.push('Keep the genre to 40 characters.');
  if (i.location.trim().length > 80) e.push('Keep the place to 80 characters.');
  if (i.lookingFor.filter((x) => x.trim()).length > 8) e.push('List up to 8 roles you’re looking for.');
  return e;
}
