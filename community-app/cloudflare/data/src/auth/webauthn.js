// Passkeys (WebAuthn level 2) checked with Web Crypto only: no outside library, well inside the free plan's 10 ms.
// What is checked, by the spec's own steps (https://www.w3.org/TR/webauthn-2/#sctn-registering-a-new-credential and
// #sctn-verifying-assertion): the type, the challenge, the origin, the relying party id hash, user presence and user
// verification flags, the signature (sign-in), and the signature counter. Attestation is "none": the site doesn't
// ask which brand of authenticator made the passkey, the same choice as Google, GitHub and most sites.

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64urlToBytes(s) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('bad base64url');
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
export function bytesToB64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// A small CBOR reader: just the types WebAuthn uses (integers, byte and text strings, arrays, maps, true/false/null).
export function cborDecode(bytes) {
  let i = 0;
  const need = (n) => { if (i + n > bytes.length) throw new Error('cbor: too short'); };
  const uint = (info) => {
    if (info < 24) return info;
    const n = { 24: 1, 25: 2, 26: 4, 27: 8 }[info];
    if (!n) throw new Error('cbor: unsupported length');
    need(n);
    let v = 0;
    for (let k = 0; k < n; k++) v = v * 256 + bytes[i++];
    return v;
  };
  const item = (depth) => {
    if (depth > 16) throw new Error('cbor: too deep');
    need(1);
    const first = bytes[i++];
    const major = first >> 5, info = first & 31;
    switch (major) {
      case 0: return uint(info);
      case 1: return -1 - uint(info);
      case 2: { const n = uint(info); need(n); const v = bytes.slice(i, i + n); i += n; return v; }
      case 3: { const n = uint(info); need(n); const v = dec.decode(bytes.slice(i, i + n)); i += n; return v; }
      case 4: { const n = uint(info); const a = []; for (let k = 0; k < n; k++) a.push(item(depth + 1)); return a; }
      case 5: { const n = uint(info); const m = new Map(); for (let k = 0; k < n; k++) { const key = item(depth + 1); m.set(key, item(depth + 1)); } return m; }
      case 7: if (info === 20) return false; if (info === 21) return true; if (info === 22) return null; throw new Error('cbor: unsupported simple value');
      default: throw new Error('cbor: unsupported type');
    }
  };
  const value = item(0);
  return { value, length: i };
}

const sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const sameBytes = (a, b) => a.length === b.length && a.every((x, k) => x === b[k]);

/** The parts of the authenticator data (spec 6.1): rpIdHash, flags, counter and, when present, the new credential. */
export function parseAuthData(bytes) {
  if (bytes.length < 37) throw new Error('authData too short');
  const flags = bytes[32];
  const out = {
    rpIdHash: bytes.slice(0, 32),
    userPresent: (flags & 0x01) !== 0,
    userVerified: (flags & 0x04) !== 0,
    signCount: ((bytes[33] << 24) >>> 0) + (bytes[34] << 16) + (bytes[35] << 8) + bytes[36],
  };
  if (flags & 0x40) { // attested credential data
    if (bytes.length < 55) throw new Error('authData too short');
    const idLen = (bytes[53] << 8) + bytes[54];
    if (idLen < 16 || idLen > 1023 || bytes.length < 55 + idLen) throw new Error('bad credential id');
    out.credentialId = bytes.slice(55, 55 + idLen);
    const { value } = cborDecode(bytes.slice(55 + idLen));
    out.cosePublicKey = value;
  }
  return out;
}

/** A COSE public key (ES256 on P-256, or RS256) as a JSON Web Key Web Crypto can import. */
export function coseToJwk(cose) {
  if (!(cose instanceof Map)) throw new Error('bad public key');
  const alg = cose.get(3), kty = cose.get(1);
  if (alg === -7 && kty === 2 && cose.get(-1) === 1) {
    const x = cose.get(-2), y = cose.get(-3);
    if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) throw new Error('bad EC key');
    return { alg: -7, jwk: { kty: 'EC', crv: 'P-256', x: bytesToB64url(x), y: bytesToB64url(y) } };
  }
  if (alg === -257 && kty === 3) {
    const n = cose.get(-1), e = cose.get(-2);
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array) || n.length < 256) throw new Error('bad RSA key');
    return { alg: -257, jwk: { kty: 'RSA', n: bytesToB64url(n), e: bytesToB64url(e) } };
  }
  throw new Error('unsupported key type');
}

