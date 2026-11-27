// The Supabase -> D1 data move: shared pieces (schema, row translation, load order, SQL writing, counts).
// Nothing here talks to a network; move.mjs does the reading and loading.
import { readFileSync } from 'node:fs';

export const schema = JSON.parse(readFileSync(new URL('./schema.json', import.meta.url), 'utf8'));

// Short-lived Supabase-only tables that are not moved (they rebuild themselves).
export const SKIP = new Set(['private_handle_holds', 'private_human_passes']);
// Tables the D1 migrations already seed: Supabase's rows replace the seeded ones.
export const REPLACE = new Set(['community_modules', 'front_site_settings']);

export const tablesToMove = () => schema.tables.filter((t) => !SKIP.has(t.name));

// Parents before children, so every link already exists when a row arrives. A link that loops back to a later table
// (posts.best_answer_id -> comments) is set afterwards by buildFiles, not left to deferred checks.
export function loadOrder(tables = tablesToMove()) {
  const byName = new Map(tables.map((t) => [t.name, t]));
  const done = new Set(), order = [], visiting = new Set();
  const visit = (t) => {
    if (done.has(t.name) || visiting.has(t.name)) return;
    visiting.add(t.name);
    for (const f of t.fks) if (f.ref !== t.name && byName.has(f.ref)) visit(byName.get(f.ref));
    visiting.delete(t.name);
    done.add(t.name);
    order.push(t);
  };
  for (const t of [...tables].sort((a, b) => a.name.localeCompare(b.name))) visit(t);
  return order;
}

const isoOrNull = (v) => {
  if (v === null || v === undefined) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toISOString();
};

// One Supabase value (as PostgREST / row_to_json gives it) -> the D1 value.
export function translateValue(type, v, enums = schema.enums) {
  if (v === null || v === undefined) return null;
  if (type === 'bool') return v === true || v === 't' || v === 'true' ? 1 : 0;
  if (type === 'jsonb' || type === 'json') return typeof v === 'string' ? (isJson(v) ? v : JSON.stringify(v)) : JSON.stringify(v);
  if (type.startsWith('_')) return JSON.stringify(Array.isArray(v) ? v : pgArray(v));
  if (type === 'timestamptz' || type === 'timestamp') return isoOrNull(v);
  if (type === 'bytea') return { blobHex: String(v).replace(/^\\x/, '') };
  if (['int2', 'int4', 'int8', 'numeric', 'float4', 'float8'].includes(type)) return typeof v === 'number' ? v : Number(v);
  if (enums[type] && !enums[type].includes(v)) throw new Error(`value "${v}" is not allowed for ${type}`);
  return v;
}

function isJson(s) { try { JSON.parse(s); return true; } catch { return false; } }
// Postgres text form of a list ({a,"b c"}) in case a list arrives as text.
function pgArray(s) {
  const inner = String(s).replace(/^\{|\}$/g, '');
  if (!inner) return [];
  return inner.match(/("([^"\\]|\\.)*"|[^,]+)/g).map((x) => x.startsWith('"') ? JSON.parse(x) : x);
}

// Rows that need more than a type change.
export function translateRow(table, row, ctx) {
  const out = {};
  // A column missing from the export is left out, so D1's default fills it.
  for (const [name, type] of table.cols) if (row[name] !== undefined) out[name] = translateValue(type, row[name]);
  if (table.name === 'profiles') {
    const isDemo = row.is_demo === true || row.is_ai === true;
    const email = ctx.emails.get(row.id);
    // Demo and AI accounts get an address that can never receive mail, so nobody can sign in as them.
    out.email = isDemo || !email ? `${row.id}@demo.invalid` : String(email).toLowerCase();
    if (out.created_at) out.updated_at = out.created_at;
  }
  if (table.name === 'audit_log') {
    out.action = 'moved_from_supabase';
    if (out.at) out.created_at = out.at;
    // D1 keeps "detail" as JSON; plain words become a JSON string.
    if (out.detail !== null && !isJson(out.detail)) out.detail = JSON.stringify(out.detail);
    if (out.detail === null) out.detail = '{}';
  }
  return out;
}

