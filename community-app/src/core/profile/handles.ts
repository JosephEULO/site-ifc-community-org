/**
 * Handle rules (Joey, 2026-11-11): made from first and last name (@josepheulo), numbered when
 * taken (@josepheulo2), reserved words blocked, and members may change theirs once every 30 days.
 * Shared by the Settings page and the mock API (and the Phase 2 server).
 */
import { HANDLE_PATTERN } from './schema';
import { t } from '@/core/i18n';

export const HANDLE_CHANGE_DAYS = 30;

export const RESERVED_HANDLES = [
  'admin', 'administrator', 'support', 'help', 'staff', 'moderator', 'mod', 'superadmin', 'root', 'system',
  'lab', 'thelab', 'indiefilmlab', 'lounge', 'thelounge', 'collective', 'indiefilmcollective', 'ifc', 'official',
  'settings', 'join', 'login', 'signin', 'signup', 'members', 'spaces', 'events', 'projects', 'talent', 'messages',
  'me', 'edit', 'api', 'null', 'undefined', 'joseph-eulo-official',
  // @everyone notifies every member (Joey, 2026-11-14), so nobody can take it as a handle.
  'everyone',
];

/** Lowercase letters and numbers from a first and last name: "José Eulo" becomes "joseeulo". */
export function handleFromName(firstName: string, lastName: string): string {
  return `${firstName}${lastName}`.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 30);
}

/** The base handle, or the base with the lowest free number after it. */
export function nextFreeHandle(base: string, taken: (handle: string) => boolean): string {
  const clean = base || 'member';
  if (!taken(clean) && !isReservedHandle(clean)) return clean;
  for (let n = 2; ; n++) {
    const candidate = `${clean.slice(0, 30 - String(n).length)}${n}`;
    if (!taken(candidate)) return candidate;
  }
}

export function isReservedHandle(handle: string): boolean {
  return RESERVED_HANDLES.includes(handle.toLowerCase().replace(/-/g, '')) || RESERVED_HANDLES.includes(handle.toLowerCase());
}

/** Problems with a new handle's format, or none. Uniqueness is checked against the store separately. */
export function handleFormatError(handle: string): string | null {
  const h = handle.trim();
  if (h.length < 3) return t('core:Profile.handleShort');
  if (h.length > 30) return t('core:Profile.handleLong');
  if (!HANDLE_PATTERN.test(h)) return t('core:Profile.handlePattern');
  if (isReservedHandle(h)) return t('core:Profile.handleReserved');
  return null;
}

/** An old handle still opens the profile (and stays reserved) for this long after a change. */
export const HANDLE_HOLD_DAYS = 90;

/** What a member may do with their handle right now (handle_choice, FOUNDER-001). */
export interface HandleRules {
  /** Choose it in the setup steps: once, while the setup is unfinished and the handle has never changed. */
  choose: boolean;
  /** Their one early change inside the 30 days is still there. */
  earlyFix: boolean;
}

/** When a member may next change their handle, or null if they can change it now. */
export function nextHandleChange(changedAt: string | undefined, now: Date = new Date()): Date | null {
  if (!changedAt) return null;
  const next = new Date(new Date(changedAt).getTime() + HANDLE_CHANGE_DAYS * 24 * 60 * 60 * 1000);
  return next > now ? next : null;
}
