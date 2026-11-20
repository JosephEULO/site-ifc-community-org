/**
 * Admin and operations (milestone 7): one door for the screens. The preview uses the demo (./mockOperations.ts:
 * no email is sent, and the Support helper is a scripted demo); with VITE_BACKEND=supabase the database and the Edge
 * Functions answer instead.
 */
import { BACKEND } from '../api/backend';
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mockOperations';
import * as live from './supabaseOperations';
import * as cf from './cloudflareOperations';

export * from './types';
export { DRAFT_HELP_TEXT, draftHelpText } from './helpText';

// With VITE_BACKEND=cloudflare, the support chat, inbox, settings, Help page and bug reports come from the data service
// (piece 4). The rest of Admin refuses plainly until its piece moves; page errors are dropped quietly until then, so a
// refusal can never set off another error report.
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, { ...cf, reportClientError: async () => {}, resetDemoOperations: () => {} } as Partial<typeof mock>);

/** True in the claude.ai preview, where the Support helper is a scripted demo and no email is sent. */
export const OPERATIONS_ARE_DEMO = BACKEND !== 'supabase' && BACKEND !== 'cloudflare';
export const DEMO_HELPER_LABEL = mock.DEMO_HELPER_LABEL;
export const demoHelperLabel = mock.demoHelperLabel;

export const listTrash = api.listTrash;
export const trashItem = api.trashItem;
export const restoreItem = api.restoreItem;
export const purgeItem = api.purgeItem;
export const listMemberInvites = api.listMemberInvites;
export const resendMemberInvite = api.resendMemberInvite;
export const cancelMemberInvite = api.cancelMemberInvite;
export const acceptMemberInvite = api.acceptMemberInvite;
export const ACCEPT_INVITE_DEMO = mock.ACCEPT_INVITE_DEMO;
export const acceptInviteDemo = mock.acceptInviteDemo;
export const reportClientError = api.reportClientError;
export const getSiteHealth = api.getSiteHealth;
export const saveRetentionSettings = api.saveRetentionSettings;
export const runUpkeepNow = api.runUpkeepNow;
export const getHelpPage = api.getHelpPage;
export const listMySupportChats = api.listMySupportChats;
export const getSupportChat = api.getSupportChat;
export const startSupportChat = api.startSupportChat;
export const sendSupportMessage = api.sendSupportMessage;
export const askForPerson = api.askForPerson;
export const handBackToHelper = api.handBackToHelper;
export const closeSupportChat = api.closeSupportChat;
export const supportInbox = api.supportInbox;
export const fileBugReport = api.fileBugReport;
export const listBugReports = api.listBugReports;
export const setBugReportStatus = api.setBugReportStatus;
export const getSupportSettings = api.getSupportSettings;
export const saveSupportSettings = api.saveSupportSettings;
export const resetDemoOperations = api.resetDemoOperations;

/** What a trash entry's kind is called on screen. */
export const TRASH_KIND_LABEL: Record<import('./types').TrashKind, string> = {
  space: 'Space', event: 'Event', project: 'Project', post: 'Post', comment: 'Comment', member: 'Member',
};
