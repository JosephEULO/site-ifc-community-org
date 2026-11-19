// Keyed hashes and random tokens for sign-in. All WebCrypto (native, well inside the free plan's 10 ms).
const enc = new TextEncoder();
const keys = new Map();

async function hmacKey(secret) {
  if (!keys.has(secret)) keys.set(secret, crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
  return keys.get(secret);
}

export async function keyedHash(secret, ...parts) {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(parts.join('\u0000')));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomToken(bytes = 32) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Six digits with no bias: reject values that would favour low digits.
export function sixDigitCode() {
  const max = Math.floor(0xffffffff / 1e6) * 1e6;
  for (;;) {
    const v = crypto.getRandomValues(new Uint32Array(1))[0];
    if (v < max) return String(v % 1e6).padStart(6, '0');
  }
}

export async function pkceChallenge(verifier) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(d))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
