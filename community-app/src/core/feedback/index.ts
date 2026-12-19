/**
 * Report a bug (upgrade, switch bug_report_v2, inside Report a Bug) and Suggest a feature (switch feature_suggestions);
 * both off to start (owner, Dec 2026). The bug form gains a category, a severity and up to five screenshots and files;
 * the ideas board lets members post ideas and upvote other members' ideas; the team triages both (audited) from the
 * Feedback triage page. Moderation reports are separate. The preview uses ./mockFeedback.ts.
 */
import { adminStore } from '../api/adminStore';
import { chooseBackend } from '../api/chooseBackend';
import { uploadAdapterFor } from '../api';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { attachmentKind } from './attachments';
import * as cf from './cloudflareFeedback';
import * as mock from './mockFeedback';
import * as live from './supabaseFeedback';
import type { Attachment } from './types';

export * from './types';
export * from './attachments';
export { resetDemoFeedback, demoFeedbackAudit } from './mockFeedback';

const api = chooseBackend({
  fileBugV2: mock.fileBugV2, listTeamBugs: mock.listTeamBugs, triageBug: mock.triageBug, setTeamBugStatus: mock.setTeamBugStatus,
  listIdeas: mock.listIdeas, fileIdea: mock.fileIdea, voteIdea: mock.voteIdea, setIdeaStatus: mock.setIdeaStatus, triageIdea: mock.triageIdea,
  uploadFeedbackFile: mock.uploadFeedbackFile, attachmentLink: mock.attachmentLink,
}, live, cf);
export const { fileBugV2, listTeamBugs, triageBug, setTeamBugStatus, listIdeas, fileIdea, voteIdea, setIdeaStatus, triageIdea, attachmentLink } = api;

/** The new bug form: Report a Bug on and its upgrade on. */
export const bugReportV2On = () => adminStore.isModuleOn('report_bug') && adminStore.isModuleOn('bug_report_v2');
export const suggestionsOn = () => adminStore.isModuleOn('feature_suggestions');

/** Puts one picked file up: a screenshot as a private post image, anything else into feedback-files. */
export async function uploadAttachment(viewer: Viewer, file: File): Promise<WriteResult<Attachment>> {
  const kind = attachmentKind(file);
  if (!kind) return { ok: false, errors: ['That kind of file can’t be attached.'] };
  if (kind.kind === 'file') return api.uploadFeedbackFile(viewer, file, kind.ext);
  try {
    const up = await uploadAdapterFor({ purpose: 'post' }).upload(file, {});
    return { ok: true, value: { bucket: 'post-images', path: up.path ?? up.url, name: file.name.slice(0, 160), mime: file.type, size: file.size } };
  } catch (e) {
    return { ok: false, errors: [e instanceof Error ? e.message : String(e)] };
  }
}
