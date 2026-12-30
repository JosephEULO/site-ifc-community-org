// resume_builder's one-page résumé as printable HTML, with no database: the Worker serves it, the app shows it in a frame
// and prints it (Save as PDF), and the tests read it. Everything from the member is escaped.

export const LAYOUTS = ['actor', 'crew'];
export const PAPERS = { letter: 'letter', a4: 'A4' };
/** The profile sections a résumé can show, in the order they print. */
export const SECTIONS = ['acting-credits', 'filmography', 'production-credits', 'training', 'special-skills', 'skills', 'equipment'];
export const DEFAULT_SECTIONS = {
  actor: ['acting-credits', 'training', 'special-skills'],
  crew: ['production-credits', 'filmography', 'training', 'skills', 'equipment'],
};
const CREDITS = ['acting-credits', 'filmography', 'production-credits'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** A picture address that is safe to put in the page: https, no quotes or spaces. */
export const safeImage = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>()]+$/.test(u) && u.length <= 500 ? u : null);

/**
 * The résumé's content from the profile and the member's choices. `profile` is the profiles row (portfolio and skills
 * parsed), `s` the settings. Only what the member chose is in it.
 */
export function resumeOf(profile, s, words) {
  const portfolio = profile.portfolio && typeof profile.portfolio === 'object' ? profile.portfolio : {};
  const entries = (id) => (Array.isArray(portfolio[id]) ? portfolio[id] : []).map((e) => e?.values ?? {}).slice(0, 30);
  const sections = [];
  for (const id of SECTIONS) {
    if (!s.sections.includes(id)) continue;
    if (CREDITS.includes(id)) {
      const rows = entries(id).filter((v) => v.title).map((v) => ({ title: v.title, role: v.role ?? '', year: v.year ?? '', note: v.note ?? '' }));
      if (rows.length) sections.push({ id, kind: 'credits', title: words.sections[id], rows });
    } else if (id === 'training') {
      const rows = s.training.filter((t) => t.what);
      if (rows.length) sections.push({ id, kind: 'credits', title: words.sections[id], rows: rows.map((t) => ({ title: t.what, role: t.where, year: t.year, note: '' })) });
    } else {
      const items = id === 'skills'
        ? (Array.isArray(profile.skills) ? profile.skills : []).map(String)
        : entries(id).map((v) => v.item).filter(Boolean).map(String);
      if (items.length) sections.push({ id, kind: 'chips', title: words.sections[id], items: items.slice(0, 40) });
    }
  }
  const contact = [s.contact_email, s.contact_phone, s.website].filter(Boolean);
  if (s.show_location && profile.location) contact.unshift(profile.location);
  const avatar = profile.avatar && typeof profile.avatar === 'object' ? profile.avatar : null;
  return {
    name: profile.display_name, pronouns: profile.pronouns ?? '', title: profile.title ?? '', layout: s.layout,
    contact, headshot: s.show_headshot ? safeImage(avatar?.url) : null, sections,
  };
}

