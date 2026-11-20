// Made-up rows for every table, shaped like a Supabase export, so the whole move can be rehearsed
// without real member data. Links between tables point at real made-up parents.
import { mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { schema, tablesToMove, loadOrder } from './lib.mjs';

let n = 0;
const uuid = () => {
  const h = (++n).toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${h}`;
};

function value(table, [name, type, nullable], i) {
  // Optional words stay empty: most checks on them read "is null or ...".
  if (nullable && (type === 'text' || type === 'citext') && !allowed.has(`${table.name}.${name}`)) return null;
  if (schema.enums[type]) return schema.enums[type][i % schema.enums[type].length];
  switch (type) {
    case 'uuid': return uuid();
    case 'timestamptz': case 'timestamp': return `2026-0${1 + (i % 9)}-15T12:00:00+00:00`;
    case 'date': return `2026-0${1 + (i % 9)}-15`;
    case 'bool': return i % 2 === 0;
    case 'jsonb': case 'json': return {};
    case '_text': return ['a', 'b c'];
    case '_uuid': return [];
    case 'int2': case 'int4': case 'int8': return i + 1;
    case 'numeric': case 'float4': case 'float8': return 1.5 + i;
    case 'bytea': return '\\x' + (n++).toString(16).padStart(8, '0');
    default: return textValue(table, name, i); // text, citext: unique per row
  }
}

// Allowed words from checks like: check ("status" in ('new', 'invited')), per table.
const allowed = new Map();
{
  const dir = new URL('../../migrations/', import.meta.url);
  for (const f of readdirSync(dir)) {
    const sql = readFileSync(new URL(f, dir), 'utf8');
    for (const m of sql.matchAll(/create table if not exists "?(\w+)"? \(([\s\S]*?)\n\);/g)) {
      for (const c of m[2].matchAll(/check \(\s*"?(\w+)"? in \(((?:\s*'[^']*',?)+)\)/g)) {
        allowed.set(`${m[1]}.${c[1]}`, [...c[2].matchAll(/'([^']*)'/g)].map((x) => x[1]));
      }
    }
  }
}

// Text that passes the checks Supabase puts on links, addresses and the like.
function textValue(table, name, i) {
  const words = allowed.get(`${table.name}.${name}`);
  if (words) return words[i % words.length];
  const key = `${table.name}-${name}-${i}`.replace(/_/g, '-');
  if (/url|link|website/.test(name)) return `https://example.test/${key}`;
  if (/email/.test(name)) return `${key}@example.test`;
  return key;
}

export function syntheticExport(rowsPerTable = 2) {
  const tables = tablesToMove();
  const rows = new Map();
  for (const t of tables) {
    const list = [];
    for (let i = 0; i < rowsPerTable; i++) {
      const r = {};
      for (const c of t.cols) r[c[0]] = value(t, c, i);
      list.push(r);
    }
    rows.set(t.name, list);
  }
  // Point every link at a parent row. Repeat so chains (a -> b -> c) settle.
  const order = loadOrder(tables);
  for (let pass = 0; pass < 4; pass++) {
    for (const t of order) {
      for (const f of t.fks) {
        const parent = rows.get(f.ref);
        if (!parent) continue;
        rows.get(t.name).forEach((r, i) => {
          const p = f.ref === t.name ? r : parent[i % parent.length];
          f.cols.forEach((c, k) => { r[c] = p[f.refCols[k]]; });
        });
      }
    }
  }
  return rows;
}

export function writeSyntheticExport(out, rowsPerTable = 2) {
  const rows = syntheticExport(rowsPerTable);
  mkdirSync(join(out, 'raw'), { recursive: true });
  const counts = {};
  const emails = {};
  for (const [name, list] of rows) {
    writeFileSync(join(out, 'raw', name + '.json'), JSON.stringify(list));
    counts[name] = list.length;
  }
  for (const p of rows.get('profiles') || []) emails[p.id] = `${p.handle}@example.test`;
  writeFileSync(join(out, 'raw', '_auth_emails.json'), JSON.stringify(emails));
  writeFileSync(join(out, 'raw', '_counts.json'), JSON.stringify(counts, null, 1));
  return counts;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv[2] || 'move-out';
  const counts = writeSyntheticExport(out, Number(process.argv[3] || 2));
  console.log(`made ${Object.values(counts).reduce((a, b) => a + b, 0)} rows in ${Object.keys(counts).length} tables`);
}
