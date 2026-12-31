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

// The twelve newer languages (LANG-015; Persian, LANG-016). The site keeps the same rules in src/core/translate/detect.ts:
// change both together (its test compares the two). Chinese, Japanese, Korean, Hindi, Arabic, Persian, Thai and Russian
// are told by their letters;
// Italian, German, Tagalog and Vietnamese by their small words, beside the four above, which keep their own rule untouched.
/** Letters of languages written without spaces between words, or that glue endings onto a name (Korean). */
export const UNSPACED = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\\p{Script=Thai}';
// (Each pattern starts at a word's edge, so a very long word can't make it slow.)
const NEW_LANGS = [
  ['it', re("\\m(dell|nell|all|dall|sull|quest|quell|un|dov|com|cos)'(?=\\w)|zion[ei]\\M|gli[oae]?\\M|tà\\M|\\mè\\M|\\w(tt|zz|gg|cc|pp|bb|mm|ff)[oai]\\M|\\w{3}(iamo|tori|ati|iti|uti|oni|ali|enti|anti)\\M"), 'il lo gli di del della dello dei degli delle nel nella nei nelle alla alle dal dalla dai dalle sul sulla sui sulle è sono sei siamo una con per mio mia miei tuo tua tuoi tue suo noi voi che chi non più anche ma se come così perché cosa quando dove qui questo questa questi queste quel quella molto tutti tutto tutte ogni nessun nessuno altro altri hai abbiamo hanno essere stato stata stati fare può puoi possono deve vuoi però ciò già sarà viene vengono ci e o da le tu fra tra senza dopo prima sotto sopra ancora oggi domani sabato cerco cerchiamo qualcuno bisogno grazie ciao buongiorno vorrei vorrebbe almeno chiunque membri ruolo ruoli eventi inizia immagine cortometraggio regista riprese attori attrice nostro nostra bello bella bellissimo', re("\\m[ldc]'(?=\\w)")],
  ['de', re('\\m\\w*[äöüß]\\w*|\\m\\w{3,}(ung|ungen|keit|heit|lich|lichen|schaft|isch|ische|ischen)\\M'), 'der die das den dem des es film ein eine einen einem einer eines und oder aber ist sind war bin bist seid sein nicht kein keine ich du wir ihr sie mich mir dich dir uns euch mein meine meinen dein deine deinen deiner unser unsere mit für auf von vom zu zum zur bei beim nach aus an am um im als auch nur noch schon sehr mehr wenn dass weil wie was wer wo hier da dann so bis ab vor seit durch ohne über unter dieser diese dieses diesen diesem alle alles haben habe hast hat hatte werden wird wurde kann können darf dürfen muss müssen soll möchte gibt geht immer jetzt wieder gern gerne gut bitte neue neuen neues jede jeder suche suchen sucht gesucht jemand danke hallo kurzfilm kamera kameramann drehbuch dreh drehen regie heute morgen samstag wochenende'],
  ['tl', re('\\m(ang|ng|mga|yung|iyong|ako|ikaw|siya|kami|tayo|kayo|sila|namin|natin|niya|nila|naman|hindi|kasi|po|opo|ito|iyan|dito|para sa|mayroon|meron|naghahanap|hanap|salamat)\\M|\\m(na|i|nag|mag|pag|ma|naka|paki|ni)-\\w'), 'ang ng mga sa na ay ako ikaw ka siya kami tayo kayo sila ko mo niya namin natin ninyo nila aming ating inyong yung iyong ito iyan iyon dito diyan nito po opo hindi huwag oo may mayroon meron wala walang lang din rin naman nga ba pa kasi dahil kung kapag pero para mula hanggang sino ano saan kailan bakit paano gusto kailangan pwede puwede salamat kumusta maligayang magandang maraming mas naghahanap hanap kasama pelikula maikling sana talaga lahat tao bago isang mag nang si ni kay'],
  ['vi', re('\\m\\w*[đơưăạảấầẩẫậắằẳẵặẹẻẽếềểễệỉĩịọỏốồổỗộớờởỡợụủũứừửữựỳỵỷỹ]\\w*'), 'là và của có không cho một những các với mình tôi em anh chị bạn chúng ta này đó kia ai gì khi nào ở đâu cần tìm phim ngắn quay đang sẽ đã được rất cảm ơn xin chào nhé ạ mọi người làm trong tại hay nếu thì mà để từ đến vì nhưng cũng như vào ra lên khong cua duoc nguoi minh toi ban phim', re('\\m\\w*[êã]\\w*')],
  // These only keep a neighbour from being taken for one of the four above: more small words of Spanish and Portuguese
  // (their own lists stay as they are), and languages the site doesn't have.
  ['es', re('\\m\\w+(ían?|áis|éis)\\M'), 'más ya nos sin que lo la de si se del con una para sus tus cada puede pueden puedes todo todos toda todas desde hasta ser fue han aquí quién qué cómo quiere nada nadie antes después cuándo ese esa eso muestra muestran sea otro otra'],
  ['pt', re('\\m\\w+(ões|êm)\\M'), 'mais já só sem que de se com uma seu sua seus suas cada pode podem todo todos toda todas desde até ser foi aqui quem nada ninguém antes depois ao aos à às pelo pela essa esse outro outra'],
  ['nl', re('\\m\\w*ij\\w*'), 'het een van ik en niet voor met maar ook wat naar als dan nog wel heb hebben zoek iemand bedankt deze dit onze ons aan op te dat wordt'],
  ['id', re('\\m(yang|dengan|untuk|tidak)\\M'), 'yang dan untuk dengan saya aku kami kita tidak ini itu ada akan pada dari adalah atau juga bisa mencari terima kasih ke di sudah belum orang film pendek'],
  ['ro', re('[șțăşţ]'), 'și este sunt pentru cu care nu mai ce am ai pe caut căutăm mulțumesc sau dar'],
  ['ca', re("l·l|\\mamb\\M"), 'els una per un la al amb i és són però què aquest aquesta molt gràcies busco algú estic tinc meu meva'],
  ['sv', re('å|\\m\\w+(ande|heten)\\M'), 'och att det som är jag vi ni inte en ett på med för av til till og er ikke jeg har kan den de søker söker noen någon tack takk'],
].map(([code, marks, words, also = null]) => ({ code, marks, also, words: new Set(words.split(' ')) }));
const NEW_CODES = new Set(['it', 'de', 'tl', 'vi']);

