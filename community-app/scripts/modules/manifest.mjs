/**
 * The module kit's shared reader (KIT-001, Dec 18, 2026): finds every modules/<folder>/module.json, checks it against the
 * rules in src/core/modules/manifest.schema.json, and turns its member level into the module_access rule the data service
 * and the app already use. Used by generate.mjs, check.mjs, new-module.mjs and the tests. Node only, no dependencies.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MODULES_DIR = join(APP, 'modules');
export const DATA = join(APP, 'cloudflare', 'data');
export const LOCALES = join(APP, 'src', 'locales');
/** The site's languages: a folder in src/locales with a _meta.json (review/ holds notes, not a language), English first. */
export const siteLanguages = (dir = LOCALES) => readdirSync(dir).filter((d) => existsSync(join(dir, d, '_meta.json'))).sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b)));
export const LANGS = siteLanguages();
/** The languages whose words are never allowed to wait: a module comes with all four. The others may (src/locales/pending.json). */
export const COMPLETE_LANGS = ['en', 'es', 'fr', 'pt'];

/**
 * Member levels a manifest may name, and the stored level id each one is (the stored ids never change: Emerging is
 * `storyteller`, Creator is `filmmaker`). Talent & Creator is not a level of its own: a member holding both passes a rule
 * that names either.
 */
export const LEVEL_IDS = Object.freeze({ community: 'community', emerging: 'storyteller', talent: 'talent', creator: 'filmmaker', studio: 'studio' });
export const KINDS = ['module', 'feature'];
/** Menu groups a module may go in (src/core/modules/groups.ts MODULE_GROUPS ids). */
export const GROUP_IDS = ['everyday', 'people', 'rooms_events', 'work', 'showcase', 'learn', 'you', 'staff', 'signin', 'outreach', 'production', 'learning'];
export const ID_RE = /^[a-z][a-z0-9_]{2,40}$/;
const KEYS = new Set(['$schema', 'id', 'kind', 'parent', 'group', 'label', 'description', 'defaultOn', 'level', 'migrations', 'tables', 'sample']);
/** Tables every module may read but never create or change in its own migrations. */
const SHARED_TABLES = new Set([]);

/** Folders under modules/ that hold a module (not _template). */
export function moduleFolders(dir = MODULES_DIR) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f !== '_template' && statSync(join(dir, f)).isDirectory() && existsSync(join(dir, f, 'module.json'))).sort();
}

/** module_access's rule for a manifest's `level`, or null when it can't be read. */
export function ruleOf(level) {
  if (!level || typeof level !== 'object') return null;
  const below = level.below ?? 'locked';
  if (below !== 'locked' && below !== 'view') return null;
  if (typeof level.min === 'string' && level.pick === undefined) {
    const tier = LEVEL_IDS[level.min];
    return tier ? { kind: 'min', tier, below } : null;
  }
  if (Array.isArray(level.pick) && level.min === undefined && level.pick.length) {
    const tiers = level.pick.map((n) => LEVEL_IDS[n]);
    return tiers.every(Boolean) && new Set(tiers).size === tiers.length ? { kind: 'pick', tiers, below } : null;
  }
  return null;
}

