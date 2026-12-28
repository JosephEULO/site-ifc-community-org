// Shared test setup: the Worker in a local copy of Cloudflare's runtime, a local D1 with all migrations,
// and outside calls (Brevo, Google) answered by a fake so nothing leaves the machine.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { Miniflare } from 'miniflare';

export const root = new URL('..', import.meta.url).pathname;
/** community-app/: kit modules (modules/<id>/worker) sit outside cloudflare/data, so the Worker's module root is the app. */
export const appRoot = new URL('../../../', import.meta.url).pathname;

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

/** The test-only sample modules' migrations (modules/_<id>/migrations, numbers 9900 and up), never copied to migrations/. */
function sampleMigrations() {
  const dir = appRoot + 'modules/';
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.startsWith('_') && f !== '_template' && existsSync(dir + f + '/migrations'))
    .flatMap((f) => readdirSync(dir + f + '/migrations').filter((m) => m.endsWith('.sql')).map((m) => dir + f + '/migrations/' + m)).sort();
}

/**
 * kitSamples: true also mounts the test-only sample modules (KIT_SAMPLES = "on") and applies their migrations.
 */
export async function startWorker({ bindings = {}, outbound, durableObjects, d1 = {}, r2, kitSamples = false } = {}) {
  const mf = new Miniflare({
    modules: true, scriptPath: root + 'src/index.js', modulesRoot: appRoot,
    modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
    compatibilityDate: '2026-08-01', d1Databases: { DB: 'test-db-' + Math.random(), ...d1 },
    bindings: { ALLOWED_ORIGINS: 'https://ifc-staging.pages.dev', ...(kitSamples ? { KIT_SAMPLES: 'on' } : {}), ...bindings },
    outboundService: outbound,
    ...(durableObjects ? { durableObjects } : {}),
    ...(r2 ? { r2Buckets: r2 } : {}),
  });
  const db = await mf.getD1Database('DB');
  for (const f of readdirSync(root + 'migrations').sort()) {
    for (const s of splitSql(readFileSync(root + 'migrations/' + f, 'utf8'))) await db.prepare(s).run();
  }
  if (kitSamples) for (const f of sampleMigrations()) for (const s of splitSql(readFileSync(f, 'utf8'))) await db.prepare(s).run();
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
