/** Types for render.js (resume_builder's printable page), for the app's TypeScript tests. */
export type Layout = 'actor' | 'crew';
export interface Words { docTitle: string; headshot: string; empty: string; sections: Record<string, string> }
export interface ResumeSection { id: string; kind: 'credits' | 'chips'; title: string; rows?: { title: string; role: string; year: string; note: string }[]; items?: string[] }
export interface Resume { name: string; pronouns: string; title: string; layout: Layout; contact: string[]; headshot: string | null; sections: ResumeSection[] }
export const LAYOUTS: readonly Layout[];
export const PAPERS: { letter: string; a4: string };
export const SECTIONS: readonly string[];
export const DEFAULT_SECTIONS: Record<Layout, string[]>;
export const WORDS: Record<'en' | 'es' | 'fr' | 'pt', Words>;
export function safeImage(u: unknown): string | null;
export function wordsFor(lang: string): Words;
export function resumeOf(profile: Record<string, unknown>, settings: Record<string, unknown>, words: Words): Resume;
export function renderResume(r: Resume, opts: { paper?: string; lang?: string; words: Words }): string;
