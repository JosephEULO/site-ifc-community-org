/**
 * The free AI switcher (Joey, Dec 3, 2026: "Can we create a govenator that will automatically switch to another free ai
 * when we max the useage for a current free ai ?"). Switch ai_failover, off at first. While it's on, the AI guides and the
 * support helper ask the free AIs in the order set here and move to the next when one's free use is used up; a used-up AI
 * rests until its own reset. Keys stay Cloudflare secrets: the card only says whether each is set.
 *
 * Dec 12, 2026 (migration 0035): Regolo.ai, Alibaba Model Studio and Scaleway (a paid backup on a monthly token budget)
 * join the list, and a TEST tier (Cohere trial, NVIDIA NIM) answers only in a marked AI test space or on staging/dev.
 */
export type FreeAiId = 'workers_ai' | 'groq' | 'regolo' | 'alibaba' | 'gemini' | 'openrouter' | 'scaleway';
export type TestAiId = 'cohere' | 'nvidia';
export type AiId = FreeAiId | TestAiId;
export type PaidAiId = 'anthropic' | 'openai';
/** The default order: Workers AI first (private, in the plan), Scaleway (paid backup) last. */
export const FREE_AI_IDS: readonly FreeAiId[] = ['workers_ai', 'groq', 'regolo', 'alibaba', 'gemini', 'openrouter', 'scaleway'];
export const TEST_AI_IDS: readonly TestAiId[] = ['cohere', 'nvidia'];

export interface FreeAiStatus {
  id: AiId;
  model: string;
  /** Not skipped. */
  on: boolean;
  /** Its key (and, for Workers AI, the account ID) is set on the data service. */
  connected: boolean;
  keyNames: string[];
  /** ISO time it comes back, while it rests; null when ready. */
  restingUntil: string | null;
  reason: 'limit' | 'trouble' | 'key' | null;
  lastUsedAt: string | null;
  /** Scaleway: tokens used this UTC month against SCALEWAY_TOKEN_BUDGET_MONTH. */
  budget?: { used: number; limit: number; month: string };
  /** Regolo: it failed several times in a row, so its free trial may have ended. */
  trialEnded?: boolean;
}
export interface AiFailoverLogLine { at: string; provider: AiId | PaidAiId | 'none'; event: 'answered' | 'limit' | 'trouble' | 'key' | 'none_left'; feature: string; detail: string }
export interface AiTestTier {
  /** The Super Admin's switch for the test AIs. */
  on: boolean;
  /** This is staging or dev (AI_TEST_PROVIDERS_ALLOWED=on): any request may reach the test AIs while they're on. */
  envAllowed: boolean;
  providers: FreeAiStatus[];
  /** Private groups marked as AI test spaces. */
  spaces: { id: string; name: string }[];
  /** Every private group, for the checklist. */
  groups: { id: string; name: string; on: boolean }[];
}
export interface AiFailoverStatus {
  on: boolean;
  allowPaid: boolean;
  providers: FreeAiStatus[];
  paid: { id: PaidAiId; connected: boolean }[];
  log: AiFailoverLogLine[];
  test: AiTestTier;
}
export interface AiFailoverPatch {
  order?: FreeAiId[];
  skipped?: AiId[];
  allowPaid?: boolean;
  testOn?: boolean;
  models?: Partial<Record<AiId, string>>;
}

/** The same model rules as the data service (src/modules/aiFailover.js MODEL_RULES). OpenRouter: free models only. */
const NAMED = /^[A-Za-z0-9][A-Za-z0-9._:/-]{1,100}$/;
export const MODEL_PATTERNS: Record<AiId, RegExp> = {
  gemini: /^gemini-[a-z0-9.-]{3,60}$/,
  groq: /^[a-z0-9][a-z0-9._/-]{1,80}$/,
  workers_ai: /^@cf\/[a-z0-9._-]+\/[a-z0-9._-]{2,80}$/,
  openrouter: /^(openrouter\/free|[a-z0-9][a-z0-9._-]*\/[a-z0-9._-]{1,80}:free)$/,
  regolo: NAMED, alibaba: NAMED, scaleway: NAMED, cohere: NAMED, nvidia: NAMED,
};
export const DEFAULT_MODELS: Record<AiId, string> = {
  gemini: 'gemini-3.5-flash', groq: 'openai/gpt-oss-120b', workers_ai: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', openrouter: 'openrouter/free',
  regolo: 'gpt-oss-20b', alibaba: 'qwen-flash', scaleway: 'mistral-small-3.2-24b-instruct-2506', cohere: 'command-r7b-12-2024', nvidia: 'meta/llama-3.1-8b-instruct',
};
export const KEY_NAMES: Record<AiId, string[]> = {
  gemini: ['GEMINI_API_KEY'], groq: ['GROQ_API_KEY'], workers_ai: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_AI_TOKEN'], openrouter: ['OPENROUTER_API_KEY'],
  regolo: ['REGOLO_API_KEY'], alibaba: ['DASHSCOPE_API_KEY'], scaleway: ['SCW_SECRET_KEY'], cohere: ['COHERE_API_KEY'], nvidia: ['NVIDIA_API_KEY'],
};
export const SCALEWAY_BUDGET_DEFAULT = 1_000_000;
