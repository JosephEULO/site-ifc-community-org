// Languages and automatic translation: piece 9 of moving the app to Cloudflare. Ported one for one from
// 20261117600000_languages.sql (language_config, set_language_settings, my_language, set_my_language,
// translation_usage_today, translation_config, translation_take_budget, translation_failed) and the translate Edge
// Function with its rules from supabase/functions/_shared/translate.ts, with the same words.
//
// What differs from Supabase:
// - Translation runs on Cloudflare Workers AI (model @cf/meta/m2m100-1.2b), as the translate function did on staging:
//   through the data service's AI binding (env.AI) when it has one, otherwise the Workers AI REST API with the
//   CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_AI_TOKEN secrets (the function's own names). With neither, every item that
//   needs a fresh translation answers "unavailable", as the function did.
// - A visitor's POST /translate reads saved copies only (content_translations, readable like the original), which is
//   what the app's Supabase twin did by reading the table itself, so a visitor never spends the free daily allowance.
// - Each item is read with the reader's own read rules (as the function read it with the member's sign-in), ported
//   here for each kind; only the saved copy is written.
import { anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { moduleOn } from '../modules.js';
import { Problems } from '../rules/profile.js';
import { detectLang, UNSPACED } from '../rules/content.js';
import { viewerOf, seePost, canModerateSpace } from '../posts.js';
import { projectCtx, projectSql } from './projects.js';
import { moduleAccessFor } from './community.js';
import { profileIsPublic } from '../profiles.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const parse = (s) => { if (s == null) return null; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return null; } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** (now() at time zone 'utc')::date */
const utcDay = () => new Date().toISOString().slice(0, 10);

// The site's languages ----------------------------------------------------------------------------------------------

/** The original four, offered from the start. The newer ones (LANG-015, LANG-016) wait until the Super Admin turns each one on. */
const STARTING_LANGUAGES = ['en', 'es', 'fr', 'pt'];
/** The single language_settings row (made by file 60); missing, it reads as its defaults. */
const DEFAULT_LANGUAGES = { id: 1, enabled_languages: '["en","es","fr","pt"]', auto_translate: 1, daily_token_cap: 300000, member_daily_token_cap: 20000 };
const languageRow = async (env) => (await env.DB.prepare('select * from language_settings order by id desc limit 1').first()) ?? DEFAULT_LANGUAGES;

/** public.language_config */
export async function languageConfig(env) {
  const [s, on] = await Promise.all([languageRow(env), moduleOn(env, 'languages')]);
  return { module: on, languages: on ? parse(s.enabled_languages) ?? ['en'] : ['en'], autoTranslate: s.auto_translate === 1, translateOn: on && s.auto_translate === 1 };
}

async function getLanguageConfig({ env }) {
  return json(await languageConfig(env));
}

/** private.is_super_admin */
const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';

/** text[] from JSON: an array of strings, or Postgres's words when it isn't one. */
function textArray(v) {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v)) refuse('malformed array literal');
  return v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x)));
}

