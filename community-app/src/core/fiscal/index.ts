/**
 * Fiscal Sponsorship module (Joey, 2026-11-16). Starts switched off (Admin, Modules); while off only the Super Admin
 * sees it. The preview uses ./mockFiscal.ts; with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockFiscal';
import * as live from './supabaseFiscal';

export * from './types';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const FISCAL_IS_DEMO = BACKEND !== 'supabase';
export const fiscalAccess = api.fiscalAccess;
export const getFiscalSettings = api.getFiscalSettings;
export const listFiscalProjects = api.listFiscalProjects;
export const getFiscalProject = api.getFiscalProject;
export const myFiscalApplications = api.myFiscalApplications;
export const reviewFiscalApplications = api.reviewFiscalApplications;
export const submitFiscalApplication = api.submitFiscalApplication;
export const withdrawFiscalApplication = api.withdrawFiscalApplication;
export const decideFiscalApplication = api.decideFiscalApplication;
export const updateFiscalProject = api.updateFiscalProject;
export const saveFiscalSettings = api.saveFiscalSettings;
export const startFiscalDonation = api.startFiscalDonation;
export const resetDemoFiscal = mock.resetDemoFiscal;