const q = (n) => '"' + n.replace(/"/g, '""') + '"';
export function sqlLiteral(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'object' && v.blobHex !== undefined) return `X'${v.blobHex}'`;
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  const text = String(v);
  // Text with a line break goes in as its UTF-8 bytes in hex, so every statement stays on one line: the dry run reads
  // one statement per line, and a bio or caption with a line break would otherwise be cut in the middle of its text.
  // (One cast, not a chain of char(10) joins, so even text with thousands of line breaks stays one small expression.)
  if (/[\r\n]/.test(text)) return `cast(X'${Buffer.from(text, 'utf8').toString('hex')}' as text)`;
  return "'" + text.replace(/'/g, "''") + "'";
}

// SQL statements for one table, a few rows per statement, each statement under D1's 100 KB limit.
export function insertStatements(table, rows, maxBytes = 90_000) {
  // Rows with the same columns share statements (a real export gives every row the same columns).
  const groups = new Map();
  for (const r of rows) {
    const key = Object.keys(r).join('\u0000');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.values()].flatMap((g) => insertGroup(table, g, maxBytes));
}

function insertGroup(table, rows, maxBytes) {
  const cols = Object.keys(rows[0]);
  const verb = REPLACE.has(table.name) ? 'insert or replace' : 'insert';
  const head = `${verb} into ${q(table.name)} (${cols.map(q).join(', ')}) values `;
  const stmts = [];
  let cur = [];
  let size = head.length;
  for (const r of rows) {
    const tuple = '(' + cols.map((c) => sqlLiteral(r[c])).join(', ') + ')';
    if (cur.length && size + tuple.length + 2 > maxBytes) { stmts.push(head + cur.join(', ') + ';'); cur = []; size = head.length; }
    cur.push(tuple);
    size += tuple.length + 2;
  }
  if (cur.length) stmts.push(head + cur.join(', ') + ';');
  return stmts;
}

/**
 * Links that point at a table loaded later (a loop, like posts.best_answer_id -> comments while comments -> posts).
 * Remote D1 imports check links as each statement runs, so those columns go in empty first and are set at the end.
 * Links within one table aren't counted: D1's tables have none (profiles' own ones were Supabase-only), and an update
 * on profiles would also touch updated_at.
 */
export function laterLinks(order) {
  const pos = new Map(order.map((t, i) => [t.name, i]));
  const out = new Map();
  for (const t of order) {
    const cols = [];
    for (const f of t.fks) if (f.ref !== t.name && pos.has(f.ref) && pos.get(f.ref) > pos.get(t.name)) cols.push(...f.cols);
    if (cols.length) out.set(t.name, cols);
  }
  return out;
}

// Splits the whole move into files that D1 runs one at a time. Every row only points at rows already loaded, because
// the remote import checks links statement by statement (Nov 26: PRAGMA defer_foreign_keys didn't cover the import).
export function buildFiles(order, rowsByTable, maxFileBytes = 900_000) {
  const later = laterLinks(order);
  const updates = [];
  const files = [];
  let cur = [];
  let size = 0;
  const add = (s) => {
    if (size + s.length > maxFileBytes && cur.length) { files.push(cur.join('\n') + '\n'); cur = []; size = 0; }
    cur.push(s);
    size += s.length;
  };
  for (const t of order) {
    let rows = rowsByTable.get(t.name) || [];
    const cols = later.get(t.name);
    if (cols) {
      if (!t.pk || !t.pk.length) throw new Error(`${t.name} links to a later table but has no primary key`);
      rows = rows.map((r) => {
        const set = cols.filter((c) => r[c] !== null && r[c] !== undefined);
        if (!set.length) return r;
        const where = t.pk.map((k) => `${q(k)} = ${sqlLiteral(r[k])}`).join(' and ');
        updates.push(`update ${q(t.name)} set ${set.map((c) => `${q(c)} = ${sqlLiteral(r[c])}`).join(', ')} where ${where};`);
        return { ...r, ...Object.fromEntries(set.map((c) => [c, null])) };
      });
    }
    for (const s of insertStatements(t, rows)) add(s);
  }
  for (const u of updates) add(u);
  if (cur.length) files.push(cur.join('\n') + '\n');
  return files;
}

// Source counts vs D1 counts. Seeded tables may hold a few extra Worker-only rows.
export function compareCounts(source, target) {
  const rows = [];
  let ok = true;
  for (const [name, n] of Object.entries(source)) {
    const got = target[name] ?? 0;
    const good = REPLACE.has(name) ? got >= n : got === n;
    if (!good) ok = false;
    rows.push({ table: name, supabase: n, d1: got, ok: good });
  }
  return { ok, rows };
}

/**
 * Email addresses for the members being moved, read from Supabase Auth with the service key (read only).
 * Supabase's paged user list can fail as a whole when one Auth record is broken (for example a missing created_at), so
 * each member is read on their own: a broken record stops only that one read, and the report names it (ids only).
 * Demo and AI profiles are skipped: they get a never-deliverable address anyway (translateRow).
 */
export async function readAuthEmails({ url, key, profiles, fetchImpl = fetch, concurrency = 8 }) {
  const h = { apikey: key, Authorization: `Bearer ${key}` };
  const wanted = profiles.filter((p) => !(p.is_demo === true || p.is_ai === true)).map((p) => p.id);
  const emails = {};
  const failed = [], missingDates = [], noEmail = [];
  let next = 0;
  async function worker() {
    while (next < wanted.length) {
      const id = wanted[next++];
      let res;
      try { res = await fetchImpl(`${url}/auth/v1/admin/users/${encodeURIComponent(id)}`, { headers: h }); } catch { failed.push({ id, status: 'network' }); continue; }
      if (!res.ok) { failed.push({ id, status: res.status }); continue; }
      const u = await res.json().catch(() => null);
      if (!u || u.id !== id) { failed.push({ id, status: 'unreadable' }); continue; }
      if (!u.created_at) missingDates.push(id);
      if (u.email) emails[id] = u.email; else noEmail.push(id);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, wanted.length)) }, worker));
  const sort = (a) => a.sort((x, y) => String(x.id ?? x).localeCompare(String(y.id ?? y)));
  return { emails, report: { asked: wanted.length, read: Object.keys(emails).length, failed: sort(failed), missingDates: sort(missingDates), noEmail: sort(noEmail), skippedDemoOrAi: profiles.length - wanted.length } };
}

