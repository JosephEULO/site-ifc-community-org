/** Supabase has no bug report upgrade or ideas board: they are Cloudflare data service features. */
import type * as Mock from './mockFeedback';

const no = async () => ({ ok: false as const, errors: ['This needs the new data service.'] });
export const fileBugV2: typeof Mock.fileBugV2 = no;
export const listTeamBugs: typeof Mock.listTeamBugs = async () => null;
export const triageBug: typeof Mock.triageBug = no;
export const setTeamBugStatus: typeof Mock.setTeamBugStatus = no;
export const listIdeas: typeof Mock.listIdeas = async () => [];
export const fileIdea: typeof Mock.fileIdea = no;
export const voteIdea: typeof Mock.voteIdea = no;
export const setIdeaStatus: typeof Mock.setIdeaStatus = no;
export const triageIdea: typeof Mock.triageIdea = no;
export const uploadFeedbackFile: typeof Mock.uploadFeedbackFile = no;
export const attachmentLink: typeof Mock.attachmentLink = async () => null;