const count = (s, r) => (s.match(r) ?? []).length;
const letters = (script) => new RegExp(`\\p{Script=${script}}`, 'gu');
const runs = (script) => new RegExp(`\\p{Script=${script}}[\\p{Script=${script}}\\p{M}]*`, 'gu');
const [HAN, HIRAGANA, KATAKANA, THAI] = ['Han', 'Hiragana', 'Katakana', 'Thai'].map(letters);
const [HANGUL, DEVANAGARI, ARABIC, CYRILLIC, LATIN] = ['Hangul', 'Devanagari', 'Arabic', 'Cyrillic', 'Latin'].map(runs);
// Said in Chinese and never in Japanese; and words and characters only Japanese writes this way (a title with no kana).
const CHINESE_ONLY = /[这這们們吗嗎很你您她么麼吧呢啊咗嘅唔哋谢还对时说为过让]/u;
const JAPANESE_ONLY = /映画|撮影|俳優|声優|短編|編集|募集中|歓迎|[働込畑図広売読円駅関対実発変気楽応県戦観続検験帰沢浜歳様労営単厳訳価両巻択]/u;
// Other languages in the same letters, by letters and small words of their own: Ukrainian, Bulgarian, Serbian and Kazakh
// beside Russian; Urdu, Pashto and Kurdish beside Arabic and Persian; Marathi and Nepali beside Hindi. The site has none of them.
const NEIGHBOURS = {
  ru: re('\\m\\w*(?:[ієїґўјљњђћџѓќѕәғқңөұүһ]|ъ(?![еёюя]))\\w*|\\m(?:дякую|шукаю|шукаємо|та|або|що|це|съм|това|много|благодаря|тражим|сам|хвала)\\M'),
  // Urdu, Pashto, Kurdish and Sindhi, by letters neither Arabic nor Persian has.
  ar: re('\\m\\w*[ٹڈڑںھہےۓښځڅډړڼڕڵېێۆۇۈەڪٻ]\\w*'),
  hi: re('\\m\\w*ळ\\w*|(?<![\\p{L}\\p{M}])(?:आहे|आहेत|आणि|नाही|मला|माझ्या|मी|आम्ही|पाहिजे|छ|छन्|छु|छौं|हुन्छ|मेरो|हाम्रो|लागि|गर्न|र|भन्ने)(?![\\p{L}\\p{M}])'),
};

// Persian beside Arabic (LANG-016): its own letters (پ چ ژ گ, and its ک and ی, which Arabic writes ك and ي) and small words
// written with letters both share, leaving out the ones Arabic has too (من, به, هم, اما, سلام). And what only Arabic writes.
const PERSIAN = re('\\m\\w*[پچژگکی]\\w*|\\m(?:است|هست|هستم|هستند|بود|بودم|بودند|شده|شدم|شود|را|در|از|با|تا|اگر|دارم|دارد|دارند|دنبال|ممنون|سپاس|خوب|امروز|فردا|شنبه|روز|دو|كه|مي|براي|يك|كنم|كنيد|شما|همان|شوند|باشد|باشند)(?!\\p{M})\\M');
const ARABIC_ONLY = re('\\m\\w*[ةىكي]\\w*|\\mال\\w\\w+');

