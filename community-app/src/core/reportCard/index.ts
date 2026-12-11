/**
 * Distributor report card module (Joey's build queue, 2026-11-16). A switch in Admin, Modules; members only. The preview
 * uses ./mockReportCard.ts; with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockReportCard';
import * as live from './supabaseReportCard';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareReportCard';

export * from './types';
// With VITE_BACKEND=cloudflare the data service answers (pieces 9 and 10).
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as unknown as Partial<typeof mock>);
export const REPORT_CARD_IS_DEMO = BACKEND !== 'supabase' && BACKEND !== 'cloudflare';
export const reportCardAccess = api.reportCardAccess;
export const getReportCardGuide = api.getReportCardGuide;
export const listReportCardCompanies = api.listReportCardCompanies;
export const getReportCardCompany = api.getReportCardCompany;
export const listReportCardReviews = api.listReportCardReviews;
export const addReportCardCompany = api.addReportCardCompany;
export const saveReportCardReview = api.saveReportCardReview;
export const deleteReportCardReview = api.deleteReportCardReview;
export const setReportCardReviewHidden = api.setReportCardReviewHidden;
export const updateReportCardCompany = api.updateReportCardCompany;
export const saveReportCardGuide = api.saveReportCardGuide;
export const resetDemoReportCard = mock.resetDemoReportCard;
