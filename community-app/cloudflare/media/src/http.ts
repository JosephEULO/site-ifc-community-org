/** Answers and browser rules (CORS) for the media Worker. */

export function allowedOrigin(origin: string | null, appOrigins: string): string | null {
  if (!origin) return null;
  const list = appOrigins.split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean);
  return list.includes(origin.replace(/\/$/, '')) ? origin : null;
}

export function corsHeaders(origin: string | null, appOrigins: string): Record<string, string> {
  const allowed = allowedOrigin(origin, appOrigins);
  if (!allowed) return { Vary: 'Origin' };
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Upload-Path, X-Upload-Bucket',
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
