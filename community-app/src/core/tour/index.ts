/**
 * Guided tour (switch guided_tour) and link descriptions (switch link_hints), both off to start (owner, Dec 2026). The
 * stops and words live in the app (./types.ts, locales tour.json); the member's place and Settings choices are kept by
 * the data service (cloudflare/data/src/modules/tour.js). The preview uses ./mockTour.ts.
 */
import { adminStore } from '../api/adminStore';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareTour';
import * as mock from './mockTour';
import * as live from './supabaseTour';
import { TOUR_STOPS } from './types';

export * from './types';
export { resetDemoTour, demoToursFinished } from './mockTour';

const api = chooseBackend({ getTourState: mock.getTourState, saveTourState: mock.saveTourState }, live, cf);
export const { getTourState, saveTourState } = api;

export const tourOn = () => adminStore.isModuleOn('guided_tour');
export const hintsOn = () => adminStore.isModuleOn('link_hints');

/** The stops shown right now: a stop about a switched-off feature is left out. */
export const activeStops = () => TOUR_STOPS.filter((s) => !('needsAny' in s) || s.needsAny.some((id) => adminStore.isModuleOn(id as never)));

/**
 * Pages the tour never shows on: the welcome steps, joining and sign-in (a new member is signed in while still on the
 * join page; WELCOME-001), and the policy pages.
 */
export const pathSkipsTour = (path: string) => ['/welcome', '/join', '/accept-invite', '/auth/callback', '/sign-in', '/forgot-password', '/reset-password', '/code-of-conduct', '/terms', '/privacy', '/invite', '/r/'].some((p) => path === p || path.startsWith(p.endsWith('/') ? p : `${p}/`) || path.startsWith(`${p}?`));
