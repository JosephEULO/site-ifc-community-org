/**
 * What an email's markup needs for the way a language is written (LANG-015): Arabic and Persian run right to left, and their,
 * Hindi's and Thai's letters join or stack, so spaced-out capitals and tight headings break them. The layouts stay written once, for
 * left to right; forScript() turns the finished email round. English, Spanish, French and Portuguese come back untouched.
 * No fonts are named here: a letter Inter, Georgia or Arial doesn't have is drawn with the reader's own system font.
 */
const RTL = ['ar', 'fa'];
const JOINED = ['ar', 'fa', 'hi', 'th'];
/** The language tag for the page, where the site's code isn't the usual one (as in the app's _meta.json). */
const TAGS = { zh: 'zh-Hans', tl: 'fil' };

export const isRtl = (lang) => RTL.includes(lang);
export const htmlLang = (lang) => TAGS[lang] ?? lang;
/** ' dir="rtl"' for a right-to-left language, nothing otherwise: for elements that say no direction today. */
export const dirAttr = (lang) => (isRtl(lang) ? ' dir="rtl"' : '');
/** The space between letters a label may have in this language. */
export const letterSpacing = (lang, css) => (JOINED.includes(lang) ? '0' : css);

const SWAP = { left: 'right', right: 'left' };
const otherSide = (s) => s.replace(/\b(left|right)\b/, (side) => SWAP[side]);

function styleFor(lang, css) {
  return css.split(';').map((rule) => {
    const colon = rule.indexOf(':');
    const name = rule.slice(0, colon).trim();
    const value = rule.slice(colon + 1).trim();
    if (name === 'letter-spacing') return `${name}:0`;
    if (name === 'line-height' && Number(value) > 1 && Number(value) < 1.35) return `${name}:1.35`;
    if (!isRtl(lang)) return rule;
    // Arabic letters have no italics; a slanted one leans the wrong way.
    if (name === 'font-style') return `${name}:normal`;
    if (/^(margin|padding|border)-(left|right)$/.test(name)) return `${otherSide(name)}:${value}`;
    if (name === 'text-align') return `${name}:${otherSide(value)}`;
    if (name === 'margin' || name === 'padding') {
      const sides = value.split(/\s+/);
      if (sides.length === 4) return `${name}:${sides[0]} ${sides[3]} ${sides[2]} ${sides[1]}`;
    }
    return rule;
  }).join(';');
}

/**
 * The finished email for its language. `keep`: pieces that already look after themselves (the signature area). Only the
 * markup's own styles, sides and direction are touched: everything people wrote is escaped, so it holds no quotes or tags.
 * The direction is said on every block, not only on the page: Gmail drops the page's and Outlook doesn't pass it down.
 */
export function forScript(html, lang, keep = []) {
  if (!JOINED.includes(lang)) return html;
  const [first, ...rest] = keep.filter(Boolean);
  if (first) return html.split(first).map((part) => forScript(part, lang, rest)).join(first);
  const out = html.replace(/ style="([^"]*)"/g, (_all, css) => ` style="${styleFor(lang, css)}"`);
  return isRtl(lang) ? out.replace(/ align="(left|right)"/g, (all) => otherSide(all)).replace(/<(table|td|div|p|h1|h2|blockquote)(?=[ >])(?![^>]*\bdir=)/g, '<$1 dir="rtl"') : out;
}
