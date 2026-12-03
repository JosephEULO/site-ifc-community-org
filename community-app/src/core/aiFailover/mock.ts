/**
 * DEMO free AI switcher for the claude.ai preview: the same rules as the data service, kept in this tab only. Nothing is
 * sent anywhere; Gemini and Groq show as connected so the card can be tried.
 */
import { buildViewer } from '../api/mockApi';
import { adminStore } from '../api/adminStore';
import { isSuperAdmin } from '../permissions';
import { t } from '@/core/i18n';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { DEFAULT_MODELS, FREE_AI_IDS, KEY_NAMES, MODEL_PATTERNS, type AiFailoverPatch, type AiFailoverStatus, type FreeAiId } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 120;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const fail = <T,>(message: string): Promise<WriteResult<T>> => delay({ ok: false, errors: [message] });

interface State { order: FreeAiId[]; skipped: FreeAiId[]; allowPaid: boolean; models: Record<FreeAiId, string>; resting: Partial<Record<FreeAiId, string>> }
const fresh = (): State => ({ order: [...FREE_AI_IDS], skipped: [], allowPaid: false, models: { ...DEFAULT_MODELS }, resting: {} });
let state = fresh();
const DEMO_CONNECTED: ReadonlySet<FreeAiId> = new Set(['gemini', 'groq']);

const view = (): AiFailoverStatus => {
  const now = new Date().toISOString();
  return {
    on: adminStore.isModuleOn('ai_failover'),
    allowPaid: state.allowPaid,
    providers: state.order.map((id) => {
      const until = state.resting[id] && state.resting[id]! > now ? state.resting[id]! : null;
      return { id, model: state.models[id], on: !state.skipped.includes(id), connected: DEMO_CONNECTED.has(id), keyNames: KEY_NAMES[id], restingUntil: until, reason: until ? 'limit' : null, lastUsedAt: null };
    }),
    paid: [{ id: 'anthropic', connected: false }, { id: 'openai', connected: false }],
    log: [],
  };
};

export function aiFailoverStatus(claimed: Viewer): Promise<AiFailoverStatus | null> {
  return delay(isSuperAdmin(trusted(claimed)) ? view() : null);
}

export function saveAiFailover(claimed: Viewer, patch: AiFailoverPatch): Promise<WriteResult<AiFailoverStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(t('admin:AiFailoverCard.onlySuperAdmin'));
  const next: State = { ...state, models: { ...state.models } };
  if (patch.order) {
    if (patch.order.length !== FREE_AI_IDS.length || new Set(patch.order).size !== FREE_AI_IDS.length || !patch.order.every((p) => FREE_AI_IDS.includes(p))) return fail(t('admin:AiFailoverCard.eachOnce'));
    next.order = [...patch.order];
  }
  if (patch.skipped) next.skipped = patch.skipped.filter((p) => FREE_AI_IDS.includes(p));
  if (patch.allowPaid !== undefined) next.allowPaid = patch.allowPaid;
  for (const [id, m] of Object.entries(patch.models ?? {}) as [FreeAiId, string][]) {
    if (!MODEL_PATTERNS[id].test(m.trim())) return fail(t(`admin:AiFailoverCard.modelProblem.${id}`));
    next.models[id] = m.trim();
  }
  state = next;
  return delay({ ok: true, value: view() });
}

export function wakeAiFailover(claimed: Viewer): Promise<WriteResult<AiFailoverStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(t('admin:AiFailoverCard.onlySuperAdmin'));
  state = { ...state, resting: {} };
  return delay({ ok: true, value: view() });
}

/** Tests: back to the defaults. */
export function resetDemoAiFailover(): void { state = fresh(); }
/** Tests and the preview: make one AI rest until a time. */
export function restDemoAi(id: FreeAiId, until: string): void { state = { ...state, resting: { ...state.resting, [id]: until } }; }