/** The problems with one manifest (empty when it is fine). Cross-module checks are in check.mjs. */
export function manifestProblems(m, folder) {
  const p = [];
  const where = `modules/${folder}/module.json`;
  if (!m || typeof m !== 'object') return [`${where}: not a JSON object`];
  for (const k of Object.keys(m)) if (!KEYS.has(k)) p.push(`${where}: unknown field "${k}" (src/core/modules/manifest.schema.json lists the fields)`);
  if (typeof m.id !== 'string' || !ID_RE.test(m.id)) p.push(`${where}: id must be lowercase letters, digits and _ (3 to 41 long)`);
  if (folder !== m.id && folder !== `_${m.id}`) p.push(`${where}: the folder must be named after the id (${m.id})`);
  if (Boolean(m.sample) !== folder.startsWith('_')) p.push(`${where}: only a sample's folder starts with _, and a sample must say "sample": true`);
  if (!KINDS.includes(m.kind)) p.push(`${where}: kind must be module or feature`);
  if (m.kind === 'feature' && !m.parent) p.push(`${where}: a feature needs a parent`);
  if (m.parent !== undefined && m.parent !== null && typeof m.parent !== 'string') p.push(`${where}: parent must be a switch id or null`);
  if (!GROUP_IDS.includes(m.group)) p.push(`${where}: group must be one of ${GROUP_IDS.join(', ')}`);
  if (typeof m.label !== 'string' || !m.label.trim()) p.push(`${where}: label is empty`);
  if (typeof m.description !== 'string' || !m.description.trim()) p.push(`${where}: description is empty`);
  if (m.defaultOn !== false) p.push(`${where}: defaultOn must be false (every new switch starts off, rule R-001)`);
  if (m.level === undefined) p.push(`${where}: no level rule (say who can use it, e.g. { "min": "community" })`);
  else if (!ruleOf(m.level)) p.push(`${where}: level must be { "min": <level> } or { "pick": [<levels>] }, with "below": "locked" or "view"; levels are ${Object.keys(LEVEL_IDS).join(', ')}`);
  const block = m.migrations?.block;
  if (m.migrations !== undefined && !(Array.isArray(block) && block.length === 2 && block.every(Number.isInteger) && block[1] >= block[0])) {
    p.push(`${where}: migrations.block must be [first, last] from modules/MIGRATION-BLOCKS.md`);
  }
  if (m.tables !== undefined && !(Array.isArray(m.tables) && m.tables.every((t) => typeof t === 'string' && /^[a-z][a-z0-9_]*$/.test(t)))) p.push(`${where}: tables must be a list of table names`);
  return p;
}

/** Every manifest, read and checked one by one. */
export function readManifests(dir = MODULES_DIR) {
  const out = [];
  const problems = [];
  for (const folder of moduleFolders(dir)) {
    let m;
    try { m = JSON.parse(readFileSync(join(dir, folder, 'module.json'), 'utf8')); } catch (e) {
      problems.push(`modules/${folder}/module.json: not valid JSON (${e.message.split('\n')[0]})`);
      continue;
    }
    const mine = manifestProblems(m, folder);
    problems.push(...mine);
    if (!mine.length) out.push({ ...m, folder, sample: Boolean(m.sample), parent: m.parent ?? null, tables: m.tables ?? [], rule: ruleOf(m.level) });
  }
  return { manifests: out, problems };
}

/** A module folder's own files of one kind. */
export function filesIn(folder, sub, dir = MODULES_DIR) {
  const d = join(dir, folder, sub);
  if (!existsSync(d)) return [];
  return readdirSync(d).filter((f) => statSync(join(d, f)).isFile()).sort();
}

/** The reserved blocks in modules/MIGRATION-BLOCKS.md: id -> [first, last]. */
export function reservedBlocks(dir = MODULES_DIR) {
  const file = join(dir, 'MIGRATION-BLOCKS.md');
  const out = new Map();
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\|\s*`?([a-z][a-z0-9_]*)`?\s*\|\s*(\d{4})\s*[–-]\s*(\d{4})\s*\|/.exec(line);
    if (m) out.set(m[1], [Number(m[2]), Number(m[3])]);
  }
  return out;
}

/** The tables a migration writes to: created, altered, dropped, indexed, inserted into, updated or deleted from. */
export function tablesTouched(sql) {
  const s = sql.replace(/--[^\n]*/g, '').toLowerCase();
  const out = new Set();
  const res = [
    /\bcreate\s+(?:virtual\s+)?table\s+(?:if\s+not\s+exists\s+)?"?([a-z0-9_]+)"?/g,
    /\balter\s+table\s+"?([a-z0-9_]+)"?/g,
    /\bdrop\s+table\s+(?:if\s+exists\s+)?"?([a-z0-9_]+)"?/g,
    /\bcreate\s+(?:unique\s+)?index\s+(?:if\s+not\s+exists\s+)?[a-z0-9_"]+\s+on\s+"?([a-z0-9_]+)"?/g,
    /\binsert\s+(?:or\s+\w+\s+)?into\s+"?([a-z0-9_]+)"?/g,
    /\bupdate\s+"?([a-z0-9_]+)"?\s+set\b/g,
    /\bdelete\s+from\s+"?([a-z0-9_]+)"?/g,
    /\bcreate\s+trigger\s+(?:if\s+not\s+exists\s+)?[a-z0-9_"]+\s+(?:before|after|instead\s+of)\s+\w+(?:\s+of\s+[a-z0-9_, ]+)?\s+on\s+"?([a-z0-9_]+)"?/g,
  ];
  for (const re of res) for (const m of s.matchAll(re)) if (!SHARED_TABLES.has(m[1])) out.add(m[1]);
  return [...out].sort();
}
