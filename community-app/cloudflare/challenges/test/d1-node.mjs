// A small Cloudflare D1 stand-in over Node's built-in SQLite, for offline tests (Node 22+).
// Uses SQLite's own numbered parameters (?1, ?2), so a parameter can repeat, as in D1.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const norm = (v) => v === undefined ? null : (typeof v === 'boolean' ? (v ? 1 : 0) : v);
export function makeD1(...sqlFiles) {
  const db = new DatabaseSync(':memory:');
  for (const f of sqlFiles) db.exec(readFileSync(f, 'utf8'));
  const D1 = {
    prepare(sql) {
      let args = [];
      const st = db.prepare(sql);
      const o = {
        bind(...a) { args = a.map(norm); return o; },
        async first() { return st.get(...args) ?? null; },
        async all() { return { results: st.all(...args) }; },
        async run() { const r = st.run(...args); return { success: true, meta: { changes: Number(r.changes) } }; },
      };
      return o;
    },
    async batch(list) { const out = []; for (const s of list) out.push(await s.run()); return out; },
  };
  return { db, D1 };
}

// Fake R2 bucket with multipart uploads.
export function makeR2() {
  const objects = new Map(); const pending = new Map(); let n = 0;
  return {
    objects,
    async createMultipartUpload(key) { const uploadId = 'mp' + (++n); pending.set(uploadId, { key, parts: [] }); return { uploadId, key }; },
    resumeMultipartUpload(key, uploadId) {
      const p = pending.get(uploadId);
      return {
        async uploadPart(partNumber, body) { const buf = body ? new Uint8Array(await new Response(body).arrayBuffer()) : new Uint8Array(); p.parts[partNumber] = buf; return { partNumber, etag: 'e' + partNumber }; },
        async complete(parts) { const size = parts.reduce((s, x) => s + (p.parts[x.partNumber]?.length || 0), 0); objects.set(key, { size }); pending.delete(uploadId); return { key, size }; },
      };
    },
  };
}
