/**
 * DEMO API keys for the claude.ai preview. Follows the database's rules (20261113150000_api_keys.sql): Super Admin only,
 * values checked the same way. Nothing is kept: only each key's name and last 4 characters stay, in this browser, and
 * "Check connection" only checks the saved values' shape (nothing is sent anywhere).
 */
import { buildViewer } from '../api/mockApi';
import { DEMO_KEYS_STORAGE } from './demoSaved';
import { isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import {
  type AiSettings, aiSettingsProblems, type AiSettingsStatus, type ApiKeysStatus, BUILT_IN_KEYS, customNameProblem, DEFAULT_AI_SETTINGS, hintOf, type IntegrationCheck,
  type KeyService, keyValueProblem, type SavedKey, SERVICE_MODULE_KEYS, type ServiceModuleId,
} from './types';
import { adminStore } from '../api/adminStore';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 120;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const fail = <T,>(message: string): Promise<WriteResult<T>> => delay({ ok: false, errors: [message] });

export const API_KEYS_ADMIN_ONLY = 'Only the Super Admin can see API keys.';
const KEY = DEMO_KEYS_STORAGE;

/** Hints and which service, never values: the preview keeps no key. */
interface State { keys: SavedKey[]; checks: ApiKeysStatus['checks']; shapeOk: Record<string, boolean>; ai: AiSettings }
const empty = (): State => ({ keys: [], checks: {}, shapeOk: {}, ai: DEFAULT_AI_SETTINGS });
function load(): State {
  try { const raw = window.localStorage.getItem(KEY); if (raw) return { ...empty(), ...(JSON.parse(raw) as Partial<State>) }; } catch { /* fall through */ }
  return empty();
}
let state = load();
function set(next: State) {
  state = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* the preview can't save; keep it in memory */ }
}
const view = (): ApiKeysStatus => ({ keys: [...state.keys].sort((a, b) => a.name.localeCompare(b.name)), checks: state.checks });

export function apiKeysStatus(claimed: Viewer): Promise<ApiKeysStatus | null> {
  return delay(isSuperAdmin(trusted(claimed)) ? view() : null);
}

export function saveApiKey(claimed: Viewer, name: string, value: string, custom = false): Promise<WriteResult<ApiKeysStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail('Only the Super Admin saves API keys.');
  const n = name.trim().toUpperCase();
  const builtIn = BUILT_IN_KEYS.find((k) => k.name === n);
  if (custom) { const p = customNameProblem(n); if (p) return fail(p); }
  else if (!builtIn) return fail('That key isn’t one of the built-in ones. Add it as a custom key.');
  const problem = keyValueProblem(n, value);
  if (problem) return fail(problem);
  const service = builtIn?.service ?? 'custom';
  const checks = { ...state.checks };
  if (service !== 'custom') delete checks[service];
  set({
    ...state,
    keys: [...state.keys.filter((k) => k.name !== n), { name: n, service, hint: hintOf(value), updatedAt: new Date().toISOString() }],
    checks,
    shapeOk: { ...state.shapeOk, [n]: true },
  });
  return delay({ ok: true, value: view() });
}

export function removeApiKey(claimed: Viewer, name: string): Promise<WriteResult<ApiKeysStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail('Only the Super Admin removes API keys.');
  const k = state.keys.find((x) => x.name === name);
  if (!k) return fail('That key isn’t saved.');
  const checks = { ...state.checks };
  if (k.service !== 'custom') delete checks[k.service];
  const { [name]: _gone, ...shapeOk } = state.shapeOk;
  set({ ...state, keys: state.keys.filter((x) => x.name !== name), checks, shapeOk });
  // Removing one of a module's keys switches the module off, as the database does.
  for (const [module, names] of Object.entries(SERVICE_MODULE_KEYS)) {
    if ((names as readonly string[]).includes(name)) adminStore.setModule(module as ServiceModuleId, false);
  }
  return delay({ ok: true, value: view() });
}

/** The preview can't reach any service: it says whether every value the service needs is saved. */
export function checkIntegration(claimed: Viewer, service: KeyService): Promise<WriteResult<{ result: IntegrationCheck; status: ApiKeysStatus }>> {
  if (!isSuperAdmin(trusted(claimed))) return fail('Only the Super Admin can check connections.');
  const needed = BUILT_IN_KEYS.filter((k) => k.service === service && !k.optional).map((k) => k.name);
  const missing = needed.filter((n) => !state.shapeOk[n]);
  const result: IntegrationCheck = {
    checkedAt: new Date().toISOString(),
    ok: missing.length === 0,
    message: missing.length ? `Preview: still needed: ${missing.join(', ')}.` : 'Preview: every value is saved and looks right. The real site asks the service itself.',
  };
  set({ ...state, checks: { ...state.checks, [service]: result } });
  return delay({ ok: true, value: { result, status: view() } });
}

const aiView = (): AiSettingsStatus => ({
  settings: state.ai, spendThisMonth: 0, monthlySpendLimitUsd: 20,
  keysSaved: state.keys.filter((k) => ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY'].includes(k.name)).map((k) => k.name),
});

/** Which AI writes for the guide and the support helper. The preview's AI writes nothing, so spend stays at $0. */
export function aiSettingsStatus(claimed: Viewer): Promise<AiSettingsStatus | null> {
  return delay(isSuperAdmin(trusted(claimed)) ? aiView() : null);
}

export function saveAiSettings(claimed: Viewer, patch: Partial<AiSettings>): Promise<WriteResult<AiSettingsStatus>> {
  if (!isSuperAdmin(trusted(claimed))) return fail('Only the Super Admin changes the AI provider.');
  const next = { ...state.ai, ...patch };
  if (!['anthropic', 'gemini', 'openai'].includes(next.provider)) return fail('Choose Claude, Google Gemini or OpenAI.');
  const problems = aiSettingsProblems(next);
  if (problems.length) return delay({ ok: false, errors: problems });
  set({ ...state, ai: next });
  return delay({ ok: true, value: aiView() });
}

export function resetDemoApiKeys(): void {
  set(empty());
}
