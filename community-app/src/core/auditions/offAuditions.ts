/** ifc auditions with the Supabase backend: not built there (the community is moving to Cloudflare), so every part reads as off. */
import type * as Mock from './mockAuditions';
import { noSwitches } from './types';

const off = 'tifc auditions runs on the Cloudflare data service.';
export const getAudition: typeof Mock.getAudition = async () => ({ switches: noSwitches(), takesTapes: false, roles: {} });
export const saveAudition: typeof Mock.saveAudition = async () => ({ ok: false, errors: [off] });
export const listReviews: typeof Mock.listReviews = async () => [];
export const saveReview: typeof Mock.saveReview = async () => ({ ok: false, errors: [off] });
export const myCallbacks: typeof Mock.myCallbacks = async () => [];
export const auditionSwitches = noSwitches;
export const auditionApplyCheck: typeof Mock.auditionApplyCheck = () => ({ problem: null, record: () => undefined });
export const auditionProblems: typeof Mock.auditionProblems = () => [];
export const resetDemoAuditions = () => undefined;
export const myAuditions: typeof Mock.myAuditions = async () => [];
export const auditionTrackerOn = () => false;
