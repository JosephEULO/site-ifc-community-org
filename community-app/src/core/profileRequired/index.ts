/**
 * Required profile (switch profile_required, off to start; owner, Dec 2026). While it's on, four of the five setup steps
 * can't be skipped: the photo, name and place ("basics"), roles and bio; the cover stays optional. Members, new and
 * existing, missing any of them are sent to /welcome to finish (WelcomeGate). Nothing extra is stored: the profile's own
 * fields decide, so filling them in on the profile page counts too. The data service refuses to skip a required step
 * (cloudflare/data/src/modules/profileRequired.js); the preview does the same (mockApi saveOnboardingStep).
 */
import { adminStore } from '../api/adminStore';
import type { OnboardingStep } from '../auth/account';
import { richTextLength } from '../richtext';
import type { Member } from '../types';

export const REQUIRED_STEPS: readonly OnboardingStep[] = ['photo', 'basics', 'roles', 'bio'];

/** Whether Required profile is switched on. */
export const profileRequiredOn = () => adminStore.isModuleOn('profile_required');

/** Whether this step must be filled in (only while the switch is on). */
export const isRequiredStep = (step: OnboardingStep) => profileRequiredOn() && REQUIRED_STEPS.includes(step);

/** The required steps this member hasn't filled in yet, in setup order (empty while the switch is off). */
export function missingProfileSteps(member: ProfileParts | null): OnboardingStep[] {
  return member && profileRequiredOn() ? missingParts(member) : [];
}

type ProfileParts = Pick<Member, 'avatar' | 'displayName' | 'location' | 'roles' | 'bio'>;
/** Whether a profile has every required part, switch aside (the Super Admin's welcome funnel counts these). */
export const profileComplete = (member: ProfileParts) => missingParts(member).length === 0;

function missingParts(member: ProfileParts): OnboardingStep[] {
  const missing: OnboardingStep[] = [];
  if (!member.avatar?.src) missing.push('photo');
  if (!member.displayName?.trim() || !member.location?.trim()) missing.push('basics');
  if (!member.roles?.length) missing.push('roles');
  if (!richTextLength(member.bio ?? '')) missing.push('bio');
  return missing;
}

/** Pages a member finishing their profile may still open (on top of the Code of Conduct's open pages). */
export function pathSkipsProfile(pathname: string): boolean {
  return pathname === '/welcome' || pathname === '/me/edit' || /^\/members\/[^/]+\/edit$/.test(pathname);
}
