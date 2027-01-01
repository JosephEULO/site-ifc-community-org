/**
 * Letters for the languages the site's own fonts don't draw (LANG-015). Inter and Cormorant Garamond cover Latin,
 * Vietnamese and Cyrillic; Arabic and Persian, Devanagari, Thai, Chinese, Japanese and Korean use the matching Noto family. Each
 * one loads from Google Fonts, like the site's other fonts, and only when its language is on screen, so nobody else
 * downloads it. styles.css names the families per language (`:root:lang(ar)` and so on); without them the reader's own
 * device fonts show instead.
 */
const FAMILIES: Readonly<Record<string, readonly [sans: string, serif: string]>> = {
  ar: ['Noto+Sans+Arabic', 'Noto+Naskh+Arabic'],
  fa: ['Noto+Sans+Arabic', 'Noto+Naskh+Arabic'],
  hi: ['Noto+Sans+Devanagari', 'Noto+Serif+Devanagari'],
  ja: ['Noto+Sans+JP', 'Noto+Serif+JP'],
  ko: ['Noto+Sans+KR', 'Noto+Serif+KR'],
  th: ['Noto+Sans+Thai', 'Noto+Serif+Thai'],
  zh: ['Noto+Sans+SC', 'Noto+Serif+SC'],
};

/** The stylesheet a language needs, or null when the site's own fonts have its letters. */
export function scriptFontUrl(code: string): string | null {
  const f = FAMILIES[code];
  return f ? `https://fonts.googleapis.com/css2?family=${f[0]}:wght@400;500;600;700&family=${f[1]}:wght@400;500;600&display=swap` : null;
}

/** Adds a language's letters to the page, once. */
export function loadScriptFont(code: string): void {
  const href = scriptFontUrl(code);
  const doc = globalThis.document;
  if (!href || !doc?.head || doc.head.querySelector(`link[data-script-font="${code}"]`)) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.dataset.scriptFont = code;
  doc.head.appendChild(link);
}
