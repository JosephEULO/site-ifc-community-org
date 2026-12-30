/**
 * The Community Code of Conduct (switch code_of_conduct, off to start; owner, Dec 2026). While it's on, every signed-in
 * member, new or existing, who hasn't agreed to the current version sees the Kindness Code card as a pop-up (KindnessGate,
 * KC-001), ticks "I've read The Collective Kindness Code and agree to follow it" and presses Agree before using the community.
 *
 * Two versions (KC-002): Version 1 (src/legal/code-of-conduct-v1.md, word for word what members first agreed to) while the
 * switch kindness_code_v2 is off, and Version 2 (src/legal/code-of-conduct.md) while it's on. Each file's "Version:" line
 * must match the data service's CONDUCT_VERSION_V1 / CONDUCT_VERSION_V2 (a test checks). Turning Version 2 on asks every
 * member who agreed to Version 1 once more, at their next sign-in (the same card, with an "updated" intro). The Super Admin
 * sees counts only: how many agreed to each version, and the welcome funnel. The preview uses ./mockConduct.ts.
 */
import conductV2Source from '@/legal/code-of-conduct.md?raw';
import conductV1Source from '@/legal/code-of-conduct-v1.md?raw';
import { adminStore } from '../api/adminStore';
import { chooseBackend } from '../api/chooseBackend';
import { versionOf } from '../legal';
import * as cf from './cloudflareConduct';
import * as mock from './mockConduct';
import * as live from './supabaseConduct';

export type { ConductStatus, WelcomeFunnel } from './mockConduct';
export { resetDemoConduct, seedDemoConduct } from './mockConduct';

/** Each version's text and number (from the file's "Version:" line). */
export const CONDUCT_V1 = { source: conductV1Source, version: versionOf(conductV1Source) } as const;
export const CONDUCT_V2 = { source: conductV2Source, version: versionOf(conductV2Source) } as const;
/** Whether Version 2 is switched on (it folds under code_of_conduct). */
export const conductV2On = () => adminStore.isModuleOn('kindness_code_v2');
/** The text members read now, and the version they agree to: Version 2 while kindness_code_v2 is on, else Version 1. */
export const currentConduct = () => (conductV2On() ? CONDUCT_V2 : CONDUCT_V1);
/** Where the agreement screen lives, and the public page anyone can read. */
export const AGREE_PATH = '/welcome/code-of-conduct';
export const CONDUCT_PATH = '/code-of-conduct';

/** Whether the Code of Conduct is switched on. */
export const conductOn = () => adminStore.isModuleOn('code_of_conduct');
/**
 * Whether the agree screen is shown as four short cards (KC-004, switch kindness_cards_split, off; it folds under
 * code_of_conduct). Layout only: the words, the one tick box and the version agreed to are the same as the single card.
 */
export const kindnessCardsSplitOn = () => adminStore.isModuleOn('kindness_cards_split');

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
