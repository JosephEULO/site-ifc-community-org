/**
 * Demo Content module (Joey, 2026-11-16). The Super Admin switches it on and off in Admin, Modules: it starts on in the
 * preview and off on staging and the live site. On the site, demo people are AI accounts in the database that reply in
 * character; the preview's copy is ./content.ts. Off hides everything; "Remove demo content" deletes it for good.
 */
import { BACKEND } from '../api/backend';
import { adminStore } from '../api/adminStore';
import * as mock from './mockDemo';
import * as live from './supabaseDemo';

export { DEMO_CASTING_CALLS, DEMO_EVENTS, DEMO_MEMBERS, DEMO_PROJECTS, DEMO_SPACES, DEMO_SPOTLIGHT } from './content';
export type { DemoRemoved } from './mockDemo';

export function demoOn(): boolean {
  return adminStore.isModuleOn('demo_content');
}

const api = (BACKEND === 'supabase' ? live : mock) as typeof mock;
export const removeDemoContent = api.removeDemoContent;
