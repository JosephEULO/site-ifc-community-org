/**
 * The free AI switcher: one door for the screens. The preview uses ./mock.ts; with VITE_BACKEND=cloudflare the data
 * service answers (./cloudflare.ts, migration 0031). No Supabase version: no new Supabase work while the community moves
 * to Cloudflare, so on Supabase the card says it needs the data service.
 */
import { t } from '@/core/i18n';
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mock';
import * as cf from './cloudflare';

export * from './types';
export { restDemoAi, setDemoAiUsage } from './mock';

const supabase: typeof mock = {
  aiFailoverStatus: async () => null,
  saveAiFailover: async () => ({ ok: false, errors: [t('admin:AiFailoverCard.needsDataService')] }),
  wakeAiFailover: async () => ({ ok: false, errors: [t('admin:AiFailoverCard.needsDataService')] }),
  setAiTestSpace: async () => ({ ok: false, errors: [t('admin:AiFailoverCard.needsDataService')] }),
  resetDemoAiFailover: () => undefined,
  restDemoAi: () => undefined,
  setDemoAiUsage: () => undefined,
};
const api = chooseBackend(mock, supabase, cf as Partial<typeof mock>);

export const aiFailoverStatus = api.aiFailoverStatus;
export const saveAiFailover = api.saveAiFailover;
export const wakeAiFailover = api.wakeAiFailover;
export const setAiTestSpace = api.setAiTestSpace;
export const resetDemoAiFailover = api.resetDemoAiFailover;
