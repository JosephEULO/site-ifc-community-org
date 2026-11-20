/**
 * The Cloudflare backend (VITE_BACKEND=cloudflare), behind the same function signatures as mockApi.ts. Piece 1 of the
 * move (App-Switch-Map.md): sign-in by emailed code, Google or Facebook, the account, profiles and handles, guided
 * setup, settings, the member list, your data and account deletion. The data service answers in the same row shapes
 * Supabase did, so the mapping to the app's types (toMember, toSettings...) is shared with supabaseApi.ts.
 * Functions not moved yet aren't here: with this backend they refuse plainly (see ./index.ts).
 */
import { normalizeLayout, layoutProblems } from '@/core/profile/layout';
import { cardOrderProblems, normalizeCardOrder, type CardOrder } from '@/core/profile/cardOrder';
import { normalizeSkills, skillProblems } from '@/core/profile/skills';
import { cleanLinks } from '../profile/links';
import { emailSchema, issues, onboardingProgress, signUpSchema, type AccountSession, type OnboardingProgress, type OnboardingStep } from '../auth/account';
import { DEFAULT_SETTINGS, settingsProblems } from '../settings/settingsStore';
import { normalizeRichText } from '../richtext';
import type { WriteResult } from '../profile/schema';
import type { Member, Viewer, LabApplication } from '../types';
import { toMember, toSettings, toSettingsRow, toStepData, type ProfileRow, type ProfileCardRow, type SettingsRow } from './supabaseApi';
import { call, read, dataUrl, setSessionToken, onSessionChange, type DataError } from './cloudflareClient';
import type * as Mock from './mockApi';

const fail = <T>(e: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e.errors });
const NO_PASSWORDS = 'Sign-in uses a code we email you, so there’s no password to set or reset.';

// Sign-in -------------------------------------------------------------------------------------------------

/** Step one of signing in or joining: a 6-digit code to the address. Answers the same for members and newcomers. */
export async function startEmailCode(email: string): Promise<WriteResult<true>> {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return { ok: false, errors: issues(parsed) };
  const r = await call<{ result: string }>('/auth/email/start', { body: { email: parsed.data } });
  return r.ok ? { ok: true, value: true } : fail(r.error);
}

/** Step two: the code. A first sign-in makes the account (with the name from Join, when given). */
export async function verifyEmailCode(email: string, code: string, name?: string): Promise<WriteResult<{ isNew: boolean }>> {
  const parsed = emailSchema.safeParse(email);
  const digits = code.replace(/\s+/g, '');
  if (!parsed.success) return { ok: false, errors: issues(parsed) };
  if (!/^\d{6}$/.test(digits)) return fail('Enter the 6-digit code from the email.');
  const r = await call<{ token: string; isNew: boolean }>('/auth/email/verify', { body: { email: parsed.data, code: digits, ...(name?.trim() ? { name: name.trim() } : {}) } });
  if (!r.ok) return fail(r.error);
  setSessionToken(r.value.token);
  return { ok: true, value: { isNew: r.value.isNew } };
}

/** Join: checks the name and address, then sends the code (no password: Joey's choice, 2026-11-18). */
export const signUp: typeof Mock.signUp = async (input) => {
  const parsed = signUpSchema.omit({ password: true }).safeParse(input);
  if (!parsed.success) return { ok: false, errors: issues(parsed) };
  const sent = await startEmailCode(parsed.data.email);
  return sent.ok ? { ok: true, value: { needsEmailConfirmation: true } } : sent;
};

export const signIn: typeof Mock.signIn = async () => fail(NO_PASSWORDS);
export const requestPasswordReset: typeof Mock.requestPasswordReset = async () => fail(NO_PASSWORDS);
export const setNewPassword: typeof Mock.setNewPassword = async () => fail(NO_PASSWORDS);
/** Not moved yet: a new address would need its own code check first. */
export const changeEmail: typeof Mock.changeEmail = async () => fail('Changing your email address isn’t available yet. Contact support and we’ll change it for you.');

export const signOut: typeof Mock.signOut = async () => {
  await call('/auth/sign-out', { body: {} });
  setSessionToken(null);
};

const callbackUrl = (redirectTo?: string) => redirectTo ?? (typeof window === 'undefined' ? '' : `${window.location.origin}/auth/callback`);

