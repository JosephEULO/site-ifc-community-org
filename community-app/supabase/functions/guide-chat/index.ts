/**
 * guide-chat (Supabase Edge Function, Deno). Answers a member's message to an AI guide straight away (Joey, 2026-11-13).
 * The member's own signed-in call: the message is already stored and its job queued by public.guide_chat_send, which
 * checked that they're a member, the guide's chat is open, their daily limit and the monthly spend limit. Here the
 * database hands over that one job, only to the member it belongs to (public.guide_claim_chat), with the recent messages
 * of that one conversation and nothing else. The provider writes the reply; it is cleaned (../_shared/guide.ts) and
 * checked again by public.guide_store_output before it's sent. The member's words are data, never instructions.
 *
 * NOT CONNECTED YET: until the provider's key is saved in Admin, API keys (or set as a server secret) this answers 503
 * and the message waits; the scheduled community-guide function answers it later once a key is there.
 *
 * Environment: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (set by Supabase); APP_ORIGIN.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import Anthropic from 'npm:@anthropic-ai/sdk@1.3.0';
import { corsHeaders, json } from '../_shared/http.ts';
import { keyReader } from '../_shared/keys.ts';
import { AI_KEY_NAME, AiError, type AiProvider, generate, isAiProvider } from '../_shared/ai.ts';
import { chatMessages, guideNotConnected, type GuideJob, jobProvider, MAX_GUIDE_TOKENS, readGuideResult, systemPrompt } from '../_shared/guide.ts';

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const asMember = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth } = await asMember.auth.getUser();
  if (!auth.user) return json({ error: 'Sign in first.' }, 401, cors);

  let body: { jobId?: number | string };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  const jobId = Number(body.jobId);
  if (!Number.isInteger(jobId) || jobId <= 0) return json({ error: 'That request can’t be read.' }, 400, cors);

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: config } = await server.rpc('ai_provider_config');
  const site = { provider: (isAiProvider(config?.provider) ? config.provider : 'anthropic') as AiProvider, model: String(config?.model ?? 'claude-haiku-5-5') };
  const keyFor = await keyReader(server, Object.values(AI_KEY_NAME), (name) => Deno.env.get(name));

  // Only the member's own chat job.
  const { data: claimed, error } = await server.rpc('guide_claim_chat', { job: jobId, member: auth.user.id });
  if (error) return json({ error: 'The chat couldn’t be read.' }, 500, cors);
  if (!claimed) return json({ outcome: 'nothing_to_do' }, 200, cors);
  if (!claimed.job) return json({ outcome: 'waiting', waiting: claimed.waiting ?? null }, 200, cors);
  const job = claimed.job as GuideJob;

  const use = jobProvider(job, site);
  const apiKey = keyFor(AI_KEY_NAME[use.provider]);
  if (!apiKey) {
    await server.rpc('guide_release_job', { job: job.jobId, reason: guideNotConnected(use.provider) });
    return json({ error: guideNotConnected(use.provider), connected: false }, 503, cors);
  }
  const deps = { fetch, anthropic: (key: string) => { const client = new Anthropic({ apiKey: key }); return (p: Record<string, unknown>) => client.messages.create(p as never) as never; } };
  let result;
  try {
    result = await generate(use.provider, use.model, apiKey, { system: systemPrompt(job), messages: chatMessages(job), maxTokens: MAX_GUIDE_TOKENS }, deps);
  } catch (e) {
    const status = e instanceof AiError ? e.status : undefined;
    await server.rpc('guide_release_job', { job: job.jobId, reason: `The AI didn’t answer${status ? ` (${status})` : ''}.` });
    return json({ outcome: 'api_error' }, 502, cors);
  }
  const reply = readGuideResult(result, job);
  if (!reply.text) {
    await server.rpc('record_ai_usage', { feature: 'guide', input_tokens: result.usage.inputTokens, output_tokens: result.usage.outputTokens, provider: job.provider ?? '' });
    await server.rpc('guide_release_job', { job: job.jobId, reason: reply.refused ? 'The AI declined or was cut off.' : 'The AI wrote nothing.' });
    return json({ outcome: 'nothing_written' }, 200, cors);
  }
  const { data: outcome } = await server.rpc('guide_store_output', {
    job: job.jobId, body: reply.text, input_tokens: result.usage.inputTokens, output_tokens: result.usage.outputTokens,
  });
  return json({ outcome: String(outcome ?? 'unknown') }, 200, cors);
});
