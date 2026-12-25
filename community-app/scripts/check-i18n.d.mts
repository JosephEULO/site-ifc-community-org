// Types for check-i18n.mjs (so the app's tests can call the check).
import type { Pending } from './i18n-pending.mjs';
export interface HardCoded { file: string; line: number; text: string; why: string }
export interface Words { problems: string[]; warnings: string[]; missing: Pending; waiting: Record<string, number> }
export function findHardCoded(code: string, file?: string): HardCoded[];
export function pluralForms(intl: string): Map<string, number[]>;
export function compareWords(en: object, theirs: object, lang: { code: string; intl: string }): { missing: string[]; problems: string[]; warnings: string[] };
export function checkWords(opts?: { localesDir?: string; modules?: string; pending?: Pending }): Words;
export function pendingFrom(missing: Pending): Pending;
export function run(): { hard: HardCoded[]; words: Words };