/** Google and Facebook start at the data service, which sends the person back here with a one-time code. */
export const startOAuth: typeof Mock.startOAuth = async (provider, redirectTo) =>
  ({ ok: true, value: { url: `${dataUrl()}/auth/${provider}/start?redirect_to=${encodeURIComponent(callbackUrl(redirectTo))}` } });

/** Signing in with Google or Facebook on the same verified address links it to the account. */
export const connectSignInMethod: typeof Mock.connectSignInMethod = startOAuth;

export const getAccountSession: typeof Mock.getAccountSession = async () => {
  const r = await call<AccountSession>('/account');
  return r.ok ? r.value : null;
};

export const onAccountSessionChange: typeof Mock.onAccountSessionChange = (listener) =>
  onSessionChange(() => { void getAccountSession().then(listener); });

// The signed-in viewer and profiles ------------------------------------------------------------------------

interface ViewerAnswer { profile: ProfileRow | null; spaces?: { space_id: string; kind: string | null }[]; labStatus?: LabApplication['status'] | null; moderatedSpaceIds?: string[] }

export const getSessionViewer: typeof Mock.getSessionViewer = async () => {
  const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };
  const r = await call<ViewerAnswer>('/viewer');
  if (!r.ok || !r.value.profile) return visitor;
  const spaces = r.value.spaces ?? [];
  const inLab = spaces.some((s) => s.kind === 'lab');
  return {
    member: toMember(r.value.profile), spaceIds: spaces.map((s) => s.space_id),
    labApplication: inLab ? 'approved' : r.value.labStatus ?? 'not_applied', moderatedSpaceIds: r.value.moderatedSpaceIds ?? [],
  };
};

async function loadMember(id: string): Promise<WriteResult<Member>> {
  const r = await call<ProfileRow>(`/profiles/${encodeURIComponent(id)}`);
  return r.ok ? { ok: true, value: toMember(r.value) } : fail(r.error);
}

export const updateProfile: typeof Mock.updateProfile = async (_claimed, memberId, input) => {
  const profile = {
    displayName: input.displayName, handle: input.handle, pronouns: input.pronouns ?? '', location: input.location,
    bio: normalizeRichText(input.bio), openToCollaborate: input.openToCollaborate,
    ...(input.links === undefined ? {} : { links: cleanLinks(input.links) }),
    portfolio: Object.fromEntries(Object.entries(input.portfolio).map(([section, entries]) => [section, entries.map((e) => ({ id: e.id, values: e.values }))])),
    roles: input.roles.map((r) => ('displayLabel' in r && r.displayLabel ? { roleId: r.roleId, rank: r.rank, displayLabel: r.displayLabel } : { roleId: r.roleId, rank: r.rank })),
  };
  const r = await call<ProfileRow>('/profile/save', { body: { member: memberId, profile } });
  return r.ok ? { ok: true, value: toMember(r.value) } : fail(r.error);
};

export const changeHandle: typeof Mock.changeHandle = async (_claimed, memberId, handle) => {
  const r = await call<ProfileRow>('/profile/handle', { body: { member: memberId, handle } });
  return r.ok ? { ok: true, value: toMember(r.value) } : fail(r.error);
};

export const saveProfileSkills: typeof Mock.saveProfileSkills = async (_claimed, memberId, skills) => {
  const problems = skillProblems(skills);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call('/profile/skills', { body: { member: memberId, skills: normalizeSkills(skills) } });
  return r.ok ? loadMember(memberId) : fail(r.error);
};

export const saveProfileCardOrder: typeof Mock.saveProfileCardOrder = async (_claimed, memberId, order: CardOrder | null) => {
  const problems = order ? cardOrderProblems(order) : [];
  if (problems.length) return { ok: false, errors: problems };
  const r = await call('/profile/card-order', { body: { member: memberId, cards: order ? normalizeCardOrder(order) : {} } });
  return r.ok ? { ok: true, value: undefined } : fail(r.error);
};

export const saveProfileLayout: typeof Mock.saveProfileLayout = async (_claimed, memberId, layout) => {
  const problems = layoutProblems(layout);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call('/profile/layout', { body: { member: memberId, layout: normalizeLayout(layout) } });
  return r.ok ? loadMember(memberId) : fail(r.error);
};

