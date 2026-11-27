// Dev only: a plain page on the data Worker's own address to try sign-in before the app's screens exist.
// Shown only while the SIGNIN_TEST_PAGE setting is "on" (set for dev, never for staging or production).
import { anyone } from '../policies.js';

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign-in test (dev)</title><style>body{font:16px system-ui,sans-serif;max-width:420px;margin:40px auto;padding:0 16px}
input,button{font:inherit;padding:10px;margin:6px 0;width:100%;box-sizing:border-box}#out{white-space:pre-wrap;background:#f3f3f3;padding:10px;margin-top:12px}</style></head>
<body><h1>Sign-in test (dev)</h1><p>Indie Film Collective, dev database only.</p>
<input id="email" type="email" placeholder="you@example.com" autocomplete="email"><button id="send">Email me a code</button>
<input id="code" inputmode="numeric" maxlength="6" placeholder="6-digit code"><button id="verify">Sign in with code</button>
<button id="google">Continue with Google</button><button id="facebook">Continue with Facebook</button><button id="apple">Continue with Apple</button>
<button id="pk-in">Sign in with a passkey</button><button id="pk-add">Add a passkey to this account</button><button id="pk-list">My passkeys</button><button id="me">Who am I?</button><button id="out-btn">Sign out</button>
<div id="out">Not signed in.</div>
<script>
const out = (t) => { document.getElementById('out').textContent = t; };
const tok = () => sessionStorage.getItem('ifc_try_token');
async function api(path, body) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: Object.assign({ 'Content-Type': 'application/json' }, tok() ? { Authorization: 'Bearer ' + tok() } : {}), body: body ? JSON.stringify(body) : undefined });
  return r.json().catch(() => ({ status: r.status }));
}
async function showMe() { const r = await api('/me'); out(r.me ? 'Signed in as ' + r.me.display_name + ' (' + r.me.platform_role + ')' : 'Not signed in.'); }
document.getElementById('send').onclick = async () => out(JSON.stringify(await api('/auth/email/start', { email: document.getElementById('email').value })));
document.getElementById('verify').onclick = async () => {
  // A Facebook sign-in that came back without an email finishes here once the code is right (Facebook email fallback).
  const pending = sessionStorage.getItem('ifc_fb_pending');
  const body = { email: document.getElementById('email').value, code: document.getElementById('code').value };
  const r = pending ? await api('/auth/facebook/email/finish', Object.assign({ pending }, body)) : await api('/auth/email/verify', body);
  if (r.token) { sessionStorage.removeItem('ifc_fb_pending'); sessionStorage.setItem('ifc_try_token', r.token); showMe(); } else out(JSON.stringify(r));
};
document.getElementById('google').onclick = () => { location.href = '/auth/google/start?redirect_to=' + encodeURIComponent(location.origin + '/auth/try'); };
document.getElementById('facebook').onclick = () => { location.href = '/auth/facebook/start?redirect_to=' + encodeURIComponent(location.origin + '/auth/try'); };
document.getElementById('apple').onclick = () => { location.href = '/auth/apple/start?redirect_to=' + encodeURIComponent(location.origin + '/auth/try'); };
const b2u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
const u2b = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
document.getElementById('pk-in').onclick = async () => {
  try {
    const o = await api('/auth/passkey/start', {}); if (!o.challenge) return out(JSON.stringify(o));
    const c = await navigator.credentials.get({ publicKey: { challenge: u2b(o.challenge), rpId: o.rpId, timeout: o.timeout, userVerification: o.userVerification, allowCredentials: [] } });
    const r = await api('/auth/passkey/finish', { credential: { id: c.id, type: c.type, response: { clientDataJSON: b2u(c.response.clientDataJSON), authenticatorData: b2u(c.response.authenticatorData), signature: b2u(c.response.signature), userHandle: c.response.userHandle ? b2u(c.response.userHandle) : null } } });
    if (r.token) { sessionStorage.setItem('ifc_try_token', r.token); showMe(); } else out(JSON.stringify(r));
  } catch (e) { out('Passkey stopped: ' + e.name); }
};
document.getElementById('pk-add').onclick = async () => {
  try {
    const o = await api('/auth/passkeys/add/start', {}); if (!o.challenge) return out(JSON.stringify(o));
    const c = await navigator.credentials.create({ publicKey: Object.assign({}, o, { challenge: u2b(o.challenge), user: Object.assign({}, o.user, { id: u2b(o.user.id) }), excludeCredentials: o.excludeCredentials.map((x) => Object.assign({}, x, { id: u2b(x.id) })) }) });
    out(JSON.stringify(await api('/auth/passkeys/add/finish', { name: 'Test device', credential: { id: c.id, type: c.type, response: { clientDataJSON: b2u(c.response.clientDataJSON), attestationObject: b2u(c.response.attestationObject), transports: c.response.getTransports ? c.response.getTransports() : [] } } })));
  } catch (e) { out('Passkey stopped: ' + e.name); }
};
document.getElementById('pk-list').onclick = async () => out(JSON.stringify(await api('/auth/passkeys'), null, 1));
document.getElementById('me').onclick = showMe;
document.getElementById('out-btn').onclick = async () => { await api('/auth/sign-out', {}); sessionStorage.removeItem('ifc_try_token'); out('Signed out.'); };
(async () => {
  const h = new URLSearchParams(location.hash.slice(1)); history.replaceState(null, '', location.pathname);
  if (h.get('ifc_handoff')) { const r = await api('/auth/exchange', { code: h.get('ifc_handoff') }); if (r.token) { sessionStorage.setItem('ifc_try_token', r.token); return showMe(); } out(JSON.stringify(r)); }
  else if (h.get('ifc_fb_email')) { sessionStorage.setItem('ifc_fb_pending', h.get('ifc_fb_email')); out('Facebook signed you in but kept your email back. Type your email above, press "Email me a code", then type the code and press "Sign in with code" to finish with Facebook.'); }
  else if (h.get('ifc_error')) out('Sign-in stopped: ' + h.get('ifc_error'));
  else if (tok()) showMe();
})();
</script></body></html>`;

export const tryPageRoutes = [
  {
    method: 'GET', path: '/auth/try', module: 'auth', allow: anyone,
    handler: ({ env }) => env.SIGNIN_TEST_PAGE === 'on'
      ? new Response(PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'" } })
      : new Response('Not found', { status: 404 }),
  },
];
