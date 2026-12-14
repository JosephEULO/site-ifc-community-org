/**
 * The branded email layout (email_template_v2; owner's request Dec 14, 2026). One layout for every email the site
 * sends: the weekly summary, guide notes, Lab and membership emails, team alerts, invites, the sign-in code and the
 * newsletter.
 *
 * - The IFC logo at the top on the near-black band, served from our own site (/email/ifc-logo.png), with alt text that
 *   shows in gold when pictures are blocked.
 * - The site's colours and type (Georgia headings, Arial for small print, the logo's gold), a clear heading, paragraphs,
 *   a highlighted code, a button, and event and post cards (date tile, place, button).
 * - A footer with the unsubscribe link (for emails you can turn off) and the email settings link.
 * - Tables with the styles written on each element, 600px wide at most, so Gmail, Outlook and Apple Mail keep it and it
 *   fits a phone; a plain-text version of everything alongside.
 * - Dark-mode safe: color-scheme light dark, dark colours for mail apps that honour prefers-color-scheme (Apple Mail,
 *   iOS Mail, Outlook for Mac), and a design that still reads when Gmail inverts it (the logo band is dark either way).
 *
 * Nothing here is used while the switch is off; senders keep their current emails.
 */

// The site's colours, written out because mail apps don't read the site's stylesheet.
export const BRAND = {
  ink: '#14120f', gold: '#fcc01a', goldInk: '#836102', red: '#c62f2a', paper: '#f2efe8', card: '#ffffff', text: '#1d1b18',
  muted: '#6b665c', line: '#e6e1d6',
  // Dark mode (mail apps that honour prefers-color-scheme).
  darkPaper: '#0b0b0d', darkCard: '#16151a', darkText: '#f2f1ee', darkMuted: '#b0b0b4', darkLine: '#2a2a30',
};
const SANS = 'Arial,Helvetica,sans-serif';
const SERIF = "Georgia,'Times New Roman',serif";

