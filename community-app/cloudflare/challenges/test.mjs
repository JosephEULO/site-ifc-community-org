// Offline tests for the Challenges sign-in check. Run: node test.mjs (Node 22+, no network).
import { handle } from './src/index.js';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
const DB = { prepare(sql) { let args = []; const st = db.prepare(sql.replace(/\?(\d+)/g, '?'));
  const o = { bind(...a) { args = a; return o; }, async first() { return st.get(...args); }, async all() { return { results: st.all(...args) }; }, async run() { st.run(...args); return { success: true }; } }; return o; } };

// Fake community sign-in service: two valid sessions.
const SESSIONS = { ['a'.repeat(43)]: { id: 'prof_1', display_name: 'Test Member', platform_role: 'member' }, ['b'.repeat(43)]: { id: 'prof_2', display_name: 'Mod Person', platform_role: 'moderator' } };
let calls = 0, down = false;
const COMMUNITY = { async fetch(r) { calls++; if (down) throw new Error('down');
  const tok = (r.headers.get('Authorization') || '').replace('Bearer ', ''); const me = SESSIONS[tok];
  return me ? new Response(JSON.stringify({ me }), { status: 200 }) : new Response(JSON.stringify({ error: 'sign_in_needed' }), { status: 401 }); } };
const env = { DB, COMMUNITY, ALLOWED_ORIGINS: 'http://localhost:5173' };
const req = (path, token, origin) => new Request('https://w.example' + path, { headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(origin ? { Origin: origin } : {}) } });
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ', name); };

await t('health sees all 14 tables and the community link', async () => { const b = await (await handle(req('/health'), env)).json(); assert.equal(b.tables, 14); assert.equal(b.community_linked, true); });
await t('public challenge list needs no sign-in', async () => { const r = await handle(req('/challenges'), env); assert.equal(r.status, 200); assert.deepEqual((await r.json()).challenges, []); });
await t('/me without a token is 401', async () => { const r = await handle(req('/me'), env); assert.equal(r.status, 401); assert.equal((await r.json()).reason, 'no_token'); });
await t('/me with a community session saves the member', async () => {
  const r = await handle(req('/me', 'a'.repeat(43), 'http://localhost:5173'), env); assert.equal(r.status, 200);
  const b = await r.json(); assert.equal(b.member.user_id, 'prof_1'); assert.equal(b.member.display_name, 'Test Member');
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173');
});
await t('same token within a minute does not ask the community again', async () => { const before = calls; await handle(req('/me', 'a'.repeat(43)), env); assert.equal(calls, before); });
await t('a second member gets their own row and role', async () => { const b = await (await handle(req('/me', 'b'.repeat(43)), env)).json(); assert.equal(b.member.user_id, 'prof_2'); assert.equal(b.role, 'moderator'); assert.equal(db.prepare('SELECT COUNT(*) n FROM members').get().n, 2); });
await t('unknown or signed-out session is 401', async () => { const r = await handle(req('/me', 'c'.repeat(43)), env); assert.equal(r.status, 401); assert.equal((await r.json()).reason, 'not_signed_in'); });
await t('garbage token is 401 without asking the community', async () => { const before = calls; const r = await handle(req('/me', 'short'), env); assert.equal(r.status, 401); assert.equal(calls, before); });
await t('community service down gives 503, not a false sign-in', async () => { down = true; const r = await handle(req('/me', 'd'.repeat(43)), env); down = false; assert.equal(r.status, 503); });
await t('no community link gives 503', async () => { const r = await handle(req('/me', 'e'.repeat(43)), { ...env, COMMUNITY: undefined }); assert.equal(r.status, 503); });
await t('unknown origin gets no CORS header', async () => { const r = await handle(req('/health', null, 'https://evil.example'), env); assert.equal(r.headers.get('Access-Control-Allow-Origin'), null); });
console.log(n + ' passed');
