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
const PIECE_5 = [
  'getAdminSettings', 'setCommunityModule', 'setSpaceModule', 'updateSpaceSettings', 'getAuditLog', 'addRole', 'setRoleRetired', 'editRole',
  'renameRoleGroup', 'addMember', 'changeMemberSignIn', 'createSpace',
];

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe('VITE_BACKEND=cloudflare', () => {
  it('pieces 1 to 3 have moved: accounts, profiles, the feed, moderation, the Lab, Spaces, invite links and notifications', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const api = await import('./index');
    expect(api.BACKEND).toBe('cloudflare');
    expect(api.IS_LIVE).toBe(true);
    for (const name of [...PIECE_1, ...PIECE_2, ...PIECE_3, ...PIECE_5]) expect(api.MOVED_TO_CLOUDFLARE.has(name), name).toBe(true);
    const cf = await import('./cloudflareApi');
    expect(api.getSessionViewer).toBe(cf.getSessionViewer);
  });

  it('piece 4: messages, the Lounge chat, chat reports and support answer from the data service; the rest refuses plainly', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const collab = await import('../collab/index');
    const cfCollab = await import('../collab/cloudflareCollab');
    for (const name of ['canMessage', 'listConversations', 'getConversation', 'sendMessage', 'markConversationRead', 'archiveConversation', 'blockedMembers',
      'setBlocked', 'listLounge', 'postLounge', 'hideLounge', 'reportMessage', 'chatReportQueue', 'resolveChatReport'] as const) {
      expect(collab[name], name).toBe(cfCollab[name]);
    }
    expect(collab.COLLAB_IS_DEMO).toBe(false);
    await expect(collab.listJobs({ member: null, spaceIds: [], labApplication: 'not_applied' } as never)).rejects.toBeInstanceOf((await import('./chooseBackend')).NotOnCloudflareYet);
    expect(() => collab.resetDemoCollab()).not.toThrow();
    const ops = await import('../operations/index');
    const cfOps = await import('../operations/cloudflareOperations');
    for (const name of ['getHelpPage', 'listMySupportChats', 'getSupportChat', 'startSupportChat', 'sendSupportMessage', 'supportInbox', 'fileBugReport',
      'listBugReports', 'setBugReportStatus', 'getSupportSettings', 'saveSupportSettings'] as const) {
      expect(ops[name], name).toBe(cfOps[name]);
    }
    for (const name of ['listTrash', 'trashItem', 'restoreItem', 'purgeItem', 'listMemberInvites', 'reportClientError', 'getSiteHealth', 'saveRetentionSettings', 'runUpkeepNow'] as const) {
      expect(ops[name], name).toBe(cfOps[name]);
    }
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
