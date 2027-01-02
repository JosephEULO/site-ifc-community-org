/**
 * signup_card_edit (CARDEDIT-001): the Super Admin edits a sign-up card. These are the plain rules the edit form and the
 * card share: the roles a card shows once edited, and the form's starting values from what the card holds today.
 */
import { roles as communityRoles, type ProfessionalRole } from '../taxonomy';
import { COUNTRIES } from '../location/countries';
import type { OnboardingSignup, SignupCardEdit } from './types';

/** The card's second and third roles once the Super Admin has edited it; null while it never was (show the website's). */
export function editedRoles(c: Pick<OnboardingSignup, 'edited'>): string[] | null {
  if (!c.edited?.editedAt) return null;
  return [c.edited.role2, c.edited.role3].filter((r): r is string => Boolean(r));
}

/** The roles a member can choose today, by name, as the edit form lists them. */
export function editableRoles(): ProfessionalRole[] {
  return communityRoles.filter((r) => r.active).sort((a, b) => a.label.localeCompare(b.label));
}

const fold = (s: string) => s.trim().toLowerCase();

/** The community role a card's role name stands for (its name or another name for it), or '' when none does. */
export function roleIdFor(label: string | null | undefined): string {
  if (!label) return '';
  const want = fold(label);
  if (want === 'other') return '';
  const r = communityRoles.find((x) => x.active && (fold(x.label) === want || x.aliases.some((a) => fold(a) === want)));
  return r?.id ?? '';
}

/** A card's country (its ISO code, or the name the website sent) as a code the list knows, or ''. */
export function countryCodeFor(country: string): string {
  const t = country.trim();
  if (/^[A-Za-z]{2}$/.test(t) && COUNTRIES.some(([code]) => code === t.toUpperCase())) return t.toUpperCase();
  return COUNTRIES.find(([, name]) => fold(name) === fold(t))?.[0] ?? '';
}

/** The edit form's starting values: what the card holds today. A legacy "Something else" role starts unchosen. */
export function editStart(c: OnboardingSignup): SignupCardEdit {
  const second = c.edited?.editedAt ? c.edited.role2 : c.website?.roles?.[0];
  const third = c.edited?.editedAt ? c.edited.role3 : c.website?.roles?.[1];
  return {
    email: c.email, firstName: c.firstName, lastName: c.lastName, pronouns: c.edited?.pronouns ?? c.pronouns ?? '',
    roles: [c.role === 'other' ? '' : roleIdFor(c.role), roleIdFor(second), roleIdFor(third)],
    country: countryCodeFor(c.country), state: c.state ?? '', city: c.city, placeLabel: c.edited?.placeLabel ?? '',
    workLink: c.workLink ?? '', whyJoining: [...c.whyJoining], bio: c.edited?.bio ?? c.bio ?? '',
    socialPlatform: c.social?.platform ?? '', socialUrl: c.social?.url ?? '', whyOther: c.whyOther ?? '',
  };
}

/** What the form itself can tell before asking the server: the roles' order and duplicates. Answers a message key or null. */
export function roleProblem(ids: string[]): 'needPrimary' | 'roleOrder' | 'duplicateRole' | null {
  if (!ids[0]) return 'needPrimary';
  if (!ids[1] && ids[2]) return 'roleOrder';
  const chosen = ids.filter(Boolean);
  return new Set(chosen).size === chosen.length ? null : 'duplicateRole';
}

/** The photo rule for a new card photo: JPEG (.jpg/.jpeg) or PNG (.png), at most 300 KB. */
export const CARD_PHOTO_MAX_BYTES = 300 * 1024;
const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const isPng = (b: Uint8Array) => b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
  && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a;
export function photoProblem(bytes: Uint8Array): 'photoNotJpeg' | 'photoTooBig' | null {
  if (!isJpeg(bytes) && !isPng(bytes)) return 'photoNotJpeg';
  return bytes.length > CARD_PHOTO_MAX_BYTES ? 'photoTooBig' : null;
}
