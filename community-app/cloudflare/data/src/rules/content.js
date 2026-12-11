// Post and comment rules, ported one for one from the Supabase functions named on each, so members see the same
// words and the same results as today. Piece 2 of moving the app to Cloudflare.
import { chars, plainLength, btrim } from './profile.js';

const CONTROL = /[\x01-\x08\x0B\x0C\x0E-\x1F\x7F​‎‏‪-‮⁠⁦-⁩﻿]/g;

/** private.clean_rich_text */
export function cleanRichText(body) {
  const s = String(body ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(CONTROL, '').replace(/\t/g, ' ');
  return s.replace(/^[ \n]+|[ \n]+$/g, '');
}

/** private.is_safe_href */
export function isSafeHref(href) {
  const h = String(href ?? '');
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(h)) return true;
  if (!/^https?:\/\/[^\s]+$/i.test(h)) return false;
  const authority = /^[A-Za-z]+:\/\/([^/?#]*)/.exec(h)?.[1] ?? '';
  return /^[^@]+$/.test(authority);
}

/** private.rich_text_problems */
export function richTextProblems(body, maxPlain, what) {
  const problems = [];
  const escaped = String(body ?? '').replace(/\\[\s\S]/g, 'x');
  for (const m of escaped.matchAll(/\[[^\]\n]+\]\(([^)\s]+)\)/g)) {
    if (!isSafeHref(m[1])) { problems.push('Links must be web addresses (https://) or email addresses (mailto:), with no password in them.'); break; }
  }
  if (plainLength(body) > maxPlain) problems.push(`${what} can be up to ${maxPlain} characters.`);
  return problems;
}
export const POST_MAX = 2000;
export const COMMENT_MAX = 1000;

const typeOf = (v) => (v === null || v === undefined ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'object' ? 'object' : typeof v);
const MEDIA_KEYS = new Set(['kind', 'items', 'still', 'path', 'projectTitle', 'stage', 'durationSec', 'captions', 'alt', 'streamUid', 'posterPath', 'captionsPath']);
const NOT_HERE = 'Pictures must be uploaded here. Share video and audio as a link in the words of your post.';

/** private.post_media_problems */
export function postMediaProblems(media, author) {
  const problems = [];
  if (media === null || media === undefined) return problems;
  if (typeOf(media) !== 'object') return ['That attachment can’t be used.'];
  const own = new RegExp(`^${author}/[A-Za-z0-9_-]{8,64}\\.(webp|gif|avif)$`);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  if (['src', 'url', 'posterSrc', 'captionsSrc', 'href'].some((k) => has(media, k))) problems.push(NOT_HERE);
  switch (media.kind) {
    case 'images':
      if (typeOf(media.items) !== 'array' || media.items.length < 1 || media.items.length > 4) problems.push('A post can have 1 to 4 images.');
      else {
        for (const item of media.items) {
          if (typeOf(item) === 'object' && (has(item, 'src') || has(item, 'url'))) { problems.push(NOT_HERE); break; }
          if (typeOf(item) !== 'object' || !own.test(typeof item.path === 'string' ? item.path : '')) { problems.push('Each picture must be one you uploaded.'); break; }
          if (chars(typeof item.alt === 'string' ? item.alt : '') > 500) { problems.push('Picture descriptions can be up to 500 characters.'); break; }
        }
      }
      break;
    case 'project':
      if (has(media, 'path') && !own.test(String(media.path ?? ''))) problems.push('The project cover must be a picture you uploaded.');
      if (chars(String(media.projectTitle ?? '')) > 100 || chars(String(media.stage ?? '')) > 40) problems.push('That project title or stage is too long.');
      break;
    case 'image':
      if (has(media, 'path')) problems.push('Use an images attachment for uploaded pictures.');
      break;
    case 'video':
      if (has(media, 'streamUid') && !/^[a-f0-9]{32}$/.test(String(media.streamUid ?? ''))) problems.push('That video can’t be used.');
      break;
    default:
      problems.push('That attachment can’t be used.');
  }
  if (Object.keys(media).some((k) => !MEDIA_KEYS.has(k))) problems.push('That attachment can’t be used.');
  return problems;
}

/** private.post_media_paths: the stored files a post's attachment uses (post_files), with each .webp's .avif twin. */
export function postMediaPaths(media) {
  if (typeOf(media) !== 'object') return [];
  const raw = [];
  if ((media.kind ?? '') !== 'video' && typeof media.path === 'string') raw.push(media.path);
  if (Array.isArray(media.items)) for (const it of media.items) if (it && typeof it.path === 'string') raw.push(it.path);
  return [...new Set([...raw, ...raw.filter((p) => /\.webp$/.test(p)).map((p) => p.replace(/\.webp$/, '.avif'))])];
}

