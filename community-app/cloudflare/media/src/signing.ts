/**
 * Time-limited links to private files (post pictures, portfolio stills, resources, originals). The Worker signs
 * bucket, path, expiry and download name with a key only it knows (HMAC-SHA256); anyone holding the link can
 * open that one file until it runs out, which is how Supabase's signed links worked too.
 */

const enc = new TextEncoder();

function b64url(bytes: ArrayBuffer): string {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', k, enc.encode(message)));
}

const message = (bucket: string, path: string, exp: number, dl: string) => `${bucket}\n${path}\n${exp}\n${dl}`;

/** The query string for a link: ?exp=…&sig=…(&dl=…). exp is in seconds since 1970. */
export async function signFile(key: string, bucket: string, path: string, exp: number, dl = ''): Promise<string> {
  const sig = await hmac(key, message(bucket, path, exp, dl));
  const q = new URLSearchParams({ exp: String(exp), sig });
  if (dl) q.set('dl', dl);
  return q.toString();
}

/** True when the link is genuine and not yet expired. Compares in constant time. */
export async function verifyFile(key: string, bucket: string, path: string, q: URLSearchParams, nowSeconds: number): Promise<boolean> {
  const exp = Number(q.get('exp'));
  const sig = q.get('sig') ?? '';
  if (!Number.isInteger(exp) || exp < nowSeconds || !sig) return false;
  const expected = await hmac(key, message(bucket, path, exp, q.get('dl') ?? ''));
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}
