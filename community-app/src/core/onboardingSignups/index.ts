/** Onboarding sign-ups (file 67): the preview's sample cards, the database with VITE_BACKEND=supabase, or the data service with VITE_BACKEND=cloudflare. */
import { BACKEND } from '../api/backend';
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mockOnboarding';
import * as cf from './cloudflareOnboarding';
import * as live from './supabaseOnboarding';

export * from './types';
export { cardPlace } from './place';
export * from './edits';
export * from './sequences';
export * from './emailStatus';
export * from './summary';
export * from './sendControls';
export * from './wording';
export * from './insights';
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as Partial<typeof mock>);

export const listOnboardingSignups = api.listOnboardingSignups;
export const onboardingInviteLink = api.onboardingInviteLink;
export const sendOnboardingInvite = api.sendOnboardingInvite;
export const approveOnboardingSignup = api.approveOnboardingSignup;
export const removeOnboardingSignup = api.removeOnboardingSignup;
export const onboardingInvitePreview = api.onboardingInvitePreview;
export const claimMyOnboardingSignup = api.claimMyOnboardingSignup;
export const onboardingCardPhoto = api.onboardingCardPhoto;
export const resetDemoOnboarding = api.resetDemoOnboarding;
export const archiveOnboardingSignup = api.archiveOnboardingSignup;
export const resendOnboardingEmail = api.resendOnboardingEmail;
export const bulkInviteOnboarding = api.bulkInviteOnboarding;
export const updateOnboardingSignup = api.updateOnboardingSignup;
export const updateOnboardingPhoto = api.updateOnboardingPhoto;
export const sendOnboardingEmail = api.sendOnboardingEmail;
export const batchSendOnboardingEmail = api.batchSendOnboardingEmail;
export const onboardingEmailPreview = api.onboardingEmailPreview;
export const onboardingEmailWording = api.onboardingEmailWording;
export const saveOnboardingEmailWording = api.saveOnboardingEmailWording;
export const approveOnboardingEmailWording = api.approveOnboardingEmailWording;
export const restoreOnboardingEmailWording = api.restoreOnboardingEmailWording;
export const onboardingSentCopy = api.onboardingSentCopy;
/** True in the preview, where inviting sends nothing. */
export const ONBOARDING_IS_DEMO = BACKEND === 'mock';