/** An ECDSA signature as authenticators send it (ASN.1 DER) turned into the raw r||s Web Crypto checks. */
export function derToRaw(der) {
  let p = 0;
  const read = () => {
    if (der[p++] !== 0x02) throw new Error('bad signature');
    const len = der[p++];
    let v = der.slice(p, p + len); p += len;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    if (v.length > 32) throw new Error('bad signature');
    const out = new Uint8Array(32); out.set(v, 32 - v.length); return out;
  };
  if (der[p++] !== 0x30) throw new Error('bad signature');
  p++; // total length (always < 128 for P-256)
  const r = read(), s = read();
  const raw = new Uint8Array(64); raw.set(r, 0); raw.set(s, 32); return raw;
}

async function verifySignature(alg, jwk, signature, data) {
  if (alg === -7) {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(signature), data);
  }
  if (alg === -257) {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, data);
  }
  return false;
}

/** Reads clientDataJSON and checks its type and origin. Returns the challenge it signed (base64url). */
function readClientData(clientDataB64, type, origins) {
  const bytes = b64urlToBytes(clientDataB64);
  const c = JSON.parse(dec.decode(bytes));
  if (c.type !== type) throw new Error('wrong type');
  if (!origins.includes(c.origin)) throw new Error('wrong origin');
  if (c.crossOrigin === true) throw new Error('cross-origin');
  if (typeof c.challenge !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(c.challenge)) throw new Error('bad challenge');
  return { bytes, challenge: c.challenge };
}

/**
 * Registration (adding a passkey). takeChallenge(challenge) must find and delete the stored challenge and return it,
 * or null. Returns the new credential to store.
 */
export async function verifyRegistration({ response, rpId, origins, takeChallenge }) {
  const r = response?.response;
  if (!r || typeof r.clientDataJSON !== 'string' || typeof r.attestationObject !== 'string') throw new Error('bad response');
  const client = readClientData(r.clientDataJSON, 'webauthn.create', origins);
  const stored = await takeChallenge(client.challenge);
  if (!stored) throw new Error('challenge expired');
  const { value: att } = cborDecode(b64urlToBytes(r.attestationObject));
  if (!(att instanceof Map) || !(att.get('authData') instanceof Uint8Array)) throw new Error('bad attestation');
  const auth = parseAuthData(att.get('authData'));
  if (!sameBytes(auth.rpIdHash, await sha256(enc.encode(rpId)))) throw new Error('wrong relying party');
  if (!auth.userPresent || !auth.userVerified) throw new Error('not verified');
  if (!auth.credentialId || !auth.cosePublicKey) throw new Error('no credential');
  const credentialId = bytesToB64url(auth.credentialId);
  if (typeof response.id === 'string' && response.id !== credentialId) throw new Error('id mismatch');
  const { alg, jwk } = coseToJwk(auth.cosePublicKey);
  const transports = Array.isArray(r.transports) ? r.transports.filter((t) => typeof t === 'string' && /^[a-z-]{2,20}$/.test(t)).slice(0, 8) : [];
  return { stored, credentialId, alg, jwk, signCount: auth.signCount, transports };
}

/**
 * Sign-in with a passkey. findPasskey(credentialId) returns { public_key, alg, sign_count, profile_id } or null.
 * Returns the passkey row and the new counter.
 */
export async function verifyAssertion({ response, rpId, origins, takeChallenge, findPasskey }) {
  const r = response?.response;
  if (!r || typeof response.id !== 'string' || typeof r.clientDataJSON !== 'string' || typeof r.authenticatorData !== 'string'
      || typeof r.signature !== 'string') throw new Error('bad response');
  const client = readClientData(r.clientDataJSON, 'webauthn.get', origins);
  const stored = await takeChallenge(client.challenge);
  if (!stored) throw new Error('challenge expired');
  const passkey = await findPasskey(response.id);
  if (!passkey) throw new Error('unknown passkey');
  // The browser says whose passkey it is; it must match the passkey we have on file.
  if (typeof r.userHandle === 'string' && r.userHandle && r.userHandle !== bytesToB64url(enc.encode(passkey.profile_id))) throw new Error('wrong user');
  const authBytes = b64urlToBytes(r.authenticatorData);
  const auth = parseAuthData(authBytes);
  if (!sameBytes(auth.rpIdHash, await sha256(enc.encode(rpId)))) throw new Error('wrong relying party');
  if (!auth.userPresent || !auth.userVerified) throw new Error('not verified');
  const signed = new Uint8Array(authBytes.length + 32);
  signed.set(authBytes, 0);
  signed.set(await sha256(client.bytes), authBytes.length);
  if (!(await verifySignature(passkey.alg, JSON.parse(passkey.public_key), b64urlToBytes(r.signature), signed))) throw new Error('bad signature');
  // Counter: a passkey synced between devices always sends 0. A device that counts must go up; going back means a copy.
  if ((auth.signCount !== 0 || passkey.sign_count !== 0) && auth.signCount <= passkey.sign_count) throw new Error('counter went back');
  return { passkey, signCount: auth.signCount };
}
