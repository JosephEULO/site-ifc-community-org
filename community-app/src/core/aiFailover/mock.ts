/**
 * DEMO free AI switcher for the claude.ai preview: the same rules as the data service, kept in this tab only. Nothing is
 * sent anywhere; Gemini and Groq show as connected so the card can be tried.
 */
import { buildViewer } from '../api/mockApi';
import { adminStore } from '../api/adminStore';
import { spaces } from '../api/seed';
import { isSuperAdmin } from '../permissions';
import { t } from '@/core/i18n';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import {
  DEFAULT_MODELS, FREE_AI_IDS, KEY_NAMES, MODEL_PATTERNS, SCALEWAY_BUDGET_DEFAULT, TEST_AI_IDS,
  type AiFailoverPatch, type AiFailoverStatus, type AiId, type FreeAiId, type FreeAiStatus,
} from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 120;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const fail = <T,>(message: string): Promise<WriteResult<T>> => delay({ ok: false, errors: [message] });
const ALL: readonly AiId[] = [...FREE_AI_IDS, ...TEST_AI_IDS];

interface State {
  order: FreeAiId[]; skipped: AiId[]; allowPaid: boolean; testOn: boolean; models: Record<AiId, string>;
  resting: Partial<Record<AiId, string>>; testSpaces: string[]; scalewayUsed: number; regoloFailures: number;
}
const fresh = (): State => ({
  order: [...FREE_AI_IDS], skipped: [], allowPaid: false, testOn: false, models: { ...DEFAULT_MODELS }, resting: {}, testSpaces: [], scalewayUsed: 0, regoloFailures: 0,
});
let state = fresh();
const DEMO_CONNECTED: ReadonlySet<AiId> = new Set(['gemini', 'groq']);
const privateGroups = () => spaces.filter((s) => s.visibility === 'private');

const row = (id: AiId, now: string): FreeAiStatus => {
  const until = state.resting[id] && state.resting[id]! > now ? state.resting[id]! : null;
  return {
    id, model: state.models[id], on: !state.skipped.includes(id), connected: DEMO_CONNECTED.has(id), keyNames: KEY_NAMES[id], restingUntil: until,
    reason: until ? 'limit' : null, lastUsedAt: null,
    ...(id === 'scaleway' ? { budget: { used: state.scalewayUsed, limit: SCALEWAY_BUDGET_DEFAULT, month: now.slice(0, 7) } } : {}),
    ...(id === 'regolo' ? { trialEnded: state.regoloFailures >= 3 } : {}),
  };
};
const view = (): AiFailoverStatus => {
  const now = new Date().toISOString();
  const groups = privateGroups().map((s) => ({ id: s.id, name: s.name, on: state.testSpaces.includes(s.id) }));
  return {
    on: adminStore.isModuleOn('ai_failover'),
    allowPaid: state.allowPaid,
    providers: state.order.map((id) => row(id, now)),
    paid: [{ id: 'anthropic', connected: false }, { id: 'openai', connected: false }],
    log: [],
    test: {
      on: state.testOn, envAllowed: false, providers: TEST_AI_IDS.map((id) => row(id, now)),
      spaces: groups.filter((g) => g.on).map(({ id, name }) => ({ id, name })), groups,
    },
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
  if (patch.skipped) next.skipped = patch.skipped.filter((p) => ALL.includes(p));
  if (patch.allowPaid !== undefined) next.allowPaid = patch.allowPaid;
  if (patch.testOn !== undefined) next.testOn = patch.testOn;
  for (const [id, m] of Object.entries(patch.models ?? {}) as [AiId, string][]) {
    if (!ALL.includes(id) || !MODEL_PATTERNS[id].test(m.trim())) return fail(t(`admin:AiFailoverCard.modelProblem.${id}`));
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

/** Mark or unmark a private group as an AI test space. */
export function setAiTestSpace(claimed: Viewer, spaceId: string, on: boolean): Promise<WriteResult<AiFailoverStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail(t('admin:AiFailoverCard.onlySuperAdmin'));
  if (on && !privateGroups().some((s) => s.id === spaceId)) return fail(t('admin:AiFailoverCard.test.onlyPrivate'));
  state = { ...state, testSpaces: on ? [...new Set([...state.testSpaces, spaceId])] : state.testSpaces.filter((s) => s !== spaceId) };
  return delay({ ok: true, value: view() });
}

/** Tests: back to the defaults. */
export function resetDemoAiFailover(): void { state = fresh(); }
/** Tests and the preview: make one AI rest until a time. */
export function restDemoAi(id: AiId, until: string): void { state = { ...state, resting: { ...state.resting, [id]: until } }; }
/** Tests and the preview: Scaleway's tokens this month, and Regolo's failures in a row. */
export function setDemoAiUsage(u: { scalewayUsed?: number; regoloFailures?: number }): void { state = { ...state, ...u }; }