/** The words the layout itself needs, in the four languages the emails are written in. */
const WORDS = {
  en: { logoAlt: 'Indie Film Collective', unsubscribe: 'Unsubscribe', settings: 'Email settings', rsvp: 'RSVP', read: 'Read', view: 'Open', tz: 'ET', by: 'By',
    whyRequired: 'You get this email because of your account with the Indie Film Collective.', events: 'Coming up', posts: 'From the community',
    textUnsubscribe: 'Unsubscribe:', textSettings: 'Email settings:' },
  es: { logoAlt: 'Indie Film Collective', unsubscribe: 'Darte de baja', settings: 'Configuración de correo', rsvp: 'Confirmar asistencia', read: 'Leer', view: 'Abrir', tz: 'ET', by: 'Por',
    whyRequired: 'Recibes este correo por tu cuenta en el Indie Film Collective.', events: 'Próximamente', posts: 'De la comunidad',
    textUnsubscribe: 'Darte de baja:', textSettings: 'Configuración de correo:' },
  fr: { logoAlt: 'Indie Film Collective', unsubscribe: 'Se désabonner', settings: 'Réglages des e-mails', rsvp: 'Je participe', read: 'Lire', view: 'Ouvrir', tz: 'ET', by: 'Par',
    whyRequired: 'Vous recevez cet e-mail en raison de votre compte à l’Indie Film Collective.', events: 'À venir', posts: 'De la communauté',
    textUnsubscribe: 'Se désabonner :', textSettings: 'Réglages des e-mails :' },
  pt: { logoAlt: 'Indie Film Collective', unsubscribe: 'Cancelar inscrição', settings: 'Configurações de e-mail', rsvp: 'Confirmar presença', read: 'Ler', view: 'Abrir', tz: 'ET', by: 'Por',
    whyRequired: 'Você recebe este e-mail por causa da sua conta no Indie Film Collective.', events: 'Em breve', posts: 'Da comunidade',
    textUnsubscribe: 'Cancelar inscrição:', textSettings: 'Configurações de e-mail:' },
};
const LOCALE = { en: 'en-US', es: 'es-ES', fr: 'fr-FR', pt: 'pt-BR' };
const langOf = (lang) => (WORDS[lang] ? lang : 'en');
export const layoutWords = (lang) => WORDS[langOf(lang)];

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const trimSlash = (u) => String(u ?? '').replace(/\/+$/, '');
const isHttps = (u) => /^https:\/\/[^\s"'<>]+$/.test(String(u ?? ''));

/**
 * A title fit for an email: formatting marks and stray brackets removed, spaces collapsed, at most 90 characters.
 * Only tidies how a title looks; what it says is the event's own (Engineer 6 fixes event titles at their source).
 */
export function cleanTitle(title, max = 90) {
  const t = String(title ?? '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_#>`~|]+/g, '')
    .replace(/[​-‏‪-‮⁦-⁩]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([:,.;!?])/g, '$1')
    .trim();
  const chars = [...t];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : t;
}

/** Escaped text with https addresses turned into links (a full stop or comma after an address stays with the sentence). */
function linkify(line, colour) {
  return String(line).split(/(https:\/\/[^\s<>"']+)/g).map((p, i) => {
    if (i % 2 === 0) return esc(p);
    const m = /^(.*?)([.,;:!?)]*)$/.exec(p);
    return `<a href="${esc(m[1])}" class="m-link" style="color:${BRAND.goldInk}">${esc(m[1])}</a>${esc(m[2])}`;
  }).join('');
}

/** A button that looks like one in every mail app, Outlook too (no images, no CSS it ignores). */
export function emailButton(href, label) {
  if (!isHttps(href)) return '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td class="m-btn" bgcolor="${BRAND.ink}" style="background:${BRAND.ink};border-radius:6px">`
    + `<a href="${esc(href)}" class="m-btn-a" style="display:inline-block;padding:12px 22px;font-family:${SANS};font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:6px">${esc(label)}</a>`
    + '</td></tr></table>';
}

function dateTile(iso, locale) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return {
    month: d.toLocaleString(locale, { timeZone: 'America/New_York', month: 'short' }).toUpperCase().replace('.', ''),
    day: d.toLocaleString(locale, { timeZone: 'America/New_York', day: 'numeric' }),
    when: d.toLocaleString(locale, { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
  };
}

/** One event or post card: { kind: 'event' | 'post', title, date, where?, by?, summary?, href, image?, button? }. */
function cardHtml(c, w, locale) {
  const title = esc(cleanTitle(c.title, c.kind === 'post' ? 140 : 90));
  const href = isHttps(c.href) ? c.href : null;
  const linked = (inner) => (href ? `<a href="${esc(href)}" class="m-text" style="color:${BRAND.text};text-decoration:none">${inner}</a>` : inner);
  const summary = c.summary ? `<p class="m-text" style="margin:6px 0 0;font-family:${SERIF};font-size:15px;line-height:1.5;color:${BRAND.text}">${esc(c.summary)}</p>` : '';
  const action = href ? `<div style="height:12px;line-height:12px;font-size:0">&nbsp;</div>${emailButton(href, c.button ?? (c.kind === 'event' ? w.rsvp : w.read))}` : '';
  let body;
  if (c.kind === 'event') {
    const tile = dateTile(c.date, locale);
    const meta = [tile ? `${tile.when} ${w.tz}` : '', c.where ? cleanTitle(c.where, 80) : ''].filter(Boolean).join(' · ');
    body = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
      + (tile ? `<td width="64" valign="top" style="width:64px;padding:0 16px 0 0"><table role="presentation" width="64" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${BRAND.red}" style="background:${BRAND.red};border-radius:6px;padding:8px 0;font-family:${SANS};color:#ffffff">`
        + `<div style="font-size:12px;font-weight:bold;letter-spacing:1px;line-height:1.2">${esc(tile.month)}</div><div style="font-size:26px;font-weight:bold;line-height:1.1">${esc(tile.day)}</div></td></tr></table></td>` : '')
      + `<td valign="top"><p class="m-text" style="margin:0;font-family:${SERIF};font-size:18px;line-height:1.3;font-weight:bold;color:${BRAND.text}">${linked(title)}</p>`
      + (meta ? `<p class="m-muted" style="margin:4px 0 0;font-family:${SANS};font-size:13px;line-height:1.4;color:${BRAND.muted}">${esc(meta)}</p>` : '')
      + `${summary}${action}</td></tr></table>`;
  } else {
    const meta = c.by ? `${w.by} ${cleanTitle(c.by, 60)}` : '';
    body = `<p class="m-text" style="margin:0;font-family:${SERIF};font-size:17px;line-height:1.4;font-weight:bold;color:${BRAND.text}">${linked(title)}</p>`
      + (meta ? `<p class="m-muted" style="margin:4px 0 0;font-family:${SANS};font-size:13px;line-height:1.4;color:${BRAND.muted}">${esc(meta)}</p>` : '')
      + summary + action;
  }
  const picture = c.image && isHttps(c.image)
    ? `<tr><td style="padding:0;line-height:0">${href ? `<a href="${esc(href)}">` : ''}<img src="${esc(c.image)}" width="536" alt="${title}" style="display:block;width:100%;max-width:536px;height:auto;border:0"/>${href ? '</a>' : ''}</td></tr>`
    : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="m-card" bgcolor="${BRAND.card}" style="background:${BRAND.card};border:1px solid ${BRAND.line};border-radius:8px;border-collapse:separate;margin:0 0 16px">`
    + picture + `<tr><td class="card-pad" style="padding:16px 20px 20px">${body}</td></tr></table>`;
}

function cardText(c, w, locale) {
  const tile = c.kind === 'event' ? dateTile(c.date, locale) : null;
  const meta = c.kind === 'event'
    ? [tile ? `${tile.when} ${w.tz}` : '', c.where ? cleanTitle(c.where, 80) : ''].filter(Boolean).join(' · ')
    : (c.by ? `${w.by} ${cleanTitle(c.by, 60)}` : '');
  return [`- ${cleanTitle(c.title, c.kind === 'post' ? 140 : 90)}`, meta ? `  ${meta}` : '', c.summary ? `  ${c.summary}` : '', isHttps(c.href) ? `  ${c.button ?? (c.kind === 'event' ? w.rsvp : w.read)}: ${c.href}` : '']
    .filter(Boolean).join('\n');
}

/**
 * The whole email.
 * input: {
 *   lang, siteUrl, logoUrl?, subject, heading?, preheader?,
 *   blocks: [{ p } | { quote } | { code } | { button: { href, label } } | { small } | { cards: { heading?, items } }],
 *   signOff?,                                  // the sign-off lines ("The Indie Film Collective team")
 *   footer: { note?, unsubscribeUrl?, settingsUrl? }, isTest?, testNote?,
 *   noLinks?,                                  // the sign-in code: no links at all (the logo isn't linked, no settings link)
 * }
 * Answers { subject, html, text }.
 */
export function brandedEmail(input) {
  const w = layoutWords(input.lang);
  const lang = langOf(input.lang);
  const locale = LOCALE[lang];
  const site = trimSlash(input.siteUrl || 'https://community.theindiefilmcollective.org');
  const logo = isHttps(input.logoUrl) ? input.logoUrl : `${site}/email/ifc-logo.png`;
  const subject = String(input.subject ?? '').replace(/[\r\n]+/g, ' ').trim();
  const heading = input.heading === undefined ? subject : String(input.heading ?? '').trim();
  const blocks = input.blocks ?? [];
  const footer = input.footer ?? {};
  const settingsUrl = isHttps(footer.settingsUrl) ? footer.settingsUrl : `${site}/settings`;
  const unsubscribeUrl = isHttps(footer.unsubscribeUrl) ? footer.unsubscribeUrl : null;
  const P = (inner, extra = '') => `<p class="m-text" style="margin:0 0 16px;font-family:${SERIF};font-size:16px;line-height:1.6;color:${BRAND.text}${extra}">${inner}</p>`;

  const rows = blocks.map((b) => {
    if (b.p != null) return P(String(b.p).split('\n').map((l) => linkify(l)).join('<br>'));
    if (b.quote != null) return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px"><tr><td class="m-quote" style="border-left:3px solid ${BRAND.gold};padding:4px 0 4px 14px;font-family:${SERIF};font-size:16px;line-height:1.6;color:${BRAND.text}">${String(b.quote).split('\n').map((l) => linkify(l)).join('<br>')}</td></tr></table>`;
    if (b.code != null) return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px"><tr><td class="m-code" bgcolor="${BRAND.paper}" style="background:${BRAND.paper};border:1px solid ${BRAND.line};border-radius:8px;padding:14px 22px;font-family:${SANS};font-size:30px;font-weight:bold;letter-spacing:6px;color:${BRAND.text}">${esc(b.code)}</td></tr></table>`;
    if (b.button) return `<div style="margin:4px 0 20px">${emailButton(b.button.href, b.button.label)}</div>`;
    if (b.small != null) return `<p class="m-muted" style="margin:0 0 16px;font-family:${SANS};font-size:13px;line-height:1.5;color:${BRAND.muted}">${linkify(String(b.small))}</p>`;
    if (b.cards) {
      const items = (b.cards.items ?? []).slice(0, 6);
      if (!items.length) return '';
      return (b.cards.heading ? `<p class="m-label" style="margin:8px 0 12px;font-family:${SANS};font-size:12px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:${BRAND.goldInk}">${esc(b.cards.heading)}</p>` : '')
        + items.map((c) => cardHtml(c, w, locale)).join('');
    }
    return '';
  });

  const noLinks = input.noLinks === true;
  const footerHtml = [
    footer.note ? esc(footer.note) : esc(unsubscribeUrl ? '' : w.whyRequired),
    unsubscribeUrl && !noLinks ? `<a href="${esc(unsubscribeUrl)}" class="m-muted" style="color:${BRAND.muted}">${esc(w.unsubscribe)}</a>` : '',
    noLinks ? '' : `<a href="${esc(settingsUrl)}" class="m-muted" style="color:${BRAND.muted}">${esc(w.settings)}</a>`,
  ].filter(Boolean).join(' · ');

  const preheader = String(input.preheader ?? '').trim();
  const html = [
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`,
    '<meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">',
    `<title>${esc(heading || subject)}</title>`,
    '<style>',
    ':root{color-scheme:light dark;supported-color-schemes:light dark}',
    '@media (max-width:480px){.px{padding-left:20px!important;padding-right:20px!important}.card-pad{padding:14px 16px 18px!important}.m-h1{font-size:23px!important}}',
    `@media (prefers-color-scheme:dark){body,.m-paper{background:${BRAND.darkPaper}!important}.m-main,.m-card{background:${BRAND.darkCard}!important;border-color:${BRAND.darkLine}!important}`
      + `.m-text,.m-quote,.m-h1{color:${BRAND.darkText}!important}.m-muted{color:${BRAND.darkMuted}!important}.m-link,.m-label{color:${BRAND.gold}!important}`
      + `.m-code{background:${BRAND.darkPaper}!important;color:${BRAND.darkText}!important;border-color:${BRAND.darkLine}!important}.m-rule{border-color:${BRAND.darkLine}!important}`
      + `.m-btn{background:${BRAND.gold}!important}.m-btn-a{color:${BRAND.ink}!important}}`,
    '</style>',
    `</head><body class="m-paper" style="margin:0;padding:0;background:${BRAND.paper}">`,
    preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>` : '',
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="m-paper" bgcolor="${BRAND.paper}" style="background:${BRAND.paper}"><tr><td align="center" style="padding:24px 12px">`,
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="m-main" bgcolor="${BRAND.card}" style="width:100%;max-width:600px;background:${BRAND.card};border-radius:10px;border-collapse:separate;overflow:hidden">`,
    // The logo band: near-black in light and dark mode alike, with the gold rule under it.
    `<tr><td class="px" bgcolor="${BRAND.ink}" style="background:${BRAND.ink};padding:22px 32px;border-bottom:3px solid ${BRAND.gold}">`,
    (noLinks ? '' : `<a href="${esc(site)}" style="text-decoration:none">`) + `<img src="${esc(logo)}" width="160" height="54" alt="${esc(w.logoAlt)}" style="display:block;border:0;width:160px;height:auto;color:${BRAND.gold};font-family:${SERIF};font-size:22px;font-weight:bold;line-height:1.2"/>` + (noLinks ? '' : '</a>'),
    '</td></tr>',
    input.isTest && input.testNote ? `<tr><td class="px" style="padding:16px 32px 0;font-family:${SANS};font-size:13px;color:${BRAND.goldInk}">${esc(input.testNote)}</td></tr>` : '',
    `<tr><td class="px" style="padding:28px 32px 8px">`,
    heading ? `<h1 class="m-h1" style="margin:0 0 20px;font-family:${SERIF};font-size:26px;line-height:1.25;font-weight:bold;color:${BRAND.text}">${esc(heading)}</h1>` : '',
    ...rows,
    input.signOff ? P(esc(input.signOff).replace(/\n/g, '<br>')) : '',
    '</td></tr>',
    `<tr><td class="px" style="padding:8px 32px 28px"><p class="m-muted m-rule" style="margin:0;padding-top:16px;border-top:1px solid ${BRAND.line};font-family:${SANS};font-size:12px;line-height:1.6;color:${BRAND.muted}">${footerHtml}</p></td></tr>`,
    '</table></td></tr></table></body></html>',
  ].join('');

  const textBlocks = blocks.map((b) => {
    if (b.p != null) return String(b.p);
    if (b.quote != null) return String(b.quote).split('\n').map((l) => `> ${l}`).join('\n');
    if (b.code != null) return String(b.code);
    if (b.button) return isHttps(b.button.href) ? `${b.button.label}: ${b.button.href}` : '';
    if (b.small != null) return String(b.small);
    if (b.cards) {
      const items = (b.cards.items ?? []).slice(0, 6);
      return items.length ? [b.cards.heading ?? '', ...items.map((c) => cardText(c, w, locale))].filter(Boolean).join('\n\n') : '';
    }
    return '';
  }).filter(Boolean);
  const text = [
    input.isTest && input.testNote ? input.testNote : '',
    heading && heading !== subject ? heading : '',
    ...textBlocks,
    input.signOff ?? '',
    '--',
    footer.note ?? (unsubscribeUrl ? '' : w.whyRequired),
    unsubscribeUrl && !noLinks ? `${w.textUnsubscribe} ${unsubscribeUrl}` : '',
    noLinks ? '' : `${w.textSettings} ${settingsUrl}`,
  ].filter(Boolean).join('\n\n');
  return { subject, html, text };
}

/** Whether the branded layout is on (email_template_v2). It starts off: a missing row reads as off. */
export async function emailTemplateV2On(env) {
  try {
    const row = await env.DB.prepare("select enabled from community_modules where id = 'email_template_v2'").first();
    return row?.enabled === 1;
  } catch { return false; }
}
