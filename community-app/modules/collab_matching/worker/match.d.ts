// Types for match.js, so the module's TypeScript tests can import it.
export const MAX_LEARN_ROLES: number;
export const DAILY_HELP_LIMIT: number;
export const WEEK_MS: number;
export function placeWords(text: unknown): string[];
export function samePlace(a: unknown, b: unknown): boolean;
export function cleanRoleIds(list: unknown): string[];
export interface Why { score: number; roleMatches: string[]; anyRole: boolean; near: boolean; fresh: boolean }
export interface Scorable { learnRoles?: string[]; location?: string; markedAt?: string }
export function scoreProject(member: { memberRoles?: string[]; place?: string }, project: Scorable, now?: number): Why;
export function rankProjects<T extends Scorable>(member: { memberRoles?: string[]; place?: string }, projects: T[], now?: number): (T & { why: Why })[];
