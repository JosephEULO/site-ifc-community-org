/**
 * Automatic translation of what members write (Languages module, Joey 2026-11-16: "when those members type in their
 * language it's automatically translated to English on the English site", and the same between all four languages).
 *
 * Plain TypeScript with no imports, shared by the app (src/core/translate) and the translate function
 * (supabase/functions/translate, which runs on the Cloudflare functions Worker on staging).
 *
 *  - detectLanguage(): which of the site's languages a text is in, from its common words and letters. Free and
 *    instant, so it runs when something is written (the database has the same rules in SQL, file 60).
 *  - splitForTranslation(): cuts a text into the parts to translate and the parts that must stay exactly as written:
 *    @mentions, links, #hashtags, code, and Markdown list and quote markers at the start of lines.
 *  - translateText(): translates the parts with any translator and puts the text back together.
 *  - workersAiTranslator(): Cloudflare Workers AI (model m2m100-1.2b), free up to 10,000 neurons a day: through the
 *    Worker's AI binding when it runs on Cloudflare, or the Workers AI REST API with an account id and token.
 */

export const TRANSLATABLE_LANGUAGES = ['en', 'es', 'fr', 'pt'] as const;
export type TranslatableLanguage = (typeof TRANSLATABLE_LANGUAGES)[number];

export const TRANSLATION_MODEL = '@cf/meta/m2m100-1.2b';

/** What can be translated, and the column(s) each one has. */
export const TRANSLATABLE: Record<string, readonly string[]> = {
  post: ['body'],
  comment: ['body'],
  message: ['body'],
  lounge: ['body'],
  profile: ['bio'],
  listing: ['headline'],
  event: ['summary', 'description'],
  project: ['summary'],
};

export function isTranslatable(kind: unknown, field: unknown): kind is string {
  return typeof kind === 'string' && typeof field === 'string' && (TRANSLATABLE[kind]?.includes(field) ?? false);
}

