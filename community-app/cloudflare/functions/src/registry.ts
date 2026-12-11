/**
 * Lets the Supabase Edge Functions run unchanged inside one Cloudflare Worker. Each function's
 * `Deno.serve(handler)` is turned into registerFunction(name, handler) when the Worker is built
 * (scripts/generate.mjs), and `Deno.env.get(...)` reads the Worker's settings and secrets, which Cloudflare
 * hands over with each request (useEnv).
 */
export type Handler = (req: Request) => Response | Promise<Response>;

const handlers = new Map<string, Handler>();
let current: Record<string, unknown> = {};

export function registerFunction(name: string, handler: Handler): void {
  if (handlers.has(name)) throw new Error(`Function ${name} registered twice.`);
  handlers.set(name, handler);
}

export function handlerFor(name: string): Handler | undefined {
  return handlers.get(name);
}

export function registeredNames(): string[] {
  return [...handlers.keys()].sort();
}

/** The settings and secrets for this request (the same object for every request on a Worker). */
export function useEnv(env: Record<string, unknown>): void {
  current = env;
  // Only the Workers AI binding (AI) is shared, and only with the translate function, which reads it with
  // workersAiBinding(). No other setting or secret is put where other code could reach it.
  (globalThis as unknown as { __ifcWorkersAi?: unknown }).__ifcWorkersAi = env.AI ?? undefined;
}

const deno = {
  env: {
    get(name: string): string | undefined {
      const v = current[name];
      return typeof v === 'string' ? v : undefined;
    },
  },
  serve(): never {
    throw new Error('Deno.serve is replaced by registerFunction when the Worker is built.');
  },
};

(globalThis as unknown as { Deno?: unknown }).Deno ??= deno;