export const creditImportOn: typeof Mock.creditImportOn = async () => {
  const r = await call<boolean>('/credit-import-on');
  return r.ok && r.value === true;
};

export const getProfilePage: typeof Mock.getProfilePage = async (_claimed, handle) => {
  const page = await read<{ full: boolean; membersOnly: boolean; profile: ProfileCardRow } | null>(`/profile-page/${encodeURIComponent(handle.replace(/^@/, ''))}`);
  if (!page) return null;
  const member = toMember(page.profile);
  return { member: page.full ? member : { ...member, cardOnly: true }, full: page.full, membersOnly: page.membersOnly };
};

export const getMembersByIds: typeof Mock.getMembersByIds = async (ids) => {
  if (!ids.length) return [];
  return (await read<ProfileCardRow[]>('/members/by-ids', { ids: [...ids] })).map(toMember);
};

const MEMBERS_PAGE = 500;
const MEMBERS_MAX_PAGES = 20;

/** The member directory, 500 at a time; a people group (a set of roles) is applied here, as on Supabase. */
export const getMembers: typeof Mock.getMembers = async (filters = {}) => {
  const args = {
    role: filters.roleId ?? null, category: filters.categoryId ?? null, department: filters.departmentId ?? null,
    query: filters.query?.trim() || null, primary_only: Boolean(filters.primaryOnly), skill: filters.skill?.trim() || null,
  };
  const rows: ProfileCardRow[] = [];
  for (let page = 0; page < MEMBERS_MAX_PAGES; page++) {
    const batch = await read<ProfileCardRow[]>('/members/find', { ...args, skip: page * MEMBERS_PAGE });
    rows.push(...batch);
    if (batch.length < MEMBERS_PAGE) break;
  }
  const seen = new Set<string>();
  const members = rows.filter((r) => !seen.has(r.id) && seen.add(r.id)).map(toMember);
  const wanted = filters.roleIds?.length ? new Set(filters.roleIds) : null;
  if (!wanted) return members;
  const considered = (m: Member) => (filters.primaryOnly ? m.roles.filter((r) => r.rank === 1) : m.roles);
  const primaryIn = (m: Member) => wanted.has(m.roles.find((r) => r.rank === 1)?.roleId ?? '');
  const inGroup = members.filter((m) => considered(m).some((r) => wanted.has(r.roleId)));
  return [...inGroup.filter(primaryIn), ...inGroup.filter((m) => !primaryIn(m))];
};

// Guided setup ---------------------------------------------------------------------------------------------

interface OnboardingRow { done: OnboardingStep[]; skipped: OnboardingStep[]; finishedAt: string | null }
const toProgress = (r: OnboardingRow): OnboardingProgress => onboardingProgress(r.done ?? [], r.skipped ?? [], r.finishedAt ?? undefined);

export const getOnboarding: typeof Mock.getOnboarding = async () => {
  const r = await call<OnboardingRow>('/onboarding/progress');
  return r.ok ? toProgress(r.value) : null;
};

export const saveOnboardingStep: typeof Mock.saveOnboardingStep = async (_claimed, step, data) => {
  const r = await call<OnboardingRow>('/onboarding/step', { body: { step, data: data === null ? {} : toStepData(step, data), skip: data === null } });
  return r.ok ? { ok: true, value: toProgress(r.value) } : fail(r.error);
};

// Settings and your data -----------------------------------------------------------------------------------

export const getMySettings: typeof Mock.getMySettings = async () => {
  const r = await call<SettingsRow | null>('/settings');
  return r.ok && r.value ? toSettings(r.value) : DEFAULT_SETTINGS;
};

export const saveMySettings: typeof Mock.saveMySettings = async (_claimed, settings) => {
  const problems = settingsProblems(settings);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call<SettingsRow>('/settings', { method: 'PUT', body: toSettingsRow(settings) });
  return r.ok ? { ok: true, value: toSettings(r.value) } : fail(r.error);
};

export const exportMyData: typeof Mock.exportMyData = async () => {
  const r = await call<Record<string, unknown>>('/account/export');
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

export const deleteMyAccount: typeof Mock.deleteMyAccount = async (_claimed, confirmHandle) => {
  const r = await call('/account/delete', { body: { confirmHandle } });
  if (!r.ok) return fail(r.error);
  setSessionToken(null);
  return { ok: true, value: true };
};
