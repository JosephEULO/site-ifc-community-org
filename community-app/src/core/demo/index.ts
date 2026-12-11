/**
 * Demo Content module (Joey, 2026-11-16). The Super Admin switches it on and off in Admin, Modules: it starts on in the
 * preview and off on staging and the live site. On the site, demo people are AI accounts in the database that reply in
 * character; the preview's copy is ./content.ts. Off hides everything; "Remove demo content" deletes it for good.
 */
import { adminStore } from '../api/adminStore';
import * as mock from './mockDemo';
import * as live from './supabaseDemo';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareDemo';

export { DEMO_CASTING_CALLS, DEMO_EVENTS, DEMO_MEMBERS, DEMO_PROJECTS, DEMO_SPACES, DEMO_SPOTLIGHT } from './content';
export type { DemoRemoved } from './mockDemo';

export function demoOn(): boolean {
  return adminStore.isModuleOn('demo_content');
}

// With VITE_BACKEND=cloudflare the data service answers (pieces 9 and 10).
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as unknown as Partial<typeof mock>);
export const removeDemoContent = api.removeDemoContent;
