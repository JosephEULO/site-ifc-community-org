/**
 * The preview's onboarding sign-ups: a few sample cards in this browser, so Admin, Members, Onboarding can be tried.
 * Inviting marks a card invited without sending anything; the link is the preview's own join page.
 */
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import type { InvitePreview, OnboardingSignup } from './types';

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const AGREED = '2026-12-18T15:04:05.000Z';
const at = (minutes: number) => new Date(Date.parse(AGREED) - minutes * 60_000).toISOString();
const seed = (): OnboardingSignup[] => [
  // Made-up people. Alex's card is what the copy from the website makes (the country as its code); front door v2 adds what the
  // website holds: the agreement, the policies read, the place as picked, the other role.
  { id: 'ob-0', email: 'alex.rivera@example.test', firstName: 'Alex', lastName: 'Rivera', role: 'Director', roleOther: null, country: 'US', state: 'New Jersey', city: 'Newark', workLink: 'https://vimeo.com/example-alex', whyJoining: ['find_collaborators', 'cast_or_crew'], status: 'new', invitedAt: null, inviteCount: 0, joinedAt: null, createdAt: AGREED, bio: 'Short films about neighbors, shot on weekends.', pronouns: 'they/them', hasPhoto: false,
    website: { consent: 'launch-v2', consentAt: AGREED, countryName: 'United States', regionCode: 'NJ', placeLabel: 'Newark, New Jersey, United States', roles: ['Editor'], policies: [
      { doc: 'terms-of-service', version: '1', steps: { opened: at(6) } },
      { doc: 'privacy-policy', version: '1', steps: { opened: at(5) } },
      { doc: 'code-of-conduct', version: '1', steps: { opened: at(4), reached_end: at(2), confirmed: at(1) } },
    ] } },
  { id: 'ob-1', email: 'nia.reyes@example.test', firstName: 'Nia', lastName: 'Reyes', role: 'Cinematographer', roleOther: null, country: 'United States', state: 'New Jersey', city: 'Newark', workLink: 'https://vimeo.com/example-reel', whyJoining: ['find_collaborators', 'find_paid_work'], status: 'new', invitedAt: null, inviteCount: 0, joinedAt: null, createdAt: ago(0), bio: 'I light small stories with big feelings.', pronouns: 'she/her', hasPhoto: true },
  { id: 'ob-2', email: 'tomas.oliveira-dos-santos-pereira@example.test', firstName: 'Tomás', lastName: 'Oliveira dos Santos Pereira', role: 'other', roleOther: 'Foley artist and location sound recordist', country: 'Brazil', state: 'São Paulo', city: 'São Paulo', workLink: null, whyJoining: ['learn_and_grow', 'cast_or_crew', 'get_work_seen', 'come_to_events'], status: 'new', invitedAt: null, inviteCount: 0, joinedAt: null, createdAt: ago(1),
    website: { consent: null, consentAt: null, countryName: 'Brazil', regionCode: '27', placeLabel: null, roles: [], policies: [] } },
  { id: 'ob-3', email: 'amelie.durand@example.test', firstName: 'Amélie', lastName: 'Durand', role: 'Music & Composing', roleOther: null, country: 'France', state: null, city: 'Lyon', workLink: 'https://soundcloud.com/example', whyJoining: ['find_collaborators'], status: 'invited', invitedAt: ago(2), inviteCount: 1, joinedAt: null, createdAt: ago(3),
    website: { consent: 'launch-v1', consentAt: ago(3), countryName: 'France', regionCode: null, placeLabel: null, roles: [], policies: [] } },
  { id: 'ob-4', email: 'sam.lee@example.test', firstName: 'Sam', lastName: 'Lee', role: 'Student / Emerging', roleOther: null, country: 'Canada', state: 'Ontario', city: 'Toronto', workLink: null, whyJoining: ['learn_and_grow'], status: 'joined', invitedAt: ago(6), inviteCount: 1, joinedAt: ago(5), createdAt: ago(7) },
];
let cards: OnboardingSignup[] = seed();
const tokens = new Map<string, string>();

export function resetDemoOnboarding() { cards = seed(); tokens.clear(); }

export async function listOnboardingSignups(viewer: Viewer): Promise<OnboardingSignup[] | null> {
  return viewer.member?.platformRole === 'super_admin' ? cards.map((c) => ({ ...c })) : [];
}

export async function onboardingInviteLink(viewer: Viewer, id: string, origin: string): Promise<WriteResult<string>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do that.'] };
  const c = cards.find((x) => x.id === id);
  if (!c || c.status === 'joined') return { ok: false, errors: ['They have already joined.'] };
  if (!tokens.has(id)) tokens.set(id, Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join(''));
  return { ok: true, value: `${origin}/join?invite=${tokens.get(id)}` };
}

export async function sendOnboardingInvite(viewer: Viewer, id: string, _again: boolean): Promise<WriteResult<null>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do that.'] };
  const c = cards.find((x) => x.id === id);
  if (!c) return { ok: false, errors: ['That sign-up isn’t there any more.'] };
  if (c.status !== 'joined') c.status = 'invited';
  c.invitedAt = new Date().toISOString();
  c.inviteCount += 1;
  return { ok: true, value: null };
}

/** Removes a card for good (Code check L1). */
export async function removeOnboardingSignup(viewer: Viewer, id: string): Promise<WriteResult<null>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can do that.'] };
  cards = cards.filter((c) => c.id !== id);
  tokens.delete(id);
  return { ok: true, value: null };
}

export async function onboardingInvitePreview(token: string): Promise<InvitePreview | null> {
  const id = [...tokens.entries()].find(([, t]) => t === token)?.[0];
  const c = cards.find((x) => x.id === id && x.status !== 'joined');
  return c ? { email: c.email, firstName: c.firstName, lastName: c.lastName } : null;
}

export async function claimMyOnboardingSignup(_viewer: Viewer, _invite: string): Promise<boolean> { return false; }

/** A card's photo (front_door_v2). The preview has no photos, so the card shows initials. */
export async function onboardingCardPhoto(_viewer: Viewer, _id: string): Promise<Blob | null> { return null; }
