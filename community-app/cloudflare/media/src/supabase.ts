/**
 * The two questions the media Worker asks Supabase, always with the caller's own sign-in (or none), so the
 * database's rules decide, exactly as they did for the Supabase Edge Function:
 *   - who is this? (the sign-in check), and
 *   - may they do this? (public.can_upload_media and public.can_read_media).
 * Plain fetch calls: one network request each, almost no CPU (the free Workers plan allows 10 ms per request).
 */
import type { Env } from './env';

type Fetch = typeof fetch;

/** The signed-in member's id, or null when the token is missing, expired or not from this project. */
export async function userIdFor(env: Env, token: string | null, f: Fetch = fetch): Promise<string | null> {
  if (!token) return null;
  const res = await f(`${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const user = (await res.json()) as { id?: unknown };
  return typeof user.id === 'string' ? user.id : null;
}

/** Calls a yes/no database function as the caller (or as a visitor when token is null). Anything but true is no. */
export async function askDatabase(env: Env, token: string | null, fn: 'can_upload_media' | 'can_read_media', args: Record<string, string>, f: Fetch = fetch): Promise<boolean> {
  const res = await f(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token ?? env.SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!res.ok) return false;
  return (await res.json()) === true;
}

/**
 * A file that is still only in Supabase Storage (uploaded before the switch), fetched with the caller's own
 * sign-in so the storage rules still decide. Public pictures need no sign-in. Null when Supabase hasn't got it
 * or won't give it to this caller.
 */
export async function fetchFromSupabaseStorage(env: Env, token: string | null, bucket: string, path: string, f: Fetch = fetch): Promise<{ bytes: ArrayBuffer; contentType: string } | null> {
  const base = `${env.SUPABASE_URL.replace(/\/$/, '')}/storage/v1`;
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  let url = `${base}/object/public/${bucket}/${encoded}`;
  if (bucket !== 'pictures') {
    const res = await f(`${base}/object/sign/${bucket}/${encoded}`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token ?? env.SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: 60 }),
    });
    if (!res.ok) return null;
    const signed = (await res.json()) as { signedURL?: unknown };
    if (typeof signed.signedURL !== 'string' || !signed.signedURL.startsWith('/object/sign/')) return null;
    url = `${base}${signed.signedURL}`;
  }
  const file = await f(url);
  if (!file.ok) return null;
  return { bytes: await file.arrayBuffer(), contentType: file.headers.get('Content-Type') ?? 'application/octet-stream' };
}
