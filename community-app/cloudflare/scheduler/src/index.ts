/**
 * The scheduler Worker: cron triggers that run server functions, and a health check for UptimeRobot.
 * The dev copy has no crons (three crons are kept for staging; the free plan allows five per account).
 *
 * Daily upkeep (Joey, 2026-11-17: "Move all three") runs at 09:00 UTC (4 or 5 a.m. in New York) with its own switch,
 * DAILY_UPKEEP (a Worker setting):
 *   off          not run at all (the default: Joey, 2026-11-18, "Start it off", because its first run permanently
 *                removes old trash, notifications and records);
 *   cloudflare   the functions Worker's copy, through the service binding;
 *   supabase     the Supabase Edge Function's copy, at {SUPABASE_URL}/functions/v1/daily-upkeep (the fallback).
 * Both copies are the same code (removes old trash under the retention rules, refreshes tiers, the health alert, and
 * on Mondays queues the weekly summaries). Each step only waits on the database, well inside the free 10 ms of CPU.
 */
export interface Fetcher { fetch(input: string, init?: RequestInit): Promise<Response> }
export interface Env {
  FUNCTIONS: Fetcher;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** This Worker's own public address, for the newsletter's one-click unsubscribe link. */
  PUBLIC_URL?: string;
  /** The site, where a plain visit to the unsubscribe link is sent to confirm. */
  SITE_URL?: string;
  /** Where daily upkeep runs: off (default), cloudflare or supabase. */
  DAILY_UPKEEP?: string;
}
interface ScheduledEvent { cron: string; scheduledTime: number }
interface Ctx { waitUntil(p: Promise<unknown>): void }

/** Which functions each cron runs. */
export const JOBS: Record<string, string[]> = {
  '* * * * *': ['send-push'],
  '*/10 * * * *': ['send-newsletter'],
  '0 9 * * *': ['daily-upkeep'],
};

export type UpkeepTarget = 'cloudflare' | 'supabase' | 'off';
export const upkeepTarget = (env: Env): UpkeepTarget => (env.DAILY_UPKEEP === 'cloudflare' || env.DAILY_UPKEEP === 'supabase' ? env.DAILY_UPKEEP : 'off');

export async function runJobs(cron: string, env: Env, fetchFn: typeof fetch = fetch): Promise<{ job: string; status: number }[]> {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return [];
  const out: { job: string; status: number }[] = [];
  for (const job of JOBS[cron] ?? []) {
    const onSupabase = job === 'daily-upkeep' && upkeepTarget(env) === 'supabase';
    if (job === 'daily-upkeep' && upkeepTarget(env) === 'off') continue;
    try {
      const body = job === 'send-newsletter' && env.PUBLIC_URL ? { unsubscribeEndpoint: `${env.PUBLIC_URL.replace(/\/+$/, '')}/newsletter/unsubscribe` } : {};
      const init = { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
      const res = onSupabase
        ? await fetchFn(`${env.SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/${job}`, init)
        : await env.FUNCTIONS.fetch(`https://functions/${job}`, init);
      out.push({ job, status: res.status });
      // A 503 means the module's keys aren't saved yet: nothing to do, not an error.
      if (!res.ok && res.status !== 503) console.error(`${job} answered ${res.status}`);
    } catch (e) {
      out.push({ job, status: 0 });
      console.error(`${job} couldn't be reached: ${(e as Error).message}`);
    }
  }
  return out;
}

/** Up (200) when the database answers a public read; down (503) otherwise. Says nothing else. */
export async function health(env: Env, fetchFn: typeof fetch = fetch): Promise<Response> {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  try {
    const res = await fetchFn(`${env.SUPABASE_URL}/rest/v1/community_modules?select=id&limit=1`, {
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}` },
      signal: AbortSignal.timeout(8000),
    });
    return new Response(JSON.stringify({ ok: res.ok }), { status: res.ok ? 200 : 503, headers });
  } catch {
    return new Response(JSON.stringify({ ok: false }), { status: 503, headers });
  }
}

/**
 * The newsletter's one-click unsubscribe (RFC 8058): mail apps such as Gmail POST here with the token in the address.
 * Only a POST acts. A plain visit (GET, which link scanners also make) is sent to the site's page, which asks first.
 */
export async function unsubscribe(req: Request, env: Env, fetchFn: typeof fetch = fetch): Promise<Response> {
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (req.method === 'GET' || req.method === 'HEAD') {
    const site = (env.SITE_URL ?? '').replace(/\/+$/, '');
    if (!site) return new Response('Not found', { status: 404 });
    return Response.redirect(`${site}/newsletter/unsubscribe?token=${encodeURIComponent(token)}`, 303);
  }
  if (req.method !== 'POST') return new Response('Use POST.', { status: 405 });
  if (!/^[a-f0-9]{64}$/.test(token)) return new Response('That link isn’t complete.', { status: 400 });
  try {
    const res = await fetchFn(`${env.SUPABASE_URL}/rest/v1/rpc/unsubscribe_newsletter`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const ok = res.ok && (await res.json().catch(() => false)) === true;
    return new Response(ok ? 'You’re unsubscribed from the Indie Film Collective newsletter.' : 'That link didn’t work.', { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  } catch {
    return new Response('Try again in a moment.', { status: 503 });
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/health') return health(env);
    if (url.pathname === '/newsletter/unsubscribe') return unsubscribe(req, env);
    return new Response('Not found', { status: 404 });
  },
  async scheduled(event: ScheduledEvent, env: Env, ctx: Ctx): Promise<void> {
    ctx.waitUntil(runJobs(event.cron, env));
  },
};
