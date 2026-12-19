/**
 * Account hibernation (switch account_hibernation, off to start; owner, Dec 2026): members inactive for INACTIVE_DAYS
 * are warned, then hidden from the community (data kept) until they sign in again. The Super Admin sees counts and can
 * exempt or wake a member. The preview uses ./mockHibernation.ts; the rules are in ./types.ts and
 * cloudflare/data/src/modules/hibernation.js.
 */
import { adminStore } from '../api/adminStore';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareHibernation';
import * as mock from './mockHibernation';
import * as live from './supabaseHibernation';

export * from './types';
export { resetDemoHibernation, demoHibernationAudit, demoHibernate } from './mockHibernation';

const api = chooseBackend({ getHibernationBoard: mock.getHibernationBoard, wakeMember: mock.wakeMember, setExempt: mock.setExempt }, live, cf);
export const { getHibernationBoard, wakeMember, setExempt } = api;

export const hibernationOn = () => adminStore.isModuleOn('account_hibernation');
