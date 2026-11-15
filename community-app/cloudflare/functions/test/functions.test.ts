import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript build script
import { generate, rewrite } from '../scripts/generate.mjs';

type Worker = { default: { fetch(req: Request, env: Record<string, unknown>): Promise<Response> }; FUNCTION_NAMES: string[] };
let worker: Worker;

const ENV = { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', APP_ORIGIN: 'https://ifc-staging.pages.dev' };
const call = (path: string, init?: RequestInit, env: Record<string, unknown> = ENV) => worker.default.fetch(new Request(`https://fn.example${path}`, init), env);

beforeAll(async () => {
  generate();
  worker = (await import('../.generated/worker' as string)) as Worker;
}, 60_000);

describe('functions Worker', () => {
  it('holds every Edge Function but optimise-image (the media Worker does that now)', async () => {
    expect(worker.FUNCTION_NAMES).toContain('guide-chat');
    expect(worker.FUNCTION_NAMES).toContain('stripe-webhook');
    expect(worker.FUNCTION_NAMES).not.toContain('optimise-image');
    const res = await call('/');
    expect((await res.json() as { functions: string[] }).functions).toEqual(worker.FUNCTION_NAMES);
  });

  it('answers a function’s browser check with the app’s own address only', async () => {
    const ok = await call('/invite-member', { method: 'OPTIONS', headers: { Origin: 'https://ifc-staging.pages.dev' } });
    expect(ok.status).toBeLessThan(300);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://ifc-staging.pages.dev');
    const other = await call('/invite-member', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
    expect(other.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('runs a function with the Worker’s settings: daily upkeep only for the service key', async () => {
    const no = await call('/daily-upkeep', { method: 'POST', headers: { Authorization: 'Bearer member-token' } });
    expect(no.status).toBe(401);
    const unset = await call('/daily-upkeep', { method: 'POST', headers: { Authorization: 'Bearer service' } }, { ...ENV, SUPABASE_SERVICE_ROLE_KEY: undefined });
    expect(unset.status).toBe(401);
  });

  it('says no to anything that isn’t a function', async () => {
    expect((await call('/nope', { method: 'POST' })).status).toBe(404);
    expect((await call('/../secrets', { method: 'POST' })).status).toBe(404);
    expect((await call('/optimise-image', { method: 'POST' })).status).toBe(404);
  });
});

describe('making the Worker from the Edge Functions', () => {
  it('turns Deno imports into package imports and Deno.serve into a registration', () => {
    const out = rewrite("import { createClient } from 'npm:@supabase/supabase-js@2.119.0';\nimport Anthropic from 'npm:@anthropic-ai/sdk@1.3.0';\nDeno.serve(async () => new Response('x'));", 'demo');
    expect(out).toContain("from '@supabase/supabase-js'");
    expect(out).toContain("from '@anthropic-ai/sdk'");
    expect(out).toContain('registerFunction("demo", async');
    expect(out.startsWith("import { registerFunction } from '../../../src/registry';")).toBe(true);
    expect(() => rewrite('export const x = 1;', 'broken')).toThrow(/no Deno.serve/);
  });
});
