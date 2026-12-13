// Small response helpers and CORS for the app's own sites: those listed in ALLOWED_ORIGINS (comma separated) and live
// chapter sites (origins.js).
import { isAllowedOrigin } from './origins.js';

/** CORS for an origin listed in ALLOWED_ORIGINS only (no lookup). */
export function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return corsFor(origin);
}
/** CORS for any of the app's own sites, a live chapter's site included. */
export async function corsHeadersFor(request, env) {
  const origin = request.headers.get('Origin');
  return origin && (await isAllowedOrigin(env, origin)) ? corsFor(origin) : {};
}
function corsFor(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-View-As',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    Vary: 'Origin',
  };
}

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

export async function readJson(request, maxBytes = 16 * 1024) {
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, 'too_large');
  try { return text ? JSON.parse(text) : {}; } catch { throw new HttpError(400, 'bad_json'); }
}

export class HttpError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

export const nowIso = () => new Date().toISOString();
