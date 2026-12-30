/**
 * The backend switch with VITE_BACKEND=cloudflare: moved functions answer from the data service, and the rest refuse
 * plainly instead of reaching Supabase. The lists below are pieces 1 and 2 of App-Switch-Map.md; each later piece adds its own.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const PIECE_1 = [
  'signUp', 'signIn', 'signOut', 'startOAuth', 'connectSignInMethod', 'requestPasswordReset', 'setNewPassword', 'changeEmail',
  'getAccountSession', 'onAccountSessionChange', 'getSessionViewer', 'getOnboarding', 'saveOnboardingStep', 'getMySettings', 'saveMySettings',
  'exportMyData', 'deleteMyAccount', 'updateProfile', 'changeHandle', 'getHandleRules', 'saveProfileSkills', 'saveProfileCardOrder', 'saveProfileLayout',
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
const PIECE_11_EXTRAS = ['findCredits', 'getCommunityStats', 'listAllMembers'];
const PIECE_11_MEDIA = ['uploadAdapterFor', 'getSignedUrlCache', 'checkVideoLink', 'setMemberPicture', 'setSpacePicture'];
const PIECE_5 = [
  'getAdminSettings', 'setCommunityModule', 'setSpaceModule', 'updateSpaceSettings', 'getAuditLog', 'addRole', 'setRoleRetired', 'editRole',
  'renameRoleGroup', 'addMember', 'changeMemberSignIn', 'createSpace', 'setModuleAccess',
];

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe('piece 6 with VITE_BACKEND=cloudflare', () => {
  it('events, projects, the community module and RSVPs answer from the data service', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const api = await import('./index');
    const cfEventsDir = await import('../eventsDir/cloudflareEventsDir');
    for (const name of ['getEvents', 'getSpaceEvents', 'createEvent', 'updateEvent', 'setEventPicture'] as const) expect(api[name], name).toBe(cfEventsDir[name]);
    const eventsDir = await import('../eventsDir/index');
    expect(eventsDir.getEventDirectory).toBe(cfEventsDir.getEventDirectory);
    const projectsDir = await import('../projectsDir/index');
    expect(projectsDir.getProjectDirectory).toBe((await import('../projectsDir/cloudflareProjectsDir')).getProjectDirectory);
    const community = await import('../community/index');
    const cfCommunity = await import('../community/cloudflareCommunity');
    const cfRsvp = await import('../community/cloudflareEvents');
    expect(community.search).toBe(cfCommunity.search);
    expect(community.listResources).toBe(cfCommunity.listResources);
    expect(community.setRsvp).toBe(cfRsvp.setRsvp);
    expect(community.COMMUNITY_IS_DEMO).toBe(false);
  });

  it('piece 7: Challenges answer from the data service', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const challenges = await import('../challenges/index');
    const cf = await import('../challenges/cloudflareChallenges');
    for (const name of ['listChallenges', 'getChallenge', 'listChallengeEntries', 'saveChallenge', 'submitChallengeEntry'] as const) expect(challenges[name], name).toBe(cf[name]);
    expect(challenges.CHALLENGES_ARE_DEMO).toBe(false);
  });

  it('piece 8: Live sessions and Meetings answer from the data service', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const live = await import('../live/index');
    const cf = await import('../live/cloudflareLive');
    for (const name of ['liveAccess', 'liveNow', 'startSession', 'endSession', 'postLiveMessage', 'scheduleMeeting', 'startMeeting'] as const) expect(live[name], name).toBe(cf[name]);
    expect(live.LIVE_IS_DEMO).toBe(false);
  });

  it('pieces 9 and 10: outreach, the report card, SparkScore, perks and demo clean-up answer from the data service', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const outreach = await import('../outreach/index');
    expect(outreach.newsletterAdminStatus).toBe((await import('../outreach/cloudflareOutreach')).newsletterAdminStatus);
    expect(outreach.OUTREACH_IS_DEMO).toBe(false);
    const reportCard = await import('../reportCard/index');
    expect(reportCard.listReportCardCompanies).toBe((await import('../reportCard/cloudflareReportCard')).listReportCardCompanies);
    expect((await import('../memberScore/index')).getMyMemberScore).toBe((await import('../memberScore/cloudflareMemberScore')).getMyMemberScore);
    expect((await import('../perks/index')).listPerks).toBe((await import('../perks/cloudflarePerks')).listPerks);
    expect((await import('../demo/index')).removeDemoContent).toBe((await import('../demo/cloudflareDemo')).removeDemoContent);
  });

  it('piece 9: the AI guides, languages and translation answer from the data service', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const guide = await import('../guide/index');
    const cf = await import('../guide/cloudflareGuide');
    for (const name of ['guideOverview', 'saveGuide', 'chatWithGuide', 'guideProfile'] as const) expect(guide[name], name).toBe(cf[name]);
    expect(guide.GUIDE_IS_DEMO).toBe(false);
    expect((await import('../languages/index')).getLanguageConfig).toBe((await import('../languages/cloudflareLanguages')).getLanguageConfig);
    expect((await import('../translate/index')).rememberText).toBe((await import('../translate/cloudflareTranslate')).rememberText);
  });
});

describe('VITE_BACKEND=cloudflare', () => {
  it('pieces 1 to 3 have moved: accounts, profiles, the feed, moderation, the Lab, Rooms, invite links and notifications', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const api = await import('./index');
    expect(api.BACKEND).toBe('cloudflare');
    expect(api.IS_LIVE).toBe(true);
    for (const name of [...PIECE_1, ...PIECE_2, ...PIECE_3, ...PIECE_5, ...PIECE_11_MEDIA, ...PIECE_11_EXTRAS]) expect(api.MOVED_TO_CLOUDFLARE.has(name), name).toBe(true);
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
    // Piece 6 moved the rest of collab: projects, casting calls, jobs, applications and films.
    for (const name of ['listJobs', 'listCastingCalls', 'getProjectDetail', 'listFilms', 'getInsightFilm'] as const) expect(collab[name], name).toBe(cfCollab[name]);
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
    // Every api function has moved now (piece 11), so this checks the gap rule itself on a stand-in module.
    const { chooseBackend, NotOnCloudflareYet } = await import('./chooseBackend');
    const picked = chooseBackend({ notYet: async () => 'demo', label: 'x' }, { notYet: async () => 'supabase', label: 'x' }, {});
    await expect(picked.notYet()).rejects.toBeInstanceOf(NotOnCloudflareYet);
    await expect(picked.notYet()).rejects.toThrow(/hasn’t moved/);
    expect(picked.label).toBe('x');
    const api = await import('./index');
    expect(api.MOVED_TO_CLOUDFLARE.has('getCommunityStats')).toBe(true);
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