/** private.mentioned_handles: every @handle in the words, links and escaped characters left out. */
export function mentionedHandles(body) {
  const s = String(body ?? '').replace(/\\[\s\S]/g, 'x').replace(/\[[^\]\n]*\]\([^)\s]*\)/g, ' ');
  const out = new Set();
  for (const m of s.matchAll(/(?<=^|[\s(\[{"'“‘,;:!?*_])@([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)/gm)) out.add(m[1].toLowerCase());
  return [...out];
}

/** private.tags_in: #tags, 2 to 40 characters, alphabetical, the first 10 kept (sync_post_tags). */
export function tagsIn(body) {
  const out = new Set();
  for (const m of String(body ?? '').matchAll(/(?<![A-Za-z0-9_&/#])#([A-Za-z0-9][A-Za-z0-9_]*)/g)) {
    if (m[1].length >= 2 && m[1].length <= 40) out.add(m[1].toLowerCase());
  }
  return [...out].sort().slice(0, 10);
}

/** private.clip: a one-line excerpt for the audit log. */
export function clip(body) {
  const t = String(body ?? '').replace(/[*_#>`[\]]|\(https?:\/\/[^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  if (t === '') return '(no text)';
  const c = [...t];
  return c.length > 140 ? c.slice(0, 139).join('') + '…' : t;
}

// private.detect_lang: a small word count for English, Spanish, French and Portuguese; null when unsure.
const W = '[\\p{L}\\p{N}_]';
const re = (s) => new RegExp(s.replace(/\\m/g, `(?<!${W})`).replace(/\\M/g, `(?!${W})`).replace(/\\w/g, W), 'gu');
const LANGS = [
  ['en', re("\\m(\\w+ing|\\w+'s|i'm|don't|it's)\\M"), 'the and is are was were you your with this that for have has what who will would just about they it of to my we our be from looking anyone shoot film thanks need can how there their here want'],
  ['es', re('[ñ¿¡]|ción\\M|\\mciones\\M'), 'el los las del y es son está están una por para con que pero como muy yo tú mi tu nosotros hay esto este esta gracias busco buscamos alguien rodaje película cortometraje hola quiero tengo necesito también cuando donde sí pues'],
  ['fr', re("[èêëœ]|\\m(qu|l|d|c|j|n)['’]\\w|\\meaux?\\M"), 'le les des et est sont une pour avec que qui mais comme très je tu vous nous il elle ce cette sur dans pas merci cherche cherchons quelqu tournage film court bonjour veux avons aussi quand où oui au aux du'],
  ['pt', re('[ãõ]|ção\\M|ções\\M|\\mlh|nh(a|o)\\M'), 'o os as da do das dos e é são está estão uma um por para com que mas como muito eu você nós meu minha isso este esta obrigado obrigada procuro procuramos alguém filmagem filme curta olá quero tenho preciso também quando onde sim não na no nas nos em'],
].map(([code, marks, words]) => ({ code, marks, words: new Set(words.split(' ')) }));

export function detectLang(body) {
  let plain = String(body ?? '').toLowerCase();
  plain = plain.replace(/```[\s\S]*?```|`[^`]*`/g, ' ').replace(/https?:\/\/\S+|www\.\S+/g, ' ').replace(/[@#][\p{L}\p{N}_.-]+/gu, ' ');
  const words = plain.match(/[\p{L}']+/gu) ?? [];
  if (words.length < 3) return null;
  const scores = LANGS.map((l) => words.filter((w) => l.words.has(w)).length + 1.5 * [...plain.matchAll(l.marks)].length);
  let best = 0;
  for (let i = 1; i < 4; i++) if (scores[i] > scores[best]) best = i;
  let second = -1;
  for (let i = 0; i < 4; i++) if (i !== best && scores[i] > second) second = scores[i];
  if (scores[best] < 2 || scores[best] < second * 1.3 + 0.5) return null;
  return LANGS[best].code;
}

/** private.lab_answer_problems */
export function labAnswerProblems(a) {
  const problems = [];
  const obj = typeOf(a) === 'object' ? a : {};
  for (const k of ['background', 'goals', 'feedback']) {
    if (typeof obj[k] !== 'string' || chars(btrim(obj[k])) < 40) problems.push(`${k}: write at least 40 characters`);
    if (chars(typeof obj[k] === 'string' ? obj[k] : '') > 4500) problems.push(`${k}: too long`);
  }
  const link = obj.workLink == null ? '' : String(obj.workLink);
  if (link !== '' && !/^https:\/\/[^\s/]+\.[^\s]+$/.test(link)) problems.push('workLink: must start with https://');
  if (!Array.isArray(obj.interests) || obj.interests.length === 0) problems.push('interests: pick at least one');
  if (obj.agreement !== true) problems.push('agreement: required');
  return problems;
}

/** private.reason_label */
export const REASON_LABELS = {
  spam: 'Spam or scam', harassment: 'Harassment or bullying', hate: 'Hate or discrimination', sexual: 'Sexual content',
  violence: 'Violence or threats', privacy: 'Private information', copyright: 'Someone else\'s work without permission', other: 'Something else',
};
