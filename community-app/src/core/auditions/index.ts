/** ifc auditions: one door for the screens (the preview's demo, or the Cloudflare data service). */
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mockAuditions';
import * as off from './offAuditions';
import * as cf from './cloudflareAuditions';

export * from './types';
const api = chooseBackend(mock as typeof mock, off as unknown as typeof mock, { ...cf, auditionSwitches: mock.auditionSwitches, auditionProblems: mock.auditionProblems } as Partial<typeof mock>);

export const getAudition = api.getAudition;
export const saveAudition = api.saveAudition;
export const listReviews = api.listReviews;
export const saveReview = api.saveReview;
export const myCallbacks = api.myCallbacks;
/** The five switches as this browser has them (Admin > Modules). */
export const auditionSwitches = api.auditionSwitches;
/** A poster's details checked before saving (the data service checks again). */
export const auditionProblems = api.auditionProblems;
