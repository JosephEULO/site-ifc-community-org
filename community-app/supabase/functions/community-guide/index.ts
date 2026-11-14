/**
 * community-guide (Supabase Edge Function, Deno). Does the AI Community Guide's queued work (Phase 2 plan, section 2l).
 * Meant to run on a schedule (every 15 minutes or so) with the service role. Not deployed anywhere yet.
 *
 * Each run: the database plans new work by rules for every guide that's on (public.guide_plan_jobs: welcomes,
 * introductions, conversation starters, nudges, quiet posts, new Space members, milestones, emails; chats members
 * started are answered here too if the guide-chat function didn't get to them), then hands out jobs that may go ahead now (public.guide_claim_jobs, which checks
 * the off switch, each behaviour, the caps, the spend limit and each member's switches). For each job the AI provider
 * the Super Admin picked (Claude by default, or Google Gemini or OpenAI; public.ai_provider_config) writes the words only; this function cleans them (../_shared/guide.ts) and gives them back to public.guide_store_output, which
 * checks everything again and then posts, sends the message or queues the email. Every step is in the guide log.
 *
 * NOT CONNECTED YET: until the picked provider's key (ANTHROPIC_API_KEY, GEMINI_API_KEY or OPENAI_API_KEY) is saved in
 * Admin, API keys (or set as a server secret; Joey's accounts, never in the app or GitHub), this answers 503 "Not connected
 * yet" and touches nothing. The guide is also off until the Super Admin turns it on in Admin, AI guide. Every call's
 * tokens count against the monthly spend limit, priced at the provider's prices.
 *
 * Environment: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (set by Supabase); the provider keys as a fallback.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import Anthropic from 'npm:@anthropic-ai/sdk@1.3.0';
import { json } from '../_shared/http.ts';
import { keyReader } from '../_shared/keys.ts';
import { AI_KEY_NAME, AiError, type AiProvider, generate, isAiProvider } from '../_shared/ai.ts';
import { chatMessages, guideNotConnected, type GuideJob, jobProvider, MAX_GUIDE_TOKENS, readGuideResult, systemPrompt, userPrompt } from '../_shared/guide.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, {});
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  // Only the scheduler (with the service role key) runs this; never a browser.
  if (!serviceKey || req.headers.get('Authorization') !== `Bearer ${serviceKey}`) return json({ error: 'Not allowed.' }, 401, {});

  const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });
  const { data: config } = await db.rpc('ai_provider_config');
  const site = { provider: (isAiProvider(config?.provider) ? config.provider : 'anthropic') as AiProvider, model: String(config?.model ?? 'claude-haiku-5-5') };
  const provider = site.provider;
  // The keys saved in Admin, API keys first, then the server secrets. A guide may use its own provider.
  const keyFor = await keyReader(db, Object.values(AI_KEY_NAME), (name) => Deno.env.get(name));
  if (!keyFor(AI_KEY_NAME[provider])) return json({ error: guideNotConnected(provider), connected: false, provider }, 503, {});

  const { data: planned } = await db.rpc('guide_plan_jobs');
  const { data: claimed, error } = await db.rpc('guide_claim_jobs', { max_jobs: 5 });
  if (error || !claimed) return json({ error: 'The guide’s queue couldn’t be read.' }, 500, {});
  const { jobs, waiting } = claimed as { jobs: GuideJob[]; waiting: string | null };

  const deps = { fetch, anthropic: (key: string) => { const client = new Anthropic({ apiKey: key }); return (p: Record<string, unknown>) => client.messages.create(p as never) as never; } };
  const results: { jobId: GuideJob['jobId']; outcome: string }[] = [];
  for (const job of jobs) {
    const use = jobProvider(job, site);
    const apiKey = keyFor(AI_KEY_NAME[use.provider]);
    if (!apiKey) {
      await db.rpc('guide_release_job', { job: job.jobId, reason: guideNotConnected(use.provider) });
      results.push({ jobId: job.jobId, outcome: 'not_connected' });
      continue;
    }
    let result;
    try {
      const messages = job.kind === 'chat' ? chatMessages(job) : [{ role: 'user' as const, content: userPrompt(job) }];
      result = await generate(use.provider, use.model, apiKey, { system: systemPrompt(job), messages, maxTokens: MAX_GUIDE_TOKENS }, deps);
    } catch (e) {
      const status = e instanceof AiError ? e.status : undefined;
      await db.rpc('guide_release_job', { job: job.jobId, reason: `The AI didn’t answer${status ? ` (${status})` : ''}.` });
      results.push({ jobId: job.jobId, outcome: 'api_error' });
      continue;
    }
    const reply = readGuideResult(result, job);
    if (!reply.text) {
      // Nothing is stored, but the tokens still count against the spend limit.
      await db.rpc('record_ai_usage', { feature: 'guide', input_tokens: result.usage.inputTokens, output_tokens: result.usage.outputTokens, provider: job.provider ?? '' });
      await db.rpc('guide_release_job', { job: job.jobId, reason: reply.refused ? 'The AI declined or was cut off.' : 'The AI wrote nothing.' });
      results.push({ jobId: job.jobId, outcome: 'nothing_written' });
      continue;
    }
    const { data: outcome } = await db.rpc('guide_store_output', {
      job: job.jobId, body: reply.text, input_tokens: result.usage.inputTokens, output_tokens: result.usage.outputTokens,
    });
    results.push({ jobId: job.jobId, outcome: String(outcome ?? 'unknown') });
  }
  return json({ connected: true, provider, planned: planned ?? 0, waiting, results }, 200, {});
});