// Common words that mostly belong to one language. Kept the same as private.detect_lang() in SQL (file 60).
const WORDS: Record<TranslatableLanguage, readonly string[]> = {
  en: ['the', 'and', 'is', 'are', 'was', 'were', 'you', 'your', 'with', 'this', 'that', 'for', 'have', 'has', 'what', 'who', 'will', 'would', 'just', 'about', 'they', 'it', 'of', 'to', 'my', 'we', 'our', 'be', 'from', 'looking', 'anyone', 'shoot', 'film', 'thanks', 'need', 'can', 'how', 'there', 'their', 'here', 'want'],
  es: ['el', 'los', 'las', 'del', 'y', 'es', 'son', 'está', 'están', 'una', 'por', 'para', 'con', 'que', 'pero', 'como', 'muy', 'yo', 'tú', 'mi', 'tu', 'nosotros', 'hay', 'esto', 'este', 'esta', 'gracias', 'busco', 'buscamos', 'alguien', 'rodaje', 'película', 'cortometraje', 'hola', 'quiero', 'tengo', 'necesito', 'también', 'cuando', 'donde', 'sí', 'pues'],
  fr: ['le', 'les', 'des', 'et', 'est', 'sont', 'une', 'pour', 'avec', 'que', 'qui', 'mais', 'comme', 'très', 'je', 'tu', 'vous', 'nous', 'il', 'elle', 'ce', 'cette', 'sur', 'dans', 'pas', 'merci', 'cherche', 'cherchons', 'quelqu', 'tournage', 'film', 'court', 'bonjour', 'veux', 'avons', 'aussi', 'quand', 'où', 'oui', 'au', 'aux', 'du'],
  pt: ['o', 'os', 'as', 'da', 'do', 'das', 'dos', 'e', 'é', 'são', 'está', 'estão', 'uma', 'um', 'por', 'para', 'com', 'que', 'mas', 'como', 'muito', 'eu', 'você', 'nós', 'meu', 'minha', 'isso', 'este', 'esta', 'obrigado', 'obrigada', 'procuro', 'procuramos', 'alguém', 'filmagem', 'filme', 'curta', 'olá', 'quero', 'tenho', 'preciso', 'também', 'quando', 'onde', 'sim', 'não', 'na', 'no', 'nas', 'nos', 'em'],
};
// Letters and endings that point to one language.
const MARKS: Record<TranslatableLanguage, RegExp> = {
  en: /\b(?:\w+ing|\w+'s|i'm|don't|it's)\b/g,
  es: /[ñ¿¡]|ción\b|\bciones\b/g,
  fr: /[èêëœ]|\b(?:qu|l|d|c|j|n)['’]\w|\beaux?\b/g,
  pt: /[ãõ]|ção\b|ções\b|\blh|nh(?:a|o)\b/g,
};

/** Text with links, mentions, hashtags and code taken out, so they don't sway the guess. */
function plainWords(text: string): string {
  return text
    .replace(/```[\s\S]*?```|`[^`]*`/g, ' ')
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(/[@#][\p{L}\p{N}_.-]+/gu, ' ')
    .toLowerCase();
}

/**
 * The site language a text is written in, or null when it's too short or too unclear to tell (then nothing is
 * translated automatically; readers still get the Translate button).
 */
export function detectLanguage(text: string): TranslatableLanguage | null {
  const plain = plainWords(text ?? '');
  const words = plain.match(/[\p{L}']+/gu) ?? [];
  if (words.length < 3) return null;
  const score: Record<TranslatableLanguage, number> = { en: 0, es: 0, fr: 0, pt: 0 };
  for (const lang of TRANSLATABLE_LANGUAGES) {
    const set = new Set(WORDS[lang]);
    for (const w of words) if (set.has(w)) score[lang] += 1;
    score[lang] += (plain.match(MARKS[lang]) ?? []).length * 1.5;
  }
  const ranked = [...TRANSLATABLE_LANGUAGES].sort((a, b) => score[b] - score[a]);
  const [best, second] = [ranked[0]!, ranked[1]!];
  if (score[best] < 2 || score[best] < score[second] * 1.3 + 0.5) return null;
  return best;
}

export interface Part {
  text: string;
  translate: boolean;
}

// Kept exactly as written: code, links (bare and Markdown targets), @mentions, #hashtags.
const KEEP = /(```[\s\S]*?```|`[^`\n]*`|\]\([^)\s]+\)|https?:\/\/[^\s)]+|www\.[^\s)]+|[@#][\p{L}\p{N}_.-]+)/gu;
// Markdown at the start of a line: list bullets, numbers, quotes, headings.
const LINE_START = /^(\s*(?:[-*+]|\d+[.)]|>|#{1,6})\s+)/;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Two or more capitalised words in a row ("Maya Okafor", "São Paulo", "Rough Cuts"): most likely a name. */
const CAPS_RUN = /\p{Lu}[\p{Ll}\p{M}]+(?:[ '’-]\p{Lu}[\p{Ll}\p{M}]+)+/gu;

/**
 * Plain names written without @ are kept as written too, as well as can be told: the names passed in (the author's
 * and other members' display names) wherever they appear, and runs of two or more capitalised words that don't start
 * a sentence. Display names are never sent to translation on their own.
 */
function keepNames(segment: string, names: RegExp | null): Array<{ text: string; translate: boolean }> {
  const spans: Array<[number, number]> = [];
  if (names) for (const m of segment.matchAll(names)) spans.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
  for (const m of segment.matchAll(CAPS_RUN)) {
    let start = m.index ?? 0;
    const end = start + m[0].length;
    // The first word of a sentence is capitalised anyway: keep only the words after it, if two or more remain.
    const before = segment.slice(0, start);
    if (before.trim() === '' || /[.!?¡¿:;]\s*$/u.test(before)) {
      const words = m[0].split(/[ '’-]/u);
      if (words.length < 3) continue;
      start += words[0]!.length + 1;
    }
    spans.push([start, end]);
  }
  if (!spans.length) return [{ text: segment, translate: true }];
  spans.sort((x, y) => x[0] - y[0]);
  const out: Array<{ text: string; translate: boolean }> = [];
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

/** The parts of a text to translate, and the parts to keep exactly as written (in order, so joining gives the text back). */
export function splitForTranslation(text: string, names: readonly string[] = []): Part[] {
  const usable = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 2))].sort((x, y) => y.length - x.length);
  const nameRe = usable.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${usable.map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'gu') : null;
  const out: Part[] = [];
  const push = (t: string, translate: boolean) => {
    if (!t) return;
    if (translate) {
      const pieces = keepNames(t, nameRe);
      if (pieces.length > 1 || !pieces[0]!.translate) { for (const p of pieces) pushOne(p.text, p.translate); return; }
    }
    pushOne(t, translate);
  };
  const pushOne = (t: string, translate: boolean) => {
    if (!t) return;
    const last = out[out.length - 1];
    const worth = translate && /\p{L}{2,}/u.test(t);
    if (last && last.translate === worth) last.text += t;
    else out.push({ text: t, translate: worth });
  };
  const lines = text.split(/(\n)/);
  for (const line of lines) {
    if (line === '\n') { push('\n', false); continue; }
    const m = line.match(LINE_START);
    const prefix = m ? m[1]! : '';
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

export type Translator = (text: string, from: TranslatableLanguage, to: TranslatableLanguage) => Promise<string>;

/** Roughly how many tokens a text is (for the daily allowance): about one per 3.5 characters, at least one. */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 3.5));
}

/**
 * Translates the translatable parts (keeping their own leading and trailing spaces) and joins everything back.
 * At most 40 parts are sent; a text with more is translated as far as that and the rest kept as written.
 */
export async function translateText(text: string, from: TranslatableLanguage, to: TranslatableLanguage, translator: Translator, names: readonly string[] = []): Promise<string> {
  if (from === to) return text;
  const parts = splitForTranslation(text, names);
  let sent = 0;
  const done = await Promise.all(parts.map(async (p) => {
    if (!p.translate || sent >= 40) return p.text;
    sent += 1;
    const lead = p.text.match(/^\s*/)![0];
    const trail = p.text.match(/\s*$/)![0];
    const core = p.text.slice(lead.length, p.text.length - trail.length);
    if (!core) return p.text;
    const out = (await translator(core, from, to)).trim();
    return lead + (out || core) + trail;
  }));
  return done.join('');
}

interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

function readTranslated(out: unknown): string {
  const o = out as { translated_text?: unknown; result?: { translated_text?: unknown } } | null;
  const text = o?.translated_text ?? o?.result?.translated_text;
  if (typeof text !== 'string') throw new Error('Workers AI gave no translation.');
  return text;
}

/** The Workers AI translator: the Worker's AI binding if there is one, else the REST API (account id + token), else null. */
export function workersAiTranslator(opts: { binding?: unknown; accountId?: string; token?: string; fetchImpl?: typeof fetch }): Translator | null {
  const binding = opts.binding as AiBinding | undefined;
  if (binding && typeof binding.run === 'function') {
    return async (text, from, to) => readTranslated(await binding.run(TRANSLATION_MODEL, { text, source_lang: from, target_lang: to }));
  }
  if (opts.accountId && opts.token) {
    const f = opts.fetchImpl ?? fetch;
    return async (text, from, to) => {
      const res = await f(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(opts.accountId!)}/ai/run/${TRANSLATION_MODEL}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${opts.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, source_lang: from, target_lang: to }),
      });
      if (!res.ok) throw new Error(`Workers AI answered ${res.status}.`);
      return readTranslated(await res.json());
    };
  }
  return null;
}
