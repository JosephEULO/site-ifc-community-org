/**
 * community-guide (Supabase Edge Function, Deno). Does the AI Community Guide's queued work (Phase 2 plan, section 2l).
 * Meant to run on a schedule (every 15 minutes or so) with the service role. Not deployed anywhere yet.
 *
 * Each run: the database plans new work by rules (public.guide_plan_jobs: welcomes, introductions, conversation
 * starters, nudges, milestones, emails), then hands out jobs that may go ahead now (public.guide_claim_jobs, which checks
 * the off switch, each behaviour, the caps, the spend limit and each member's switches). For each job Claude writes the
 * words only; this function cleans them (../_shared/guide.ts) and gives them back to public.guide_store_output, which
 * checks everything again and then posts, sends the message or queues the email. Every step is in the guide log.
 *
 * NOT CONNECTED YET: the Claude API. Until ANTHROPIC_API_KEY is saved in Admin, API keys (or set as a server secret;
 * Joey's Anthropic account, separate keys for dev, staging and production, never in the app or GitHub), this answers 503 "Not connected yet"
 * and touches nothing. The guide is also off until the Super Admin turns it on in Admin, AI guide.
 *
 * Environment: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (set by Supabase), and later ANTHROPIC_API_KEY.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import Anthropic from 'npm:@anthropic-ai/sdk@1.3.0';
import { json } from '../_shared/http.ts';
import { KEY_NAMES, keyReader } from '../_shared/keys.ts';
import { GUIDE_NOT_CONNECTED, type GuideJob, MAX_GUIDE_TOKENS, readGuideReply, systemPrompt, userPrompt } from '../_shared/guide.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, {});
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  // Only the scheduler (with the service role key) runs this; never a browser.
  if (!serviceKey || req.headers.get('Authorization') !== `Bearer ${serviceKey}`) return json({ error: 'Not allowed.' }, 401, {});

  const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });
  // The key saved in Admin, API keys first, then the server secret.
  const apiKey = (await keyReader(db, KEY_NAMES.anthropic, (name) => Deno.env.get(name)))('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ error: GUIDE_NOT_CONNECTED, connected: false }, 503, {});

  const { data: planned } = await db.rpc('guide_plan_jobs');
  const { data: claimed, error } = await db.rpc('guide_claim_jobs', { max_jobs: 5 });
  if (error || !claimed) return json({ error: 'The guide’s queue couldn’t be read.' }, 500, {});
  const { jobs, waiting } = claimed as { jobs: GuideJob[]; waiting: string | null };

  const client = new Anthropic({ apiKey });
  const results: { jobId: GuideJob['jobId']; outcome: string }[] = [];
  for (const job of jobs) {
    let response: Anthropic.Message;
    try {
      response = await client.messages.create({
        model: job.model,
        max_tokens: MAX_GUIDE_TOKENS,
        system: systemPrompt(job),
        messages: [{ role: 'user', content: userPrompt(job) }],
      });
    } catch (e) {
      const status = e instanceof Anthropic.APIError ? e.status : undefined;
      await db.rpc('guide_release_job', { job: job.jobId, reason: `Claude didn’t answer${status ? ` (${status})` : ''}.` });
      results.push({ jobId: job.jobId, outcome: 'api_error' });
      continue;
    }
    const reply = readGuideReply(response, job);
    if (!reply.text) {
      await db.rpc('guide_release_job', { job: job.jobId, reason: reply.refused ? 'Claude declined or was cut off.' : 'Claude wrote nothing.' });
      results.push({ jobId: job.jobId, outcome: 'nothing_written' });
      continue;
    }
    const { data: outcome } = await db.rpc('guide_store_output', {
      job: job.jobId, body: reply.text, input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens,
    });
    results.push({ jobId: job.jobId, outcome: String(outcome ?? 'unknown') });
  }
  return json({ connected: true, planned: planned ?? 0, waiting, results }, 200, {});
});