/** Real members (not demo or AI) who would arrive without an email, so they could not sign in. Ids only. */
export function emailGaps(profiles, emails) {
  return profiles.filter((p) => !(p.is_demo === true || p.is_ai === true) && !emails.get(p.id)).map((p) => p.id).sort();
}

/**
 * The first JSON value in a command's output. `wrangler d1 execute --json` can print more after its JSON (a notice, a
 * second line), and JSON.parse refuses the whole text then. Returns the value and whatever came after it, so the caller
 * can show the extra text instead of failing on it.
 */
export function firstJson(text) {
  const out = String(text);
  // Try each "[" or "{" in turn (a warning like "[WARNING]" can come first), scanning to its matching close.
  for (let start = out.search(/[\[{]/); start >= 0; start = nextOpen(out, start + 1)) {
    const end = matchingClose(out, start);
    if (end < 0) continue;
    try {
      return { value: JSON.parse(out.slice(start, end + 1)), rest: out.slice(end + 1).trim() };
    } catch { /* not JSON, try the next opening bracket */ }
  }
  throw new Error('no complete JSON value in the command output: ' + out.slice(0, 200));
}

function nextOpen(out, from) {
  const i = out.slice(from).search(/[\[{]/);
  return i < 0 ? -1 : from + i;
}

function matchingClose(out, start) {
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < out.length; i++) {
    const c = out[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') { depth--; if (depth === 0) return i; }
  }
  return -1;
}
