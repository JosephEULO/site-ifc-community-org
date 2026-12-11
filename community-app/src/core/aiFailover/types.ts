/**
 * The free AI switcher (Joey, Dec 3, 2026: "Can we create a govenator that will automatically switch to another free ai
 * when we max the useage for a current free ai ?"). Switch ai_failover, off at first. While it's on, the AI guides and the
 * support helper ask the free AIs in the order set here and move to the next when one's free use is used up; a used-up AI
 * rests until its own reset. Keys stay Cloudflare secrets: the card only says whether each is set.
 */
export type FreeAiId = 'gemini' | 'groq' | 'workers_ai' | 'openrouter';
export type PaidAiId = 'anthropic' | 'openai';
export const FREE_AI_IDS: readonly FreeAiId[] = ['gemini', 'groq', 'workers_ai', 'openrouter'];

export interface FreeAiStatus {
  id: FreeAiId;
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
}
export interface AiFailoverLogLine { at: string; provider: FreeAiId | PaidAiId | 'none'; event: 'answered' | 'limit' | 'trouble' | 'key' | 'none_left'; feature: string; detail: string }
export interface AiFailoverStatus {
  on: boolean;
  allowPaid: boolean;
  providers: FreeAiStatus[];
  paid: { id: PaidAiId; connected: boolean }[];
  log: AiFailoverLogLine[];
}
export interface AiFailoverPatch {
  order?: FreeAiId[];
  skipped?: FreeAiId[];
  allowPaid?: boolean;
  models?: Partial<Record<FreeAiId, string>>;
}

/** The same model rules as the data service (src/modules/aiFailover.js MODEL_RULES). OpenRouter: free models only. */
export const MODEL_PATTERNS: Record<FreeAiId, RegExp> = {
  gemini: /^gemini-[a-z0-9.-]{3,60}$/,
  groq: /^[a-z0-9][a-z0-9._/-]{1,80}$/,
  workers_ai: /^@cf\/[a-z0-9._-]+\/[a-z0-9._-]{2,80}$/,
  openrouter: /^(openrouter\/free|[a-z0-9][a-z0-9._-]*\/[a-z0-9._-]{1,80}:free)$/,
};
export const DEFAULT_MODELS: Record<FreeAiId, string> = {
  gemini: 'gemini-3.5-flash', groq: 'openai/gpt-oss-120b', workers_ai: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', openrouter: 'openrouter/free',
};
export const KEY_NAMES: Record<FreeAiId, string[]> = {
  gemini: ['GEMINI_API_KEY'], groq: ['GROQ_API_KEY'], workers_ai: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_AI_TOKEN'], openrouter: ['OPENROUTER_API_KEY'],
};
