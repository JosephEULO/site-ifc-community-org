/** Onboarding sign-ups (file 67): the preview's sample cards, or the database with VITE_BACKEND=supabase. */
import { BACKEND } from '../api/backend';
import * as mock from './mockOnboarding';
import * as live from './supabaseOnboarding';

export * from './types';
const api = (BACKEND === 'supabase' ? live : mock) as unknown as typeof mock;

export const listOnboardingSignups = api.listOnboardingSignups;
export const onboardingInviteLink = api.onboardingInviteLink;
export const sendOnboardingInvite = api.sendOnboardingInvite;
export const removeOnboardingSignup = api.removeOnboardingSignup;
export const onboardingInvitePreview = api.onboardingInvitePreview;
export const claimMyOnboardingSignup = api.claimMyOnboardingSignup;
export const resetDemoOnboarding = api.resetDemoOnboarding;
/** True in the preview, where inviting sends nothing. */
export const ONBOARDING_IS_DEMO = BACKEND !== 'supabase';
