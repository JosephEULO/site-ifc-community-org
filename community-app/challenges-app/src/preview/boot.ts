// PREVIEW ONLY. Runs the real Challenges Worker (worker/src) inside the browser, on an in-memory
// SQLite copy of the D1 schema loaded with SAMPLE data. Nothing leaves the page.
// The community sign-in is faked with sample people so you can try each part as a member, judge or organizer.
import initSqlJs from 'sql.js/dist/sql-asm.js';
// @ts-ignore plain JS Worker code
import { handle } from '@worker/src/index.js';
import schema from '@worker/schema.sql?raw';
import migration from '@worker/migrations/0002_app.sql?raw';
import sample from '@seed/sample.sql?raw';
import { setTransport, setTokenSource, notifyDataChange } from '../api/client';

export const PEOPLE = [
  { key: 'sam', id: 'p_sam', display_name: 'Sam Rivera', platform_role: 'member', about: 'Member · leads Paper Lantern Films' },
  { key: 'jo', id: 'p_jo', display_name: 'Jo Park', platform_role: 'member', about: 'Juror on the featured challenges' },
  { key: 'olu', id: 'p_olu', display_name: 'Olu Grant', platform_role: 'super_admin', about: 'Organizer (Super Admin)' },
  { key: 'ana', id: 'p_ana', display_name: 'Ana Ruiz', platform_role: 'member', about: 'Member, new to Challenges' },
] as const;
const token = (k: string) => (k + '_sample_session_').padEnd(44, 'x');

let db: any;
let nowMs = Date.now();
let who: string | null = null;
const listeners = new Set<() => void>();
export const preview = {
  get who() { return who; },
  get now() { return nowMs; },
  signIn(k: string | null) { who = k; try { k ? sessionStorage.setItem('ifc_preview_who', k) : sessionStorage.removeItem('ifc_preview_who'); } catch {} listeners.forEach(f => f()); notifyDataChange(); },
  onChange(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; },
  stages: [
    { key: 'signup', label: 'Sign up' },
    { key: 'making', label: 'Making' },
    { key: 'judging', label: 'Screening and judging' },
    { key: 'winners', label: 'Winners' },
  ],
  stageOf: {} as Record<string, string>,
  jump(slug: string, stage: string) {
    const c = one('SELECT id FROM challenges WHERE slug = ?', [slug]);
    if (!c) return;
    const at = (s: string) => { const r = one('SELECT at FROM challenge_dates WHERE challenge_id = ? AND stage = ?', [c.id, s]); return r ? Date.parse(r.at) : Date.now(); };
    const H = 3600000;
    if (stage === 'signup') { nowMs = Math.min(Date.now(), at('kickoff') - 2 * 86400000); db.run(`UPDATE challenges SET status = 'signup' WHERE id = ?`, [c.id]); }
    if (stage === 'making') { nowMs = at('kickoff') + 20 * H; db.run(`UPDATE challenges SET status = 'live' WHERE id = ?`, [c.id]); }
    if (stage === 'judging' || stage === 'winners') {
      db.run(`UPDATE entries SET status = 'submitted', submitted_at = ?, attestations_json = '{"ticked":[true,true]}' WHERE challenge_id = ? AND status = 'draft' AND title != ''`, [new Date(at('upload') - H).toISOString(), c.id]);
    }
    if (stage === 'judging') { nowMs = at('screen') + H; db.run(`UPDATE challenges SET status = 'judging' WHERE id = ?`, [c.id]); }
    if (stage === 'winners') {
      nowMs = at('winners') + H; const t = new Date(nowMs).toISOString();
      db.run(`UPDATE challenges SET status = 'winners' WHERE id = ?`, [c.id]);
      db.run(`UPDATE awards SET announced_at = COALESCE(announced_at, ?) WHERE challenge_id = ?`, [t, c.id]);
      db.run(`UPDATE feedback SET released_at = COALESCE(released_at, ?) WHERE entry_id IN (SELECT id FROM entries WHERE challenge_id = ?) AND (SELECT feedback_shared FROM challenges WHERE id = ?) = 1`, [t, c.id, c.id]);
    }
    preview.stageOf[slug] = stage;
    listeners.forEach(f => f()); notifyDataChange();
  },
  reset() { load(); nowMs = Date.now(); preview.stageOf = {}; listeners.forEach(f => f()); notifyDataChange(); },
};

function one(sql: string, args: any[]) {
  const st = db.prepare(sql); st.bind(args); const r = st.step() ? st.getAsObject() : null; st.free(); return r;
}
const norm = (v: any) => v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v;
const D1 = {
  prepare(sql: string) {
    let args: any[] = [];
    const o = {
      bind(...a: any[]) { args = a.map(norm); return o; },
      async first() { return one(sql, args); },
      async all() { const st = db.prepare(sql); st.bind(args); const rows: any[] = []; while (st.step()) rows.push(st.getAsObject()); st.free(); return { results: rows }; },
      async run() { db.run(sql, args); return { success: true, meta: { changes: db.getRowsModified() } }; },
    };
    return o;
  },
  async batch(list: any[]) { const r = []; for (const s of list) r.push(await s.run()); return r; },
};

// Fake R2: keeps sizes only, so the multipart upload path runs end to end.
const parts = new Map<string, number[]>(); let mp = 0;
const FILES = {
  async createMultipartUpload(key: string) { const uploadId = 'mp' + (++mp); parts.set(uploadId, []); return { uploadId, key }; },
  resumeMultipartUpload(_key: string, uploadId: string) {
    return {
      async uploadPart(n: number, body: any) { const b = await new Response(body).arrayBuffer(); parts.get(uploadId)![n] = b.byteLength; return { partNumber: n, etag: 'e' + n }; },
      async complete() { parts.delete(uploadId); return {}; },
    };
  },
};

const COMMUNITY = {
  async fetch(r: Request) {
    const t = (r.headers.get('Authorization') || '').slice(7);
    const p = PEOPLE.find(x => token(x.key) === t);
    return p ? Response.json({ me: { id: p.id, display_name: p.display_name, platform_role: p.platform_role } }) : new Response('{}', { status: 401 });
  },
};

let SQL: any;
function load() { db = new SQL.Database(); db.run(schema); db.run(migration); db.run(sample); }

// The preview page may run in a sandboxed frame without Web Crypto. The Worker only uses it to hash
// session tokens for its cache and to make ids, so a plain stand-in is fine for sample data.
function ensureCrypto() {
  const c: any = (globalThis as any).crypto || ((globalThis as any).crypto = {});
  if (!c.randomUUID) c.randomUUID = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch: string) => { const r = Math.random() * 16 | 0; return (ch === 'x' ? r : (r & 3 | 8)).toString(16); });
  if (!c.subtle) c.subtle = { digest: async (_alg: string, data: Uint8Array) => { let h = 2166136261; for (const b of new Uint8Array(data)) h = Math.imul(h ^ b, 16777619); return new Uint32Array([h >>> 0]).buffer; } };
}

export async function bootPreview() {
  ensureCrypto();
  SQL = await (initSqlJs as any)();
  load();
  try { const w = sessionStorage.getItem('ifc_preview_who'); if (w && PEOPLE.some(p => p.key === w)) who = w; } catch {}
  const env = { DB: D1, COMMUNITY, FILES, NOW: () => nowMs, ALLOWED_ORIGINS: '' };
  setTransport((req) => handle(req, env));
  setTokenSource(() => (who ? token(who) : null));
}
