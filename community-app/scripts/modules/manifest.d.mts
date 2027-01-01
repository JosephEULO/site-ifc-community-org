// Types for manifest.mjs (so the app's tests can call the kit's tools).
export const APP: string;
export const MODULES_DIR: string;
export const DATA: string;
export const LOCALES: string;
export function siteLanguages(dir?: string): string[];
export const LANGS: string[];
export const COMPLETE_LANGS: string[];
export const LEVEL_IDS: Readonly<Record<string, string>>;
export const GROUP_IDS: string[];
export const ID_RE: RegExp;
export interface Rule { kind: 'min' | 'pick'; tier?: string; tiers?: string[]; below: 'locked' | 'view' }
export function moduleFolders(dir?: string): string[];
export function ruleOf(level: unknown): Rule | null;
export function manifestProblems(m: unknown, folder: string): string[];
export function readManifests(dir?: string): { manifests: Array<Record<string, unknown> & { id: string; folder: string; sample: boolean; rule: Rule }>; problems: string[] };
export function filesIn(folder: string, sub: string, dir?: string): string[];
export function reservedBlocks(dir?: string): Map<string, [number, number]>;
export function tablesTouched(sql: string): string[];
