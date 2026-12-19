/**
 * The Community Code of Conduct (switch code_of_conduct, off to start; owner, Dec 2026). While it's on, every signed-in
 * member, new or existing, who hasn't agreed to the current version sees the Kindness Code card as a pop-up (KindnessGate,
 * KC-001), ticks "I've read The Collective Kindness Code and agree to follow it" and presses Agree before using the community. The
 * text is one file, src/legal/code-of-conduct.md: swap it to change the wording, and change its "Version:" line to ask
 * everyone again (the data service's CONDUCT_VERSION must match; a test checks). The Super Admin sees counts only: how
 * many agreed to each version, and the welcome funnel. The preview uses ./mockConduct.ts.
 */
import conductSource from '@/legal/code-of-conduct.md?raw';
import { adminStore } from '../api/adminStore';
import { chooseBackend } from '../api/chooseBackend';
import { versionOf } from '../legal';
import * as cf from './cloudflareConduct';
import * as mock from './mockConduct';
import * as live from './supabaseConduct';

export type { ConductStatus, WelcomeFunnel } from './mockConduct';
export { resetDemoConduct, seedDemoConduct } from './mockConduct';

/** The text members read, and the version they agree to (from the file's "Version:" line). */
export const CONDUCT = { source: conductSource, version: versionOf(conductSource) } as const;
/** Where the agreement screen lives, and the public page anyone can read. */
export const AGREE_PATH = '/welcome/code-of-conduct';
export const CONDUCT_PATH = '/code-of-conduct';

/** Whether the Code of Conduct is switched on. */
export const conductOn = () => adminStore.isModuleOn('code_of_conduct');

const api = chooseBackend(
  { getConductStatus: mock.getConductStatus, agreeToConduct: mock.agreeToConduct, getWelcomeFunnel: mock.getWelcomeFunnel },
  live, cf,
);
export const getConductStatus = api.getConductStatus;
export const agreeToConduct = api.agreeToConduct;
export const getWelcomeFunnel = api.getWelcomeFunnel;

/**
 * Pages a member who still has to agree may open: the agreement itself, the Code and the policies to read, sign-in and
 * sign-out pages, Settings (to delete an account or change language) and Help. Everything else sends them to agree.
 */
const OPEN_PATHS = [AGREE_PATH, CONDUCT_PATH, '/terms-of-service', '/privacy-policy', '/account-deletion', '/sign-in', '/join',
  '/forgot-password', '/reset-password', '/auth/callback', '/accept-invite', '/settings', '/help', '/support', '/unsubscribe'];
export function pathSkipsConduct(pathname: string): boolean {
  return OPEN_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'));
}
