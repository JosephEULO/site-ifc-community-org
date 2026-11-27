#!/usr/bin/env node
// Copies every file in a Supabase project's Storage buckets to a local folder, for the final backup before Supabase
// is retired (Plan.md Phase 5). Read only: it lists and downloads, and never changes or deletes anything in Supabase.
//
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... node storage-export.mjs <out-folder>
//
// Writes <out-folder>/<bucket>/<path> for each file and <out-folder>/manifest.json (bucket, path, size, sha256).
// The key is read from the environment only and never printed.
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';

const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const out = process.argv[2];
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base) || !key || !out) {
  console.error('Needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and an output folder.');
  process.exit(2);
}
const headers = { Authorization: `Bearer ${key}`, apikey: key };

async function api(path, init = {}) {
  const res = await fetch(`${base}/storage/v1${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path.split('?')[0]} answered ${res.status}`);
  return res;
}

async function listAll(bucket, prefix = '') {
  const files = [];
  for (let offset = 0; ; offset += 1000) {
    const res = await api(`/object/list/${encodeURIComponent(bucket)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    const page = await res.json();
    for (const item of page) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null || item.id === undefined) files.push(...(await listAll(bucket, path))); // a folder
      else files.push({ path, size: item.metadata?.size ?? null });
    }
    if (page.length < 1000) break;
  }
  return files;
}

const buckets = await (await api('/bucket')).json();
const manifest = [];
let total = 0;
for (const b of buckets) {
  const files = await listAll(b.id);
  for (const f of files) {
    const res = await api(`/object/authenticated/${encodeURIComponent(b.id)}/${f.path.split('/').map(encodeURIComponent).join('/')}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    const dest = join(out, b.id, f.path);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, bytes);
    manifest.push({ bucket: b.id, path: f.path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    total += bytes.length;
  }
  console.log(`${b.id}: ${files.length} files`);
}
await mkdir(out, { recursive: true });
await writeFile(join(out, 'manifest.json'), JSON.stringify({ buckets: buckets.map((b) => b.id), files: manifest }, null, 2));
console.log(`Storage: ${manifest.length} files, ${total} bytes, ${buckets.length} buckets`);
