/**
 * The AI provider interface with fakes only: what each provider is sent (Claude through the SDK, OpenAI and Gemini over
 * fetch), how each answer becomes the same shape, tool calls for the support helper, and the same output checks for all.
 * Nothing here reaches Anthropic, OpenAI or Google.
 */
import { describe, expect, it } from 'vitest';
import { type AiDeps, AiError, anthropicParams, generate, geminiRequest, openaiRequest, readGemini, readOpenai, THINKING_ROOM } from './ai';
import { readGuideResult } from './guide';
import { readHelperResult, SUPPORT_AI_TOOLS } from './support';

const SITE = 'https://community.theindiefilmcollective.org';
const REQ = { system: 'Be brief.', messages: [{ role: 'user' as const, content: 'Hi' }, { role: 'assistant' as const, content: 'Hello' }, { role: 'user' as const, content: 'Help?' }], maxTokens: 600 };

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch;
  return { f, calls };
}

describe('requests', () => {
  it('Claude: the SDK’s messages.create parameters, with tools when asked', () => {
    expect(anthropicParams(REQ, 'claude-haiku-5-5')).toEqual({ model: 'claude-haiku-5-5', max_tokens: 600, system: 'Be brief.', messages: REQ.messages });
    const withTools = anthropicParams({ ...REQ, tools: SUPPORT_AI_TOOLS }, 'claude-haiku-5-5') as { tools: { name: string; input_schema: unknown }[]; tool_choice: unknown };
    expect(withTools.tools.map((t) => t.name)).toEqual(['file_bug_report', 'ask_for_person']);
    expect(withTools.tool_choice).toEqual({ type: 'auto' });
  });

  it('OpenAI: Chat Completions with the system turn first and function tools', () => {
    const r = openaiRequest({ ...REQ, tools: SUPPORT_AI_TOOLS }, 'gpt-5.4-mini', 'sk-test');
    expect(r.url).toBe('https://api.openai.com/v1/chat/completions');
    expect((r.init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
    const body = JSON.parse(String(r.init.body));
    expect(body).toMatchObject({ model: 'gpt-5.4-mini', max_completion_tokens: 600 * THINKING_ROOM, tool_choice: 'auto' });
    expect(body.messages[0]).toEqual({ role: 'system', content: 'Be brief.' });
    expect(body.messages).toHaveLength(4);
    expect(body.tools[0]).toMatchObject({ type: 'function', function: { name: 'file_bug_report', parameters: { required: ['what_happened', 'where_seen', 'device', 'steps'] } } });
  });

  it('Gemini: generateContent with the key in a header, model turns, and function declarations it accepts', () => {
    const r = geminiRequest({ ...REQ, tools: SUPPORT_AI_TOOLS }, 'gemini-3.1-flash-lite', 'AIzaKey');
    expect(r.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent');
    expect(r.url).not.toContain('AIza');
    expect((r.init.headers as Record<string, string>)['x-goog-api-key']).toBe('AIzaKey');
    const body = JSON.parse(String(r.init.body));
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'Be brief.' }] });
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual(['user', 'model', 'user']);
    const [bug, person] = body.tools[0].functionDeclarations;
    expect(bug.parameters.additionalProperties).toBeUndefined();
    expect(person).toEqual({ name: 'ask_for_person', description: expect.any(String) }); // no inputs: no parameters
    expect(() => geminiRequest(REQ, '../../evil', 'k')).toThrow(AiError);
  });
});

describe('answers become one shape', () => {
  it('OpenAI: text, tool calls, cut-off and refusal; token counts', () => {
    expect(readOpenai(200, { choices: [{ finish_reason: 'stop', message: { content: 'Hello there.' } }], usage: { prompt_tokens: 50, completion_tokens: 7 } }))
      .toEqual({ text: 'Hello there.', toolCalls: [], stop: 'end', usage: { inputTokens: 50, outputTokens: 7 } });
    const tool = readOpenai(200, { choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ function: { name: 'ask_for_person', arguments: '{}' } }] } }] });
    expect(tool).toMatchObject({ stop: 'tool', toolCalls: [{ name: 'ask_for_person', input: {} }] });
    expect(readOpenai(200, { choices: [{ finish_reason: 'length', message: { content: 'half' } }] }).stop).toBe('cut_off');
    expect(readOpenai(200, { choices: [{ finish_reason: 'stop', message: { content: null, refusal: 'No.' } }] }).stop).toBe('refused');
    expect(() => readOpenai(401, { error: {} })).toThrow(AiError);
  });

  it('Gemini: text without thinking parts, function calls, blocked prompts; thinking tokens count as output', () => {
    const r = readGemini(200, {
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'thinking…', thought: true }, { text: 'Hello ' }, { text: 'there.' }] } }],
      usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 5, thoughtsTokenCount: 20 },
    });
    expect(r).toEqual({ text: 'Hello there.', toolCalls: [], stop: 'end', usage: { inputTokens: 40, outputTokens: 25 } });
    expect(readGemini(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ functionCall: { name: 'file_bug_report', args: { what_happened: 'x' } } }] } }] }))
      .toMatchObject({ stop: 'tool', toolCalls: [{ name: 'file_bug_report', input: { what_happened: 'x' } }] });
    expect(readGemini(200, { promptFeedback: { blockReason: 'SAFETY' } }).stop).toBe('refused');
    expect(readGemini(200, { candidates: [{ finishReason: 'SAFETY' }] }).stop).toBe('refused');
    expect(readGemini(200, { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'half' }] } }] }).stop).toBe('cut_off');
    expect(() => readGemini(403, {})).toThrow(AiError);
  });
});

