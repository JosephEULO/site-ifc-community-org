/**
 * Small helpers the Edge Functions share: JSON answers and the browser's pre-flight check. Only the app's
 * own address may call the functions from a browser (APP_ORIGIN in the function's environment); every call
 * also needs the caller's Supabase sign-in.
 */

export function corsHeaders(origin: string | null, allowed: string | undefined): Record<string, string> {
  const ok = Boolean(origin && allowed && allowed.split(',').map((s) => s.trim()).includes(origin));
  return {
    ...(ok ? { 'Access-Control-Allow-Origin': origin! } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}