/** The whole page. `paper` is 'letter' or 'a4'; the page is sized for it when printed. */
export function renderResume(r, { paper = 'letter', lang = 'en', words }) {
  const size = typeof paper === 'string' && Object.hasOwn(PAPERS, paper) ? PAPERS[paper] : PAPERS.letter;
  const head = `<header><div><h1>${esc(r.name)}</h1>${r.pronouns ? `<p class="pron">${esc(r.pronouns)}</p>` : ''}${r.title ? `<p class="title">${esc(r.title)}</p>` : ''}`
    + `${r.contact.length ? `<p class="contact">${r.contact.map(esc).join(' &middot; ')}</p>` : ''}</div>`
    + `${r.headshot ? `<img class="shot" src="${esc(r.headshot)}" alt="${esc(words.headshot)}" referrerpolicy="no-referrer">` : ''}</header>`;
  const body = r.sections.map((sec) => (sec.kind === 'credits'
    ? `<section><h2>${esc(sec.title)}</h2><table>${sec.rows.map((x) => `<tr><td class="t">${esc(x.title)}</td><td>${esc(x.role)}</td><td>${esc(x.note)}</td><td class="y">${esc(x.year)}</td></tr>`).join('')}</table></section>`
    : `<section><h2>${esc(sec.title)}</h2><p>${sec.items.map(esc).join(' &middot; ')}</p></section>`)).join('');
  const empty = r.sections.length ? '' : `<p class="empty">${esc(words.empty)}</p>`;
  return `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>${esc(words.docTitle.replace('{{name}}', r.name))}</title><style>`
    + `@page{size:${size};margin:0.5in}*{box-sizing:border-box}body{font:11pt/1.35 Georgia,'Times New Roman',serif;color:#111;margin:0 auto;max-width:7.5in;padding:24px}`
    + `header{display:flex;justify-content:space-between;gap:16px;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:12px}h1{font-size:24pt;margin:0;letter-spacing:.02em}`
    + `.pron,.title{margin:2px 0;color:#444}.contact{margin:6px 0 0;font-size:10pt;overflow-wrap:anywhere}.shot{width:1.6in;height:2in;object-fit:cover;border:1px solid #999}`
    + `h2{font:bold 10pt/1 Helvetica,Arial,sans-serif;text-transform:uppercase;letter-spacing:.12em;margin:14px 0 6px;border-bottom:1px solid #bbb;padding-bottom:3px}`
    + `table{width:100%;border-collapse:collapse;font-size:10pt}td{padding:2px 6px 2px 0;vertical-align:top;overflow-wrap:anywhere}td.t{font-weight:bold;width:34%}td.y{text-align:right;white-space:nowrap}`
    + `section{break-inside:avoid}.empty{color:#666}@media print{body{padding:0;max-width:none}}</style></head><body>${head}${body}${empty}</body></html>`;
}

/** The page's own words in the four languages (the app's words for the editor are in i18n/). */
export const WORDS = {
  en: {
    docTitle: '{{name}}: résumé', headshot: 'Headshot',
    empty: 'Nothing to show yet. Add credits or skills to your profile, then choose them for your résumé.',
    sections: { 'acting-credits': 'Acting credits', filmography: 'Filmography', 'production-credits': 'Production credits', training: 'Training', 'special-skills': 'Special skills', skills: 'Skills', equipment: 'Equipment' },
  },
  es: {
    docTitle: '{{name}}: currículum', headshot: 'Foto de cabeza',
    empty: 'Aún no hay nada que mostrar. Añade créditos o habilidades a tu perfil y elígelos para tu currículum.',
    sections: { 'acting-credits': 'Créditos de actuación', filmography: 'Filmografía', 'production-credits': 'Créditos de producción', training: 'Formación', 'special-skills': 'Habilidades especiales', skills: 'Habilidades', equipment: 'Equipo' },
  },
  fr: {
    docTitle: '{{name}} : CV', headshot: 'Portrait',
    empty: 'Rien à montrer pour l’instant. Ajoutez des crédits ou des compétences à votre profil, puis choisissez-les pour votre CV.',
    sections: { 'acting-credits': 'Rôles', filmography: 'Filmographie', 'production-credits': 'Crédits de production', training: 'Formation', 'special-skills': 'Compétences particulières', skills: 'Compétences', equipment: 'Matériel' },
  },
  pt: {
    docTitle: '{{name}}: currículo', headshot: 'Foto de rosto',
    empty: 'Nada para mostrar ainda. Adicione créditos ou habilidades ao seu perfil e escolha-os para o seu currículo.',
    sections: { 'acting-credits': 'Créditos de atuação', filmography: 'Filmografia', 'production-credits': 'Créditos de produção', training: 'Formação', 'special-skills': 'Habilidades especiais', skills: 'Habilidades', equipment: 'Equipamento' },
  },
};
export const wordsFor = (lang) => WORDS[lang] ?? WORDS.en;
