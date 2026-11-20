/**
 * The backend switch with VITE_BACKEND=cloudflare: moved functions answer from the data service, and the rest refuse
 * plainly instead of reaching Supabase. The lists below are pieces 1 and 2 of App-Switch-Map.md; each later piece adds its own.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const PIECE_1 = [
  'signUp', 'signIn', 'signOut', 'startOAuth', 'connectSignInMethod', 'requestPasswordReset', 'setNewPassword', 'changeEmail',
  'getAccountSession', 'onAccountSessionChange', 'getSessionViewer', 'getOnboarding', 'saveOnboardingStep', 'getMySettings', 'saveMySettings',
  'exportMyData', 'deleteMyAccount', 'updateProfile', 'changeHandle', 'saveProfileSkills', 'saveProfileCardOrder', 'saveProfileLayout',
  'creditImportOn', 'getProfilePage', 'getMembersByIds', 'getMembers', 'startEmailCode', 'verifyEmailCode',
];
const PIECE_2 = [
  'getFeed', 'getOlderPosts', 'getPost', 'createPost', 'addComment', 'toggleReaction', 'editPost', 'editComment', 'setPostHidden', 'setPostPinned',
  'setCommentHidden', 'findMentionCandidates', 'removeMyTag', 'reportContent', 'getModerationQueue', 'resolveReport', 'getMyApplication',
  'getApplyState', 'submitApplication', 'reviewApplication', 'listApplications', 'getDecisionLog', 'getEmailDelivery', 'getLabEmails', 'setModerator',
];
const PIECE_3 = [
  'getSpaces', 'getSpace', 'joinSpace', 'leaveSpace', 'getSpaceMembers', 'getSpaceInvites', 'createSpaceInvite', 'revokeSpaceInvite', 'previewSpaceInvite',
  'acceptSpaceInvite', 'setPageAbout', 'setPageShowAvatar', 'setMemberShowAvatar', 'getNotifications', 'getUnreadNotificationCount', 'markNotificationsRead',
];

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe('VITE_BACKEND=cloudflare', () => {
  it('pieces 1 to 3 have moved: accounts, profiles, the feed, moderation, the Lab, Spaces, invite links and notifications', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const api = await import('./index');
    expect(api.BACKEND).toBe('cloudflare');
    expect(api.IS_LIVE).toBe(true);
    for (const name of [...PIECE_1, ...PIECE_2, ...PIECE_3]) expect(api.MOVED_TO_CLOUDFLARE.has(name), name).toBe(true);
    const cf = await import('./cloudflareApi');
    expect(api.getSessionViewer).toBe(cf.getSessionViewer);
  });

  it('anything not moved yet refuses with a clear message, never quietly reaching Supabase or the demo data', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const api = await import('./index');
    await expect(api.getEvents()).rejects.toBeInstanceOf(api.NotOnCloudflareYet);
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
