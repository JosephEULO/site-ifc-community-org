/**
 * The Projects page extras (Joey's mockup 08, 2026-11-16): stages, genre, format, place, need tags, Interested follows,
 * saved projects, Featured picks and Create a Project. The preview uses ./mockProjectsDir.ts; with VITE_BACKEND=supabase
 * the database answers.
 */
import * as mock from './mockProjectsDir';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareProjectsDir';
import * as live from './supabaseProjectsDir';

export * from './types';
// With VITE_BACKEND=cloudflare the data service answers (piece 6).
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as Partial<typeof mock>);
export const getProjectDirectory = api.getProjectDirectory;
export const canCreateProjects = api.canCreateProjects;
export const createProjectFull = api.createProjectFull;
export const saveProjectDetails = api.saveProjectDetails;
export const toggleProjectInterest = api.toggleProjectInterest;
export const toggleProjectBookmark = api.toggleProjectBookmark;
export const saveFeaturedProjects = api.saveFeaturedProjects;
export const getProjectAllowance = api.getProjectAllowance;
export const reportProject = api.reportProject;
export const getProjectReportQueue = api.getProjectReportQueue;
export const resolveProjectReport = api.resolveProjectReport;
export const setProjectHidden = api.setProjectHidden;
export const getProjectReviewState = api.getProjectReviewState;
export const uploadLookbook = api.uploadLookbook;
export const lookbookLink = api.lookbookLink;
export const getProjectSettings = api.getProjectSettings;
export const saveProjectSettings = api.saveProjectSettings;
export { resetDemoProjectsDir } from './mockStore';