/** public.set_language_settings(enabled, translate, token_cap, member_token_cap): answers the new config. */
async function setLanguageSettings({ env, actor, request }) {
  return run(async () => {
    const { enabled = null, translate = null, tokenCap = null, memberTokenCap = null } = await readJson(request);
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin can change the site\'s languages.');
    const int = (v) => (v === null || v === undefined ? null : Number.isInteger(v) ? v : refuse(`invalid input syntax for type integer: "${v}"`));
    const cap = int(tokenCap);
    const memberCap = int(memberTokenCap);
    if (cap !== null && (cap < 0 || cap > 320000)) refuse('The daily limit can be 0 to 320,000 tokens, Workers AI\'s free amount.');
    if (memberCap !== null && (memberCap < 0 || memberCap > 320000)) refuse('Each member\'s daily limit can be 0 to 320,000 tokens.');
    const langs = [...new Set([...textArray(enabled), 'en'].filter((l) => /^[a-z]{2,3}$/.test(l)))].sort();
    if (langs.length > 20) refuse('That\'s more languages than the site can offer.');
    const before = await languageRow(env);
    const auto = typeof translate === 'boolean' ? (translate ? 1 : 0) : before.auto_translate;
    const next = { enabled: langs, auto, cap: cap ?? before.daily_token_cap, memberCap: memberCap ?? before.member_daily_token_cap };
    const stmts = [];
    // On Supabase the row always existed and the update changed it; here the first save makes it.
    stmts.push(env.DB.prepare(`insert into language_settings (id, enabled_languages, auto_translate, daily_token_cap, member_daily_token_cap, updated_at, updated_by)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7) on conflict (id) do update set enabled_languages = excluded.enabled_languages, auto_translate = excluded.auto_translate,
        daily_token_cap = excluded.daily_token_cap, member_daily_token_cap = excluded.member_daily_token_cap, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(before.id ?? 1, JSON.stringify(next.enabled), next.auto, next.cap, next.memberCap, nowIso(), actor.id));
    stmts.push(auditStatement(env, actor.id, 'module', 'Changed the site\'s languages', {
      before: { languages: parse(before.enabled_languages), autoTranslate: before.auto_translate === 1, dailyTokenCap: before.daily_token_cap, memberDailyTokenCap: before.member_daily_token_cap },
      after: { languages: next.enabled, autoTranslate: next.auto === 1, dailyTokenCap: next.cap, memberDailyTokenCap: next.memberCap },
    }));
    await env.DB.batch(stmts);
    return json(await languageConfig(env));
  });
}

/** public.my_language: null for visitors. */
async function myLanguage(env, actor) {
  if (!actor.signedIn) return null;
  const s = await env.DB.prepare('select language, auto_translate from account_settings where profile_id = ?1').bind(actor.id).first();
  return { language: s?.language ?? null, autoTranslate: s ? s.auto_translate === 1 : true };
}

async function getMyLanguage({ env, actor }) {
  return json(await myLanguage(env, actor));
}

/** public.set_my_language(lang, auto): answers the member's language. */
async function setMyLanguage({ env, actor, request }) {
  return run(async () => {
    const { lang = null, auto = null } = await readJson(request);
    if (!actor.signedIn) refuse('Sign in to save your language.');
    if (lang !== null) {
      const offered = parse((await languageRow(env)).enabled_languages) ?? [];
      if (!offered.includes(lang)) refuse('That language isn\'t offered on the site.');
    }
    const a = typeof auto === 'boolean' ? (auto ? 1 : 0) : null;
    await env.DB.prepare(`insert into account_settings (profile_id, language, auto_translate) values (?1, ?2, coalesce(?3, 1))
      on conflict (profile_id) do update set language = excluded.language, auto_translate = coalesce(?3, account_settings.auto_translate)`).bind(actor.id, lang, a).run();
    return json(await myLanguage(env, actor));
  });
}

/** public.translation_usage_today */
async function translationUsageToday({ env, actor }) {
  return run(async () => {
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin can see this.');
    const s = await languageRow(env);
    const u = await env.DB.prepare('select * from translation_usage where day = ?1').bind(utcDay()).first();
    const saved = (await env.DB.prepare('select count(*) as n from content_translations').first()).n;
    return json({
      tokens: u?.tokens ?? 0, translations: u?.translations ?? 0, refused: u?.refused ?? 0, failures: u?.failures ?? 0,
      cap: s.daily_token_cap, memberCap: s.member_daily_token_cap, saved: Number(saved),
    });
  });
}

/** public.translation_take_budget: the free allowance, the site's day and the reader's own share, taken or refused. */
export async function takeBudget(env, tokens, memberId = null) {
  if (!Number.isInteger(tokens) || tokens < 1) return false;
  const day = utcDay();
  const s = await languageRow(env);
  await env.DB.prepare('insert into translation_usage (day) values (?1) on conflict (day) do nothing').bind(day).run();
  const refused = () => env.DB.prepare('update translation_usage set refused = refused + 1 where day = ?1').bind(day).run();
  if (memberId) {
    await env.DB.prepare('insert into translation_member_usage (day, profile_id) values (?1, ?2) on conflict (day, profile_id) do nothing').bind(day, memberId).run();
    const mine = await env.DB.prepare('update translation_member_usage set tokens = tokens + ?3 where day = ?1 and profile_id = ?2 and tokens + ?3 <= ?4')
      .bind(day, memberId, tokens, s.member_daily_token_cap ?? 0).run();
    if (mine.meta.changes !== 1) { await refused(); return false; }
  }
  const site = await env.DB.prepare('update translation_usage set tokens = tokens + ?2, translations = translations + 1 where day = ?1 and tokens + ?2 <= ?3')
    .bind(day, tokens, s.daily_token_cap ?? 0).run();
  if (site.meta.changes !== 1) {
    // Give the member's share back: the site's allowance said no.
    if (memberId) await env.DB.prepare('update translation_member_usage set tokens = max(0, tokens - ?3) where day = ?1 and profile_id = ?2').bind(day, memberId, tokens).run();
    await refused();
    return false;
  }
  return true;
}

// Translation rules (supabase/functions/_shared/translate.ts) ---------------------------------------------------------

/** The model (M2M100) names all sixteen by the site's own codes, "zh" and "tl" included, so they're sent as they are. */
export const TRANSLATABLE_LANGUAGES = ['en', 'es', 'fr', 'pt', 'zh', 'ja', 'ko', 'hi', 'it', 'de', 'tl', 'ar', 'fa', 'ru', 'vi', 'th'];
export const TRANSLATION_MODEL = '@cf/meta/m2m100-1.2b';
export const TRANSLATABLE = { post: ['body'], comment: ['body'], message: ['body'], lounge: ['body'], profile: ['bio'], listing: ['headline'], event: ['summary', 'description'], project: ['summary'] };
const isTranslatable = (kind, field) => typeof kind === 'string' && typeof field === 'string' && (Object.prototype.hasOwnProperty.call(TRANSLATABLE, kind) && TRANSLATABLE[kind].includes(field));
const isLang = (v) => typeof v === 'string' && TRANSLATABLE_LANGUAGES.includes(v);

// A link ends at Chinese or Japanese punctuation, and an @handle where letters written without spaces begin
// ("看https://example.com，谢谢@maya的帮助"): neither has a space after it there.
const KEEP = new RegExp('(```[\\s\\S]*?```|`[^`\\n]*`|\\]\\([^)\\s]+\\)|(?:https?:\\/\\/|www\\.)[^\\s)，。！？、；：）】」』]+'
  + `|@(?:(?![${UNSPACED}])[\\p{L}\\p{N}_.-])+|#[\\p{L}\\p{N}_.-]+)`, 'gu');
const LINE_START = /^(\s*(?:[-*+]|\d+[.)]|>|#{1,6})\s+)/;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CAPS_RUN = /\p{Lu}[\p{Ll}\p{M}]+(?:[ '’-]\p{Lu}[\p{Ll}\p{M}]+)+/gu;

function keepNames(segment, names, from) {
  const spans = [];
  if (names) for (const m of segment.matchAll(names)) spans.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
  // German capitalises every noun ("Berliner Filmteam"), so capitals don't tell a name there.
  for (const m of from === 'de' ? [] : segment.matchAll(CAPS_RUN)) {
    let start = m.index ?? 0;
    const end = start + m[0].length;
    const before = segment.slice(0, start);
    if (before.trim() === '' || /[.!?¡¿:;]\s*$/u.test(before)) {
      const words = m[0].split(/[ '’-]/u);
      if (words.length < 3) continue;
      start += words[0].length + 1;
    }
    spans.push([start, end]);
  }
  if (!spans.length) return [{ text: segment, translate: true }];
  spans.sort((x, y) => x[0] - y[0]);
  const out = [];
  let at = 0;
  for (const [s0, e0] of spans) {
    if (e0 <= at) continue;
    const s1 = Math.max(s0, at);
    if (s1 > at) out.push({ text: segment.slice(at, s1), translate: true });
    out.push({ text: segment.slice(s1, e0), translate: false });
    at = e0;
  }
  if (at < segment.length) out.push({ text: segment.slice(at), translate: true });
  return out;
}

/** The parts to translate and the parts kept exactly as written (@mentions, links, #tags, code, names, Markdown markers). */
export function splitForTranslation(text, names = [], from = null) {
  const usable = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 2))].sort((x, y) => y.length - x.length);
  // A name's edge is where letters stop, or where letters written without spaces begin ("谢谢Maya的帮助").
  const letter = `(?![${UNSPACED}])[\\p{L}\\p{N}]`;
  const nameRe = usable.length ? new RegExp(`(?<!${letter})(?:${usable.map(escapeRe).join('|')})(?!${letter})`, 'gu') : null;
  const out = [];
  const pushOne = (t, translate) => {
    if (!t) return;
    const last = out[out.length - 1];
    const worth = translate && /\p{L}{2,}|[\p{Script=Devanagari}\p{Script=Thai}]{2,}/u.test(t);
    if (last && last.translate === worth) last.text += t;
    else out.push({ text: t, translate: worth });
  };
  const push = (t, translate) => {
    if (!t) return;
    if (translate) {
      const pieces = keepNames(t, nameRe, from);
      if (pieces.length > 1 || !pieces[0].translate) { for (const p of pieces) pushOne(p.text, p.translate); return; }
    }
    pushOne(t, translate);
  };
  for (const line of text.split(/(\n)/)) {
    if (line === '\n') { push('\n', false); continue; }
    const m = line.match(LINE_START);
    const prefix = m ? m[1] : '';
    push(prefix, false);
    const rest = line.slice(prefix.length);
    let at = 0;
    for (const k of rest.matchAll(KEEP)) {
      const i = k.index ?? 0;
      push(rest.slice(at, i), true);
      push(k[0], false);
      at = i + k[0].length;
    }
    push(rest.slice(at), true);
  }
  return out;
}

const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const MIDDLING = /[\p{Script=Thai}\p{Script=Devanagari}\p{Script=Arabic}\p{Script=Cyrillic}]/gu;
/**
 * About one token per 3.5 characters, at least one. Chinese, Japanese and Korean pack more into a character, so each
 * counts as a whole token, and the other new scripts as one per 2.5: a little high, to stay inside the free allowance.
 */
export function estimateTokens(text) {
  const dense = (text.match(DENSE) ?? []).length;
  const middling = (text.match(MIDDLING) ?? []).length;
  return Math.max(1, Math.ceil((text.length - dense - middling) / 3.5 + dense + middling / 2.5));
}

/**
 * The model learned from sentences of up to 250 tokens and may leave out the end of anything much longer, and a paragraph
 * of Chinese or Thai gets there fast. So with one of the newer languages on either side, a long part goes in pieces of
 * at most this many tokens. Between the original four, parts go whole, as they always have.
 */
const PIECE_TOKENS = 200;
// Where to cut, best first: after a sentence (。！？ need no space after them; . ! ? ؟ ۔ । do), after a comma, then at a space,
// which is all Thai has: it writes no full stops, and leaves a space between phrases.
const CUTS = [
  /(?![。！？｡」』）”’])(?<=[。！？｡][」』）”’]*)|(?=\S)(?<=[.!?…؟۔।॥]["'”’»)]*\s+)/u,
  /(?<=[，、；：])|(?=\S)(?<=[,;:،؛]\s+)/u,
  /(?=\S)(?<=\s)/u,
];
export function inPieces(text, level = 0) {
  if (estimateTokens(text) <= PIECE_TOKENS) return [text];
  // No space to cut at either: between letters, never between a letter and its marks.
  const parts = level < CUTS.length ? text.split(CUTS[level]) : text.match(/\P{M}\p{M}*|\p{M}+/gu);
  const out = [];
  for (const part of parts) {
    for (const piece of level < CUTS.length ? inPieces(part, level + 1) : [part]) {
      if (out.length && estimateTokens(out[out.length - 1] + piece) <= PIECE_TOKENS) out[out.length - 1] += piece;
      else out.push(piece);
    }
  }
  return out;
}

/** Languages whose writing runs on without spaces around names and sentences (Korean glues endings onto names). */
const RUNS_ON = new Set(['zh', 'ja', 'th', 'ko']);
const NO_SPACES = new Set(['zh', 'ja', 'th']);
/** Puts the parts back together. From a language without spaces into one with them, it adds the space that's missing. */
function joinParts(parts, from, to) {
  if (!RUNS_ON.has(from) || NO_SPACES.has(to)) return parts.join('');
  return parts.reduce((text, part) => text + (/[\p{L}\p{M}\p{N}.!?…,;:)`]$/u.test(text) && /^[\p{L}\p{N}@#(`]|^https?:/u.test(part) ? ' ' : '') + part, '');
}

/** Translates the translatable parts (at most 40) and joins everything back. */
export async function translateText(text, from, to, translator, names = []) {
  if (from === to) return text;
  const whole = STARTING_LANGUAGES.includes(from) && STARTING_LANGUAGES.includes(to);
  const parts = splitForTranslation(text, names, from).flatMap((p) => (p.translate && !whole ? inPieces(p.text).map((t) => ({ text: t, translate: true })) : [p]));
  let sent = 0;
  const done = await Promise.all(parts.map(async (p) => {
    if (!p.translate || sent >= 40) return p.text;
    sent += 1;
    const lead = p.text.match(/^\s*/)[0];
    const trail = p.text.match(/\s*$/)[0];
    const core = p.text.slice(lead.length, p.text.length - trail.length);
    if (!core) return p.text;
    const out = (await translator(core, from, to)).trim();
    return lead + (out || core) + trail;
  }));
  return joinParts(done, from, to);
}

function readTranslated(out) {
  const text = out?.translated_text ?? out?.result?.translated_text;
  if (typeof text !== 'string') throw new Error('Workers AI gave no translation.');
  return text;
}

/** workersAiTranslator: the AI binding, else the REST API (account id and token), else null. */
export function translatorFor(env) {
  if (env.AI && typeof env.AI.run === 'function') {
    return async (text, from, to) => readTranslated(await env.AI.run(TRANSLATION_MODEL, { text, source_lang: from, target_lang: to }));
  }
  const accountId = typeof env.CLOUDFLARE_ACCOUNT_ID === 'string' ? env.CLOUDFLARE_ACCOUNT_ID.trim() : '';
  const token = typeof env.CLOUDFLARE_AI_TOKEN === 'string' ? env.CLOUDFLARE_AI_TOKEN.trim() : '';
  if (accountId && token) {
    return async (text, from, to) => {
      const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${TRANSLATION_MODEL}`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, source_lang: from, target_lang: to }),
      });
      if (!res.ok) throw new Error(`Workers AI answered ${res.status}.`);
      return readTranslated(await res.json());
    };
  }
  return null;
}

// Reading an item with the reader's own rules ------------------------------------------------------------------------

/** The events read rules ("see events you may know about", trash, demo, approval, the switches), for one event. */
async function seeEvent(env, v, id) {
  const e = await env.DB.prepare('select * from events where id = ?1').bind(id).first();
  if (!e || e.trashed_at) return null;
  if (e.is_demo === 1 && !v.demo) return null;
  if (!(await moduleOn(env, 'events')) && !v.staff) return null;
  if ((await moduleAccessFor(env, v, 'events')) === 'locked') return null;
  const creator = v.signedIn && e.created_by === v.id;
  if (!(e.approval === 'approved' || creator || canModerateSpace(v, e.space_id))) return null;
  // private.challenges_on is off unless its row says on; a challenge's own events follow it.
  const challengesOn = ((await env.DB.prepare("select enabled from community_modules where id = 'challenges'").first())?.enabled ?? 0) === 1;
  if (!challengesOn && !v.superAdmin && (await env.DB.prepare('select 1 from challenges where kickoff_event_id = ?1 or screening_event_id = ?1').bind(e.id).first())) return null;
  if (!e.space_id) return e;
  const s = await env.DB.prepare('select visibility, trashed_at from spaces where id = ?1').bind(e.space_id).first();
  if (s?.trashed_at) return null;
  const member = v.signedIn && Boolean(await env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(e.space_id, v.id).first());
  if (s && s.visibility === 'private' && !member && !v.superAdmin) return null;
  const off = Boolean(await env.DB.prepare("select 1 from space_modules where space_id = ?1 and module_id = 'events' and enabled = 0").bind(e.space_id).first());
  return !off || canModerateSpace(v, e.space_id) || creator ? e : null;
}

/** The item's text, its stored language and its writer, or null when the reader may not read it. */
async function readItem(env, v, kind, id, field) {
  if (kind === 'post') {
    const p = await seePost(env, v, id);
    return p ? { text: p.body, lang: p.lang, author: p.author_id } : null;
  }
  if (kind === 'comment') {
    const c = await env.DB.prepare(`select c.* from comments c join profiles a on a.id = c.author_id where c.id = ?1 and c.trashed_at is null and a.trashed_at is null`).bind(id).first();
    const p = c ? await seePost(env, v, c.post_id) : null;
    if (!p || (c.hidden_at && !canModerateSpace(v, p.space_id))) return null;
    return { text: c.body, lang: c.lang, author: c.author_id };
  }
  if (kind === 'message') {
    const d = v.signedIn ? await env.DB.prepare(`select d.body, d.lang, d.sender_id from direct_messages d where d.id = ?1 and d.hidden_at is null
      and exists (select 1 from conversation_members m where m.conversation_id = d.conversation_id and m.profile_id = ?2)`).bind(id, v.id).first() : null;
    return d ? { text: d.body, lang: d.lang, author: d.sender_id } : null;
  }
  if (kind === 'lounge') {
    const m = v.signedIn ? await env.DB.prepare(`select m.body, m.lang, m.author_id from lounge_messages m left join profiles p on p.id = m.author_id
      where m.id = ?1 and (m.hidden_at is null or ?2 = 1) and (p.id is null or p.trashed_at is null)`).bind(id, v.staff ? 1 : 0).first() : null;
    return m ? { text: m.body, lang: m.lang, author: m.author_id } : null;
  }
  if (kind === 'profile') {
    const p = await env.DB.prepare('select id, bio, lang, trashed_at, is_demo from profiles where id = ?1').bind(id).first();
    if (!p || (p.trashed_at && p.id !== v.id) || (p.is_demo === 1 && !v.demo)) return null;
    // The bio is part of the full profile: a visitor reads it only when the member made the profile public.
    if (!v.signedIn && !(await profileIsPublic(env, p.id))) return null;
    return { text: p.bio, lang: p.lang, author: p.id };
  }
  if (kind === 'listing') {
    // "see your own listing": the member's own, or the Super Admin.
    if (!v.signedIn || (id !== v.id && !v.superAdmin)) return null;
    const l = await env.DB.prepare('select headline, lang, profile_id from talent_listings where profile_id = ?1').bind(id).first();
    return l ? { text: l.headline, lang: l.lang, author: l.profile_id } : null;
  }
  if (kind === 'event') {
    const e = await seeEvent(env, v, id);
    return e ? { text: e[field], lang: e.lang, author: e.created_by } : null;
  }
  if (kind === 'project') {
    const ctx = await projectCtx(env, v);
    const p = await env.DB.prepare(`select p.summary, p.lang, p.owner_id from projects p where p.id = ?2 and ${projectSql(v, ctx, 'p')}`).bind(v.id, id).first();
    return p ? { text: p.summary, lang: p.lang, author: p.owner_id } : null;
  }
  return null;
}

const savedCopy = (env, item, to) => env.DB.prepare('select body, source_lang from content_translations where kind = ?1 and item_id = ?2 and field = ?3 and lang = ?4')
  .bind(item.kind, item.id, item.field, to).first();

/**
 * POST /translate: the translate function for members (translated once, then saved), and for visitors the saved
 * copies only. Answers { items: [{ kind, id, field, status, text?, from? }] }.
 */
async function translate({ env, actor, request }) {
  let body;
  try { body = await readJson(request, 32 * 1024); } catch { return json({ error: 'That request can’t be read.' }, 400); }
  const to = body?.to;
  if (!isLang(to) || !Array.isArray(body.items) || body.items.length === 0 || body.items.length > 20) return json({ error: 'Send a language and 1 to 20 items.' }, 400);
  const items = [];
  for (const i of body.items) {
    if (!i || !isTranslatable(i.kind, i.field) || typeof i.id !== 'string' || !UUID.test(i.id)) return json({ error: 'One of the items can’t be translated.' }, 400);
    items.push({ kind: i.kind, id: i.id, field: i.field });
  }
  const v = await viewerOf(env, actor);
  // A visitor reads saved copies of what they may read, and nothing is translated for them.
  if (!v.signedIn) {
    const out = [];
    for (const item of items) {
      const readable = await readItem(env, v, item.kind, item.id, item.field);
      const row = readable ? await savedCopy(env, item, to) : null;
      out.push(row ? { ...item, status: 'ok', text: row.body, ...(row.source_lang ? { from: row.source_lang } : {}) } : { ...item, status: 'unavailable' });
    }
    return json({ items: out });
  }
  const cfg = await languageConfig(env);
  if (!cfg.translateOn || !cfg.languages.includes(to)) return json({ items: items.map((i) => ({ ...i, status: 'off' })) });
  const translator = translatorFor(env);
  const answers = [];
  for (const item of items) {
    const row = await readItem(env, v, item.kind, item.id, item.field);
    const text = row?.text;
    if (typeof text !== 'string') { answers.push({ ...item, status: 'missing' }); continue; }
    const from = isLang(row.lang) ? row.lang : detectLang(text);
    if (!from) { answers.push({ ...item, status: 'unknown' }); continue; }
    if (from === to) { answers.push({ ...item, status: 'same', from }); continue; }
    // A newer language is off in both directions until the Super Admin turns it on: nothing is translated from it either.
    if (!STARTING_LANGUAGES.includes(from) && !cfg.languages.includes(from)) { answers.push({ ...item, status: 'off', from }); continue; }
    const saved = await savedCopy(env, item, to);
    if (typeof saved?.body === 'string') { answers.push({ ...item, status: 'ok', text: saved.body, from }); continue; }
    if (!translator) { answers.push({ ...item, status: 'unavailable', from }); continue; }
    if (!(await takeBudget(env, estimateTokens(text) * 2, v.id))) { answers.push({ ...item, status: 'unavailable', from }); continue; }
    try {
      // Display names are never sent to translation: the author's and the reader's are kept wherever they appear.
      const ids = [...new Set([v.id, typeof row.author === 'string' ? row.author : null].filter(Boolean))];
      const people = (await env.DB.prepare(`select display_name from profiles where id in (${ids.map((_, k) => '?' + (k + 1)).join(',')})`).bind(...ids).all()).results;
      const names = people.flatMap((p) => { const n = typeof p.display_name === 'string' ? p.display_name.trim() : ''; return n ? [n, ...n.split(/\s+/).filter((w) => w.length >= 3)] : []; });
      const out = await translateText(text, from, to, translator, names);
      await env.DB.prepare(`insert into content_translations (kind, item_id, field, lang, source_lang, body, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        on conflict (kind, item_id, field, lang) do update set source_lang = excluded.source_lang, body = excluded.body`)
        .bind(item.kind, item.id, item.field, to, from, out.slice(0, 12000), nowIso()).run();
      answers.push({ ...item, status: 'ok', text: out, from });
    } catch (e) {
      console.error('translate failed', e);
      // public.translation_failed
      await env.DB.prepare('insert into translation_usage (day, failures) values (?1, 1) on conflict (day) do update set failures = translation_usage.failures + 1').bind(utcDay()).run();
      answers.push({ ...item, status: 'unavailable', from });
    }
  }
  return json({ items: answers });
}

export const translateRoutes = [
  { method: 'GET', path: '/languages/config', module: 'languages', allow: anyone, handler: getLanguageConfig },
  { method: 'POST', path: '/languages/settings', module: 'languages', allow: anyone, handler: setLanguageSettings },
  { method: 'GET', path: '/languages/mine', module: 'languages', allow: anyone, handler: getMyLanguage },
  { method: 'POST', path: '/languages/mine', module: 'languages', allow: anyone, handler: setMyLanguage },
  { method: 'GET', path: '/languages/usage', module: 'languages', allow: anyone, handler: translationUsageToday },
  { method: 'POST', path: '/translate', module: 'languages', allow: anyone, handler: translate },
];