/** Arabic or Persian: Persian words all through say Persian; one borrowed word in an Arabic post says nothing. */
function arabicOrPersian(s, size) {
  const persian = count(s, PERSIAN) / size;
  if (persian >= 0.25 && persian >= count(s, ARABIC_ONLY) / size) return 'fa';
  return persian >= 0.12 ? null : 'ar';
}

/** Chinese or Japanese: Japanese nearly always has kana, and a few characters settle the rest. */
function chineseOrJapanese(s, han, kana) {
  if (kana === 0) return han < 4 ? null : JAPANESE_ONLY.test(s) && !CHINESE_ONLY.test(s) ? 'ja' : 'zh';
  if (CHINESE_ONLY.test(s) && kana < han) return 'zh'; // a Japanese title quoted in a Chinese post
  return han + kana < 3 ? null : 'ja';
}

/** The language told by the letters, and how much of the text is in them, counted roughly in words. */
function byLetters(s) {
  const han = count(s, HAN);
  const kana = count(s, HIRAGANA) + count(s, KATAKANA);
  const parts = [['zh', (han + kana) / 2], ['ko', count(s, HANGUL)], ['th', count(s, THAI) / 4], ['hi', count(s, DEVANAGARI)], ['ar', count(s, ARABIC)], ['ru', count(s, CYRILLIC)]];
  const [code, size] = parts.reduce((a, b) => (b[1] > a[1] ? b : a));
  if (!size) return { lang: null, share: 0, size };
  const share = size / parts.reduce((n, p) => n + p[1], count(s, LATIN));
  if (code === 'zh') return { lang: chineseOrJapanese(s, han, kana), share, size };
  const tooShort = count(s, /[\p{Script=Hangul}\p{Script=Thai}\p{Script=Devanagari}\p{Script=Arabic}\p{Script=Cyrillic}]/gu) < (code === 'ko' ? 3 : 5);
  const neighbour = NEIGHBOURS[code] ? count(s, NEIGHBOURS[code]) : 0;
  if (tooShort || (neighbour > 0 && neighbour >= size * 0.12)) return { lang: null, share, size };
  return { lang: code === 'ar' ? arabicOrPersian(s, size) : code, share, size };
}

const URLS = /https?:\/\/[^\s，。！？、；：）】」』]+|www\.[^\s，。！？、；：）】」』]+/g;
/** @handles stop where letters written without spaces begin ("谢谢@maya的帮助"); #tags keep them ("#映画"). */
const TAGS = new RegExp(`@(?:(?![${UNSPACED}])[\\p{L}\\p{N}_.-])+|#[\\p{L}\\p{N}_.-]+`, 'gu');

export function detectLang(body) {
  const plain = String(body ?? '').toLowerCase().replace(/```[\s\S]*?```|`[^`]*`/g, ' ').replace(URLS, ' ').replace(TAGS, ' ');
  const told = byLetters(plain.normalize('NFC'));
  // Mostly in one of those scripts: a Latin name or title inside doesn't change it, nor does one such word in an English post.
  if (told.share > 0.5) return told.lang;
  // Names and film titles can outnumber the words around them: when they're no language we know, the letters decide.
  return latinLang(plain) ?? (told.size >= 3 && told.share >= 0.3 ? told.lang : null);
}

/** English, Spanish, French or Portuguese exactly as before, unless Italian, German, Tagalog or Vietnamese clearly fits better. */
function latinLang(plain) {
  const words = plain.match(/[\p{L}']+/gu) ?? [];
  if (words.length < 3) return null;
  const scores = LANGS.map((l) => words.filter((w) => l.words.has(w)).length + 1.5 * count(plain, l.marks));
  let best = 0;
  for (let i = 1; i < 4; i++) if (scores[i] > scores[best]) best = i;
  let second = -1;
  for (let i = 0; i < 4; i++) if (i !== best && scores[i] > second) second = scores[i];
  const first = scores[best] < 2 || scores[best] < second * 1.3 + 0.5 ? null : LANGS[best].code;

  const text = plain.normalize('NFC').replace(/’/g, "'");
  const tokens = text.match(/[\p{L}']+/gu) ?? [];
  const others = NEW_LANGS.map((l) => {
    const hits = tokens.filter((w) => l.words.has(w));
    const marks = 1.5 * count(text, l.marks);
    // "own" leaves out what the first four use too ("una", "con", "na"): those words alone never say Italian or Tagalog.
    return { code: l.code, own: hits.filter((w) => !LANGS.some((x) => x.words.has(w))).length + marks, score: hits.length + marks + (l.also ? 1.5 * count(text, l.also) : 0) };
  });
  const top = others.reduce((a, b) => (b.score > a.score ? b : a));
  if (top.score <= scores[best] || !NEW_CODES.has(top.code)) return first;
  const next = Math.max(scores[best], ...others.filter((o) => o !== top).map((o) => o.score));
  const fits = top.score >= next * 1.3 + 0.5;
  if (top.own >= 2) return fits ? top.code : null;
  return top.own >= 1 && fits ? null : first;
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
