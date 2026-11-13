/**
 * One way to ask an AI model for words, whichever provider the Super Admin picked in Admin, AI guide (Joey, 2026-11-13):
 *   anthropic  Claude (the default, claude-haiku-5-5), through the official SDK, which the Edge Function passes in
 *   openai     OpenAI's Chat Completions API (https://api.openai.com/v1/chat/completions)
 *   gemini     Google's Gemini API (generateContent, the key in the x-goog-api-key header)
 * Used by the AI guide and the support helper. Each answer comes back the same shape (text, tool calls, why it stopped,
 * tokens used), so the same output checks apply to every provider. All three support tool (function) calling, which the
 * support helper's two tools need, so no provider falls back to a structured-JSON reply.
 *
 * Plain TypeScript with no network of its own: the function passes in fetch (and the Claude SDK client), so the tests
 * use fakes. Untested against OpenAI and Gemini themselves.
 */

export type AiProvider = 'anthropic' | 'openai' | 'gemini';

export const AI_PROVIDER_NAMES: Record<AiProvider, string> = { anthropic: 'the Claude API', openai: 'OpenAI', gemini: 'Google Gemini' };

/** The key each provider reads (saved in Admin, API keys, or set as a server secret). */
export const AI_KEY_NAME: Record<AiProvider, string> = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY' };

export function isAiProvider(v: unknown): v is AiProvider {
  return v === 'anthropic' || v === 'openai' || v === 'gemini';
}

export interface AiTool {
  name: string;
  description: string;
  /** A JSON Schema object; for a tool without inputs, an object with no properties. */
  parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
}

export interface AiRequest {
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  maxTokens: number;
  tools?: AiTool[];
}

export interface AiResult {
  text: string;
  toolCalls: { name: string; input: unknown }[];
  /** end: finished; cut_off: ran out of tokens; refused: the provider's safety stop; tool: stopped to call a tool. */
  stop: 'end' | 'cut_off' | 'refused' | 'tool';
  usage: { inputTokens: number; outputTokens: number };
}

/** A provider's answer that couldn't be used (the function reports it and lets a person take over). */
export class AiError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

// Claude (official SDK) ----------------------------------------------------------------------------------------------------

/** The SDK's messages.create, as the Edge Function passes it in. */
export type AnthropicCreate = (params: Record<string, unknown>) => Promise<{
  stop_reason: string | null;
  content: { type: string; text?: string; name?: string; input?: unknown }[];
  usage: { input_tokens: number; output_tokens: number };
}>;

export function anthropicParams(req: AiRequest, model: string): Record<string, unknown> {
  return {
    model,
    max_tokens: req.maxTokens,
    system: req.system,
    messages: req.messages,
    ...(req.tools?.length ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })), tool_choice: { type: 'auto' } } : {}),
  };
}

export function readAnthropic(res: Awaited<ReturnType<AnthropicCreate>>): AiResult {
  const text = res.content.filter((b) => b.type === 'text' && b.text).map((b) => b.text).join('\n\n');
  const toolCalls = res.content.filter((b) => b.type === 'tool_use' && b.name).map((b) => ({ name: b.name!, input: b.input }));
  const stop = res.stop_reason === 'refusal' ? 'refused' : res.stop_reason === 'max_tokens' ? 'cut_off' : res.stop_reason === 'tool_use' ? 'tool' : 'end';
  return { text, toolCalls, stop, usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens } };
}

// OpenAI (Chat Completions) ------------------------------------------------------------------------------------------------

/**
 * OpenAI's newer models think before answering and count that thinking against the token limit, so the limit is
 * raised to leave room for it; the monthly spend limit still counts every token.
 */
export const THINKING_ROOM = 4;

export function openaiRequest(req: AiRequest, model: string, apiKey: string): { url: string; init: RequestInit } {
  return {
    url: 'https://api.openai.com/v1/chat/completions',
    init: {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        max_completion_tokens: req.maxTokens * THINKING_ROOM,
        messages: [{ role: 'system', content: req.system }, ...req.messages],
        ...(req.tools?.length ? {
          tools: req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })),
          tool_choice: 'auto',
        } : {}),
      }),
    },
  };
}

