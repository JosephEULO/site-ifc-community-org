/**
 * The languages added after the first four (eleven on Dec 23, 2026, LANG-015; Persian on Dec 31, LANG-016), for everything this service sends: emails, push notifications
 * and call notices. English, Spanish, French and Portuguese keep their words where they always were (push.js, callPush.js,
 * emailLayout.js, emailSignatureArea.js, modules/senders.js, modules/outreach.js, modules/noticeEmailWords.js); each new language is one file here of
 * flat phrases ('mail.hi': '…{{name}}…'), and withNewLanguages() turns them into the same shape as the English object
 * beside it, functions included, so a new language simply joins the existing ones.
 *
 * - A phrase a file doesn't have comes out in English. A language with no phrases at all isn't offered: English whole.
 * - `<key>__no_<param>` is the wording when that argument is missing ("Hi there," for "Hi {{name}},").
 * - Nothing is escaped here: as with the original four, the words come back as plain text and the layouts escape them.
 */
import zh from './zh.js';
import ja from './ja.js';
import ko from './ko.js';
import hi from './hi.js';
import it from './it.js';
import de from './de.js';
import tl from './tl.js';
import ar from './ar.js';
import fa from './fa.js';
import ru from './ru.js';
import vi from './vi.js';
import th from './th.js';

export const PHRASES = { zh, ja, ko, hi, it, de, tl, ar, fa, ru, vi, th };
export const ORIGINAL_LANGS = Object.freeze(['en', 'es', 'fr', 'pt']);
export const NEW_LANGS = Object.freeze(Object.keys(PHRASES).filter((l) => Object.keys(PHRASES[l]).length > 0));
/** Every language this service writes in. */
export const SITE_LANGS = Object.freeze([...ORIGINAL_LANGS, ...NEW_LANGS]);

/** "es", "es-MX", "pt_BR", "zh-Hans" → the language; anything else → English. Many systems call Tagalog "fil". */
export function siteLang(lang) {
  const code = String(lang ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? '';
  const known = code === 'fil' ? 'tl' : code;
  return SITE_LANGS.includes(known) ? known : 'en';
}

/** The new languages' locales for dates and times: Arabic, Persian and Thai with the Gregorian calendar and the digits 0 to 9. */
export const NEW_LOCALES = Object.freeze({
  zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', hi: 'hi-IN', it: 'it-IT', de: 'de-DE', tl: 'fil-PH',
  ar: 'ar-u-ca-gregory-nu-latn', fa: 'fa-IR-u-ca-gregory-nu-latn', ru: 'ru-RU', vi: 'vi-VN', th: 'th-TH-u-ca-gregory-nu-latn',
});

/** The arguments, in order, of every phrase that is a function in the English objects. */
export const PHRASE_ARGS = Object.freeze({
  'mail.hi': ['name'],
  'mail.unsubscribeInOneClick': ['url'],
  'mail.guide.community': ['url'],
  'mail.invite.added': ['inviter'],
  'mail.invite.choose': ['url'],
  'mail.bug.subject': ['reporter'],
  'mail.bug.reported': ['reporter', 'where'],
  'mail.bug.see': ['url'],
  'mail.digest.rsvp': ['url'],
  'mail.digest.discover': ['url'],
  'mail.support.subject': ['member'],
  'mail.support.waiting': ['member', 'subject'],
  'mail.support.reply': ['url'],
  'mail.health.see': ['url'],
  'mail.trial.ends': ['tier', 'when'],
  'mail.trial.change': ['url'],
  'mail.memberAction.hibernatedBack': ['url'],
  'mail.memberAction.suspendedUntil': ['when'],
  'mail.memberAction.why': ['reason'],
  'mail.memberAction.standards': ['url'],
  'mail.memberAction.appealLink': ['days', 'url'],
  'mail.hibernation.soon': ['days', 'when'],
  'mail.hibernation.back': ['url'],
  'mail.payment.keep': ['until', 'url'],
  'mail.lab.seeWhere': ['url'],
  'mail.lab.infoAdd': ['url'],
  'mail.lab.approvedIn': ['url'],
  'invite.signIn': ['url'],
  'invite.open': ['url'],
  'layout.digestHeading': ['n'],
});
/** Every push and call phrase takes the other person's name, whether its words use it or not. */
const argsOf = (key) => PHRASE_ARGS[key] ?? (/^(push|call)\./.test(key) ? ['who'] : []);

/**
 * What `base` loses when an argument is missing, taken out of `text` too. Only needed when two arguments are missing at
 * once: there is a wording for each one missing, not for both ("A member reported a problem:").
 */
function without(text, base, shorter) {
  let start = 0;
  while (start < shorter.length && base[start] === shorter[start]) start += 1;
  let end = 0;
  while (end < shorter.length - start && base[base.length - 1 - end] === shorter[shorter.length - 1 - end]) end += 1;
  const cut = base.slice(start, base.length - end);
  return cut && text.includes(cut) ? text.replace(cut, () => shorter.slice(start, shorter.length - end)) : null;
}

/** One phrase with its arguments filled in, or null when this language can't say it. */
function say(phrases, key, names, values) {
  const base = phrases[key];
  if (base === undefined) return null;
  let text = base;
  names.forEach((name, i) => {
    const shorter = phrases[`${key}__no_${name}`];
    const given = values[i] !== undefined && values[i] !== null && values[i] !== '';
    if (given || shorter === undefined || text === null) return;
    text = text === base ? shorter : without(text, base, shorter);
  });
  // A web address runs until the next space, so one is added when the sentence goes straight on (as Chinese does).
  return text && text.replace(/\{\{(\w+)\}\}(?=([\s\S]?))/g, (_all, name, next) => {
    const value = String(values[names.indexOf(name)] ?? '');
    return value + (name === 'url' && value && next && !/[\s.,;:!?)]/.test(next) ? ' ' : '');
  });
}

/** The English object said with `phrases`: the same keys, strings as strings and functions as functions. */
export function sayIn(phrases, group, english) {
  return Object.fromEntries(Object.entries(english).map(([name, value]) => {
    const key = `${group}.${name}`;
    if (typeof value === 'function') return [name, (...values) => say(phrases, key, argsOf(key), values) ?? value(...values)];
    if (value && typeof value === 'object') return [name, sayIn(phrases, key, value)];
    return [name, phrases[key] ?? value];
  }));
}

/** { en, es, fr, pt } and the new languages in the same shape. change(words, lang) sets what isn't a phrase (a locale). */
export function withNewLanguages(original, group, change = (words) => words) {
  return { ...original, ...Object.fromEntries(NEW_LANGS.map((l) => [l, change(sayIn(PHRASES[l], group, original.en), l)])) };
}

/** The same for one phrase kept as { en: '…', es: '…', … }. */
export function phraseWithNewLanguages(original, key) {
  return { ...original, ...Object.fromEntries(NEW_LANGS.map((l) => [l, PHRASES[l][key] ?? original.en])) };
}
