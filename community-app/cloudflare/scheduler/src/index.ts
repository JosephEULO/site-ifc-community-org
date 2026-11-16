/**
 * The scheduler Worker: cron triggers that run server functions, and a health check for UptimeRobot.
 * The dev copy has no crons (two crons are kept for staging; the free plan allows five per account).
 */
export interface Fetcher { fetch(input: string, init?: RequestInit): Promise<Response> }
export interface Env {
  FUNCTIONS: Fetcher;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}
interface ScheduledEvent { cron: string; scheduledTime: number }
interface Ctx { waitUntil(p: Promise<unknown>): void }

/** Which functions each cron runs. */
export const JOBS: Record<string, string[]> = {
  '* * * * *': ['send-push'],
  '*/10 * * * *': ['send-newsletter'],
};

export async function runJobs(cron: string, env: Env): Promise<{ job: string; status: number }[]> {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return [];
  const out: { job: string; status: number }[] = [];
  for (const job of JOBS[cron] ?? []) {
    try {
      const res = await env.FUNCTIONS.fetch(`https://functions/${job}`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: '{}' });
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

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/health') return health(env);
    return new Response('Not found', { status: 404 });
  },
  async scheduled(event: ScheduledEvent, env: Env, ctx: Ctx): Promise<void> {
    ctx.waitUntil(runJobs(event.cron, env));
  },
};