describe('generate', () => {
  const sdkAnswer = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'From Claude.' }], usage: { input_tokens: 10, output_tokens: 3 } };

  it('uses the SDK for Claude and fetch for the others, with the key each needs', async () => {
    const seen: { key: string; params: Record<string, unknown> }[] = [];
    const { f, calls } = fakeFetch(200, { choices: [{ finish_reason: 'stop', message: { content: 'From OpenAI.' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
    const deps: AiDeps = { fetch: f, anthropic: (key) => async (params) => { seen.push({ key, params }); return sdkAnswer; } };
    expect((await generate('anthropic', 'claude-haiku-5-5', 'sk-ant-x', REQ, deps)).text).toBe('From Claude.');
    expect(seen[0]).toMatchObject({ key: 'sk-ant-x', params: { model: 'claude-haiku-5-5' } });
    expect(calls).toEqual([]);
    expect((await generate('openai', 'gpt-5.4-mini', 'sk-o', REQ, deps)).text).toBe('From OpenAI.');
    expect(calls[0]?.url).toBe('https://api.openai.com/v1/chat/completions');
  });

  it('turns a provider failure into an AiError with its status', async () => {
    const deps: AiDeps = { fetch: fakeFetch(500, {}).f, anthropic: () => async () => { throw Object.assign(new Error('x'), { status: 529 }); } };
    await expect(generate('anthropic', 'claude-haiku-5-5', 'k', REQ, deps)).rejects.toMatchObject({ status: 529 });
    await expect(generate('gemini', 'gemini-3.1-flash-lite', 'k', REQ, deps)).rejects.toMatchObject({ status: 500 });
  });
});

describe('the same output checks for every provider', () => {
  const job = { siteUrl: SITE, mentionHandles: ['nia-brooks'], kind: 'welcome' as const, post: null };

  it('the guide: plain text, site links only, allowed mentions only; refusals and cut-offs store nothing', () => {
    const fromGemini = { text: '<b>Welcome</b> @nia-brooks and @someone! See [the Lounge](/spaces/lounge) or [this](https://evil.example).', toolCalls: [], stop: 'end' as const, usage: { inputTokens: 1, outputTokens: 1 } };
    expect(readGuideResult(fromGemini, job)).toEqual({ text: 'Welcome @nia-brooks and someone! See [the Lounge](/spaces/lounge) or this.', refused: false });
    expect(readGuideResult({ ...fromGemini, stop: 'cut_off' }, job)).toEqual({ text: '', refused: true });
    expect(readGuideResult({ ...fromGemini, stop: 'refused' }, job)).toEqual({ text: '', refused: true });
  });

  it('the support helper: tool calls from any provider file the bug or hand to a person', () => {
    const bug = { what_happened: 'Upload fails', where_seen: 'Composer', device: 'iPhone Safari', steps: 'Attach a photo' };
    const r = readHelperResult({ text: 'Thanks, see https://evil.example', toolCalls: [{ name: 'file_bug_report', input: bug }], stop: 'tool', usage: { inputTokens: 1, outputTokens: 1 } }, SITE);
    expect(r.bug).toEqual(bug);
    expect(r.text).toContain('[link removed]');
    expect(r.text).toContain('I’ve filed this as a bug report');
    expect(readHelperResult({ text: '', toolCalls: [{ name: 'ask_for_person', input: {} }], stop: 'tool', usage: { inputTokens: 1, outputTokens: 1 } }, SITE).wantsPerson).toBe(true);
    expect(readHelperResult({ text: 'half a', toolCalls: [], stop: 'cut_off', usage: { inputTokens: 1, outputTokens: 1 } }, SITE)).toMatchObject({ text: '', wantsPerson: true, refused: true });
  });
});