export function readOpenai(status: number, body: unknown): AiResult {
  const b = body as {
    choices?: { finish_reason?: string; message?: { content?: string | null; refusal?: string | null; tool_calls?: { function?: { name?: string; arguments?: string } }[] } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  } | null;
  if (status !== 200 || !b?.choices?.[0]) throw new AiError(`OpenAI didn’t answer (${status}).`, status);
  const choice = b.choices[0];
  const toolCalls = (choice.message?.tool_calls ?? []).flatMap((c) => {
    if (!c.function?.name) return [];
    try { return [{ name: c.function.name, input: JSON.parse(c.function.arguments || '{}') as unknown }]; } catch { return [{ name: c.function.name, input: null }]; }
  });
  const stop = choice.message?.refusal || choice.finish_reason === 'content_filter' ? 'refused' : choice.finish_reason === 'length' ? 'cut_off'
    : choice.finish_reason === 'tool_calls' ? 'tool' : 'end';
  return { text: choice.message?.content ?? '', toolCalls, stop, usage: { inputTokens: b.usage?.prompt_tokens ?? 0, outputTokens: b.usage?.completion_tokens ?? 0 } };
}

// Google Gemini (generateContent) -------------------------------------------------------------------------------------------

/** Gemini takes an OpenAPI-style subset of JSON Schema: no additionalProperties, and no parameters for a tool without inputs. */
function geminiParameters(p: AiTool['parameters']): Record<string, unknown> | undefined {
  if (!Object.keys(p.properties).length) return undefined;
  const { additionalProperties: _drop, ...rest } = p;
  return rest;
}

export function geminiRequest(req: AiRequest, model: string, apiKey: string): { url: string; init: RequestInit } {
  if (!/^gemini-[a-z0-9.-]{3,60}$/.test(model)) throw new AiError('That Gemini model name can’t be used.');
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    init: {
      method: 'POST',
      // The key goes in a header, never in the address.
      headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: req.messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        generationConfig: { maxOutputTokens: req.maxTokens * THINKING_ROOM },
        ...(req.tools?.length ? {
          tools: [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, ...(geminiParameters(t.parameters) ? { parameters: geminiParameters(t.parameters) } : {}) })) }],
          toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
        } : {}),
      }),
    },
  };
}

export function readGemini(status: number, body: unknown): AiResult {
  const b = body as {
    candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean; functionCall?: { name?: string; args?: unknown } }[] } }[];
    promptFeedback?: { blockReason?: string };
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  } | null;
  if (status !== 200 || !b) throw new AiError(`Google Gemini didn’t answer (${status}).`, status);
  // Thinking tokens are billed as output, so they count towards the spend limit too.
  const usage = { inputTokens: b.usageMetadata?.promptTokenCount ?? 0, outputTokens: (b.usageMetadata?.candidatesTokenCount ?? 0) + (b.usageMetadata?.thoughtsTokenCount ?? 0) };
  const c = b.candidates?.[0];
  if (b.promptFeedback?.blockReason || !c) return { text: '', toolCalls: [], stop: 'refused', usage };
  const parts = (c.content?.parts ?? []).filter((p) => !p.thought);
  const text = parts.filter((p) => p.text).map((p) => p.text).join('');
  const toolCalls = parts.filter((p) => p.functionCall?.name).map((p) => ({ name: p.functionCall!.name!, input: p.functionCall!.args ?? {} }));
  const reason = c.finishReason ?? 'STOP';
  const stop = reason === 'MAX_TOKENS' ? 'cut_off' : reason === 'STOP' ? (toolCalls.length ? 'tool' : 'end') : 'refused';
  return { text, toolCalls, stop, usage };
}

// The one entry point ---------------------------------------------------------------------------------------------------------

export interface AiDeps {
  fetch: typeof fetch;
  /** Builds the Claude SDK's messages.create for a key; only the anthropic provider uses it. */
  anthropic: (apiKey: string) => AnthropicCreate;
}

/** Ask the picked provider. Throws AiError when the provider doesn't answer usably. */
export async function generate(provider: AiProvider, model: string, apiKey: string, req: AiRequest, deps: AiDeps): Promise<AiResult> {
  if (provider === 'anthropic') {
    try {
      return readAnthropic(await deps.anthropic(apiKey)(anthropicParams(req, model)));
    } catch (e) {
      if (e instanceof AiError) throw e;
      throw new AiError('Claude didn’t answer.', (e as { status?: number })?.status);
    }
  }
  const request = provider === 'openai' ? openaiRequest(req, model, apiKey) : geminiRequest(req, model, apiKey);
  const res = await deps.fetch(request.url, request.init);
  const body = await res.json().catch(() => null);
  return provider === 'openai' ? readOpenai(res.status, body) : readGemini(res.status, body);
}
