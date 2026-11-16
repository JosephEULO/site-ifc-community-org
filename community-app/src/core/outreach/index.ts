/**
 * Outreach (Services builder, Joey 2026-11-16): the newsletter (Brevo), phone and browser notifications (OneSignal)
 * and the outside services' settings. Each is a switch in Admin, Modules, off until its keys are saved. The preview
 * uses ./mockOutreach.ts (nothing is sent); with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockOutreach';
import * as live from './supabaseOutreach';

export * from './types';
const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const OUTREACH_IS_DEMO = BACKEND !== 'supabase';
export const newsletterAdminStatus = api.newsletterAdminStatus;
export const saveNewsletterDraft = api.saveNewsletterDraft;
export const deleteNewsletterDraft = api.deleteNewsletterDraft;
export const sendNewsletterTest = api.sendNewsletterTest;
export const sendNewsletter = api.sendNewsletter;
export const cancelNewsletter = api.cancelNewsletter;
export const myNewsletter = api.myNewsletter;
export const setNewsletterOptIn = api.setNewsletterOptIn;
export const unsubscribeNewsletter = api.unsubscribeNewsletter;
export const newsletterSignupConfig = api.newsletterSignupConfig;
export const signUpForNewsletter = api.signUpForNewsletter;
export const confirmNewsletterSignup = api.confirmNewsletterSignup;
export const newsletterVisitors = api.newsletterVisitors;
export const removeNewsletterVisitor = api.removeNewsletterVisitor;
export const newsletterCardChoices = api.newsletterCardChoices;
export const setNewsletterCards = api.setNewsletterCards;
export const newsletterAdminCards = api.newsletterAdminCards;
export const lastDemoConfirmToken = mock.lastDemoConfirmToken;
export const serviceSettings = api.serviceSettings;
export const saveServiceSettings = api.saveServiceSettings;
export const pushConfig = api.pushConfig;
export const setPushOptIn = api.setPushOptIn;
export const pushAdminStatus = api.pushAdminStatus;
export const resetDemoOutreach = mock.resetDemoOutreach;
export const setDemoServiceKeys = mock.setDemoServiceKeys;
