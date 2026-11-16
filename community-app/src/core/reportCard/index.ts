/**
 * Distributor report card module (Joey's build queue, 2026-11-16). A switch in Admin, Modules; members only. The preview
 * uses ./mockReportCard.ts; with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockReportCard';
import * as live from './supabaseReportCard';

export * from './types';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const REPORT_CARD_IS_DEMO = BACKEND !== 'supabase';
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
