// Shared test setup: the Worker in a local copy of Cloudflare's runtime, a local D1 with all migrations,
// and outside calls (Brevo, Google) answered by a fake so nothing leaves the machine.
import { readFileSync, readdirSync } from 'node:fs';
import { Miniflare } from 'miniflare';

export const root = new URL('..', import.meta.url).pathname;

export function splitSql(sql) {
  const stmts = [];
  let cur = '';
  for (const line of sql.split('\n')) {
    if (/^\s*--/.test(line)) continue;
    cur += line.replace(/\s--\s.*$/, '') + '\n';
    const t = cur.trim();
    const inTrigger = /\bbegin\b/i.test(t) && !/\bend;\s*$/i.test(t);
    if (/;\s*$/.test(t) && !inTrigger) { stmts.push(t); cur = ''; }
  }
  return stmts;
}

export async function startWorker({ bindings = {}, outbound, durableObjects, d1 = {}, r2 } = {}) {
  const mf = new Miniflare({
    modules: true, scriptPath: root + 'src/index.js', modulesRoot: root,
    modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
    compatibilityDate: '2026-08-01', d1Databases: { DB: 'test-db-' + Math.random(), ...d1 },
    bindings: { ALLOWED_ORIGINS: 'https://ifc-staging.pages.dev', ...bindings },
    outboundService: outbound,
    ...(durableObjects ? { durableObjects } : {}),
    ...(r2 ? { r2Buckets: r2 } : {}),
  });
  const db = await mf.getD1Database('DB');
  for (const f of readdirSync(root + 'migrations').sort()) {
    for (const s of splitSql(readFileSync(root + 'migrations/' + f, 'utf8'))) await db.prepare(s).run();
  }
  const call = async (path, { method = 'GET', token, body, headers = {}, redirect = 'manual' } = {}) => {
    const h = { ...headers };
    if (token) h.Authorization = 'Bearer ' + token;
    if (body) h['Content-Type'] = 'application/json';
    const res = await mf.dispatchFetch('https://data.local' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined, redirect });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch {}
    return { status: res.status, body: json, text, headers: res.headers };
  };
  return { mf, db, call };
}
