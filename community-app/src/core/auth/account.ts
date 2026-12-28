/**
 * Accounts and onboarding (Phase 2, milestone 2): the shapes and rules shared by the mock backend,
 * the Supabase backend and, later, the screens. The database checks every rule again
 * (supabase/migrations/20261112100700_accounts.sql); keep the two in step.
 */
import { z } from 'zod';
import { t } from '@/core/i18n';
import type { RoleSelection } from '../types';

// Sign-in ----------------------------------------------------------------------------------------------

/** Apple only on the Cloudflare data service, while its switch (signin_apple) is on: see core/auth/signInMore.ts. */
export type OAuthProvider = 'google' | 'facebook' | 'apple';
export type SignInMethod = 'email' | OAuthProvider;

export interface AccountSession {
  userId: string;
  email: string | null;
  emailConfirmed: boolean;
  /** How this account can sign in: email and password, Google, Facebook. */
  methods: SignInMethod[];
}

/** Same as supabase/config.toml: minimum_password_length and password_requirements = "letters_digits". */
export const MIN_PASSWORD_LENGTH = 10;

export function passwordProblems(password: string): string[] {
  const problems: string[] = [];
  if (password.length < MIN_PASSWORD_LENGTH) problems.push(t('core:Account.passwordLength', { n: MIN_PASSWORD_LENGTH }));
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) problems.push(t('core:Account.passwordMix'));
  return problems;
}

/** Zod messages worded when a check fails, so they follow the language on screen. */
const say = (key: string) => ({ error: () => t(`core:Account.${key}`) });

const email = z.string().trim().toLowerCase().email(say('emailInvalid')).max(254, say('emailLong'));

export const signUpSchema = z.object({
  email,
  password: z.string().superRefine((v, ctx) => passwordProblems(v).forEach((message) => ctx.addIssue({ code: 'custom', message }))),
  firstName: z.string().trim().min(1, say('firstName')).max(40, say('firstNameLong')),
  lastName: z.string().trim().max(40, say('lastNameLong')),
});
export type SignUpInput = z.input<typeof signUpSchema>;

export const emailSchema = email;

export function issues(result: { success: boolean; error?: { issues: { message: string }[] } }): string[] {
  return result.success ? [] : [...new Set(result.error!.issues.map((i) => i.message))];
}

// Guided onboarding --------------------------------------------------------------------------------------

/** Profile photo, cover image, name and location, roles, short bio (plan, section 2c). */
export const ONBOARDING_STEPS = ['photo', 'cover', 'basics', 'roles', 'bio'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export interface OnboardingProgress {
  steps: OnboardingStep[];
  done: OnboardingStep[];
  skipped: OnboardingStep[];
  /** Where to resume: the first step neither done nor skipped, or null when the walk-through is over. */
  next: OnboardingStep | null;
  /** Everything not done yet, skipped steps included: what the home page progress card shows. */
  left: OnboardingStep[];
  finishedAt?: string;
}

/** A picture and its framing, as the picture editor makes it. */
export interface PictureInput { src: string; focusX: number; focusY: number; zoom: number }

export interface OnboardingData {
  photo: { avatar: PictureInput };
  cover: { banner: PictureInput };
  /** handle: only while handle_choice is on, for a new member choosing theirs (FOUNDER-001). */
  basics: { displayName: string; location: string; pronouns?: string; handle?: string };
  roles: { roles: RoleSelection[] };
  bio: { bio: string; openToCollaborate?: boolean };
}

/** The same calculation as private.onboarding_json() in the database. */
export function onboardingProgress(done: readonly OnboardingStep[], skipped: readonly OnboardingStep[], finishedAt?: string): OnboardingProgress {
  const steps = [...ONBOARDING_STEPS];
  return {
    steps,
    done: steps.filter((s) => done.includes(s)),
    skipped: steps.filter((s) => skipped.includes(s) && !done.includes(s)),
    next: steps.find((s) => !done.includes(s) && !skipped.includes(s)) ?? null,
    left: steps.filter((s) => !done.includes(s)),
    finishedAt,
  };
}

export const isOnboardingStep = (s: string): s is OnboardingStep => (ONBOARDING_STEPS as readonly string[]).includes(s);

// Google and Facebook ----------------------------------------------------------------------------------

export const OAUTH_PROVIDERS: { id: OAuthProvider; label: string }[] = [
  { id: 'google', label: 'Google' },
  { id: 'facebook', label: 'Facebook' },
];

/**
 * Which of Google and Facebook are switched on, from VITE_OAUTH_PROVIDERS (for example
 * "google,facebook"). Both stay off until Joey's sign-in apps exist (supabase/config.toml), so the
 * buttons say they're coming soon instead of sending people to a provider that would refuse them.
 */
export function enabledOAuthProviders(raw: string | undefined = import.meta.env.VITE_OAUTH_PROVIDERS): OAuthProvider[] {
  const wanted = (raw ?? '').split(',').map((s) => s.trim().toLowerCase());
  return OAUTH_PROVIDERS.map((p) => p.id).filter((id) => wanted.includes(id));
}

export const oauthComingSoon = (label: string) => t('core:Account.oauthSoon', { provider: label });

/** Sign in with Apple's button: shown only while the data service says its switch is on (not in OAUTH_PROVIDERS). */
export const APPLE_PROVIDER: { id: OAuthProvider; label: string } = { id: 'apple', label: 'Apple' };

/** Where Supabase sends people back to after a reset email: the "Set a new password" page. */
export const RESET_PASSWORD_PATH = '/reset-password';
