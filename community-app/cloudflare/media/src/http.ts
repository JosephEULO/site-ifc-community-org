/** Answers and browser rules (CORS) for the media Worker. */

export function allowedOrigin(origin: string | null, appOrigins: string): string | null {
  if (!origin) return null;
  const list = appOrigins.split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean);
  return list.includes(origin.replace(/\/$/, '')) ? origin : null;
}

/** `extra`: an origin outside APP_ORIGINS that is allowed anyway (a live chapter's site, checks.ts). */
export function corsHeaders(origin: string | null, appOrigins: string, extra = false): Record<string, string> {
  const allowed = allowedOrigin(origin, appOrigins) ?? (extra ? origin : null);
  if (!allowed) return { Vary: 'Origin' };
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Upload-Path, X-Upload-Bucket, X-View-As',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

/** The bearer token from an Authorization header, or null. */
export function bearer(req: Request): string | null {
  const h = req.headers.get('Authorization') ?? '';
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  return m ? m[1]! : null;
}

/** The member level a Super Admin is viewing the site as (X-View-As), passed on to the data service, which decides what
 *  it means (only a Super Admin's, with the view_as switch on, counts). Anything that isn't a plain level name is dropped. */
export function viewAs(req: Request): string | null {
  const v = (req.headers.get('X-View-As') ?? '').trim();
  return /^[a-z]{1,20}$/.test(v) ? v : null;
}
