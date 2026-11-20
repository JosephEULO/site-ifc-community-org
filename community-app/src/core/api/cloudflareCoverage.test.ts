/**
 * The backend switch with VITE_BACKEND=cloudflare: moved functions answer from the data service, and the rest refuse
 * plainly instead of reaching Supabase. The list below is piece 1 of App-Switch-Map.md; each later piece adds its own.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const PIECE_1 = [
  'signUp', 'signIn', 'signOut', 'startOAuth', 'connectSignInMethod', 'requestPasswordReset', 'setNewPassword', 'changeEmail',
  'getAccountSession', 'onAccountSessionChange', 'getSessionViewer', 'getOnboarding', 'saveOnboardingStep', 'getMySettings', 'saveMySettings',
  'exportMyData', 'deleteMyAccount', 'updateProfile', 'changeHandle', 'saveProfileSkills', 'saveProfileCardOrder', 'saveProfileLayout',
  'creditImportOn', 'getProfilePage', 'getMembersByIds', 'getMembers', 'startEmailCode', 'verifyEmailCode',
];

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe('VITE_BACKEND=cloudflare', () => {
  it('piece 1 has moved: sign-in, accounts, profiles, setup, settings and the member list', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const api = await import('./index');
    expect(api.BACKEND).toBe('cloudflare');
    expect(api.IS_LIVE).toBe(true);
    for (const name of PIECE_1) expect(api.MOVED_TO_CLOUDFLARE.has(name), name).toBe(true);
    const cf = await import('./cloudflareApi');
    expect(api.getSessionViewer).toBe(cf.getSessionViewer);
  });

  it('anything not moved yet refuses with a clear message, never quietly reaching Supabase or the demo data', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const api = await import('./index');
    await expect(api.getFeed({ member: null, spaceIds: [], labApplication: 'not_applied' })).rejects.toBeInstanceOf(api.NotOnCloudflareYet);
    await expect(api.getEvents()).rejects.toThrow(/hasn’t moved/);
  });

  it('the default stays the preview, and supabase stays supabase', async () => {
    vi.resetModules();
    expect((await import('./backend')).BACKEND).toBe('mock');
    vi.stubEnv('VITE_BACKEND', 'supabase');
    vi.resetModules();
    const b = await import('./backend');
    expect(b.BACKEND).toBe('supabase');
    expect(b.IS_LIVE).toBe(true);
  });
});
