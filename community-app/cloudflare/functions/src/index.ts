/**
 * The functions Worker (Cloudflare): the server functions module. It holds the same functions as Supabase's Edge
 * Functions (made from them by scripts/generate.mjs) and answers at /{function-name}, exactly as
 * {SUPABASE_URL}/functions/v1/{function-name} does. The app sends calls here only when its functions switch is
 * set (VITE_FUNCTIONS_BACKEND=cloudflare); otherwise nothing calls this Worker.
 *
 * Each function checks the caller's sign-in and talks to the same Supabase database with the same keys, so moving
 * a function changes where it runs, not what it does or who may use it.
 */
import { handlePresence, type PresenceNamespace } from './presence';
import { handlerFor, registeredNames, useEnv } from './registry';

export { PresenceRoom } from './presence';

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  /** A Worker secret, copied from Joey's GitHub secret by the deploy workflow. */
  SUPABASE_SERVICE_ROLE_KEY?: string;
  APP_ORIGIN: string;
  /** Who's online (src/presence.ts): the Durable Object binding. */
  PRESENCE?: PresenceNamespace;
  [name: string]: unknown;
}

const NAME = /^[a-z][a-z0-9-]{1,40}$/;

export async function handle(req: Request, env: Env): Promise<Response> {
  useEnv(env);
  const name = new URL(req.url).pathname.replace(/^\/+|\/+$/g, '');
  if (name === '') return Response.json({ ok: true, service: 'ifc-functions', functions: registeredNames() });
  // Who's online: a WebSocket to the presence Durable Object, not a function.
  if (name === 'presence') return handlePresence(req, env);
  const handler = NAME.test(name) ? handlerFor(name) : undefined;
  if (!handler) return Response.json({ error: 'No such function.' }, { status: 404 });
  try {
    return await handler(req);
  } catch (e) {
    console.error(`${name} failed`, e);
    return Response.json({ error: 'Something went wrong. Try again.' }, { status: 500 });
  }
}

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, env);
  },
};
