/**
 * The branded email layout (email_template_v2; owner's request Dec 14, 2026, reworked the same day to the site's own
 * look: "welcoming and inviting, kind and loving"). One layout for every email the site sends: the weekly summary,
 * guide notes, Lab and membership emails, team alerts, invites, the sign-in code and the newsletter.
 *
 * - Dark everywhere, in the site's colours: the near-black ground, cards with a hairline, gold for accents and buttons.
 * - The full clapper logo, centred over a soft gold glow, with a small gold line under it; a Cormorant Garamond heading
 *   with one gold italic word (*like this* in the heading text); Inter for the words, with Georgia and the system sans
 *   as fallbacks.
 * - Event cards with a date tile, an "Online" tag and a gold "Save your seat" button; new members as chips with a
 *   "Come say hi" button; a featured Rough Cut.
 * - Every email ends with the sign-up email's signature area (EM-SIG-001, owner Dec 22, 2026; emailSignatureArea.js): the
 *   website confirmation's signature block and its dark footer, whose last line says why you got this and carries the
 *   email's own Change how often / Email settings / Unsubscribe links.
 * - Tables with the styles written on each element, 600px wide at most, so Gmail, Outlook and Apple Mail keep it and it
 *   fits a phone; color-scheme dark, so mail apps leave it as it is rather than inverting it; a plain-text version of
 *   everything alongside; alt text on every picture, and it reads without pictures.
 *
 * Nothing here is used while the switch is off; senders keep their current emails.
 */

// The site's colours (src/styles.css), written out because mail apps don't read the site's stylesheet. Every colour the
// layout uses comes from here, so a light version (an open question with the owner, Dec 14) is a second palette, not a rewrite.
export const BRAND = {
  ink: '#0b0b0d', card: '#121215', line: '#2a2a30', tile: '#1d1d21', text: '#f2f1ee', muted: '#b0b0b4',
  gold: '#fcc01a', onGold: '#0b0b0d', footer: '#08080a', glow: '#2a2416',
  // The red calendar tile on event dates (owner's screenshot, Dec 14).
  calTop: '#8f0b1f', calBody: '#c8102e', calEdge: '#f2f1ee', calText: '#ffffff',
};
import { signatureArea } from './emailSignatureArea.js';
import { withNewLanguages, phraseWithNewLanguages, NEW_LOCALES } from './words/index.js';
import { dirAttr, forScript, htmlLang } from './words/script.js';

const SANS = "Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const SERIF = "'Cormorant Garamond',Georgia,'Times New Roman',serif";

/**
 * The organisation's legal status, under its name in every community email's footer (owner, Dec 20, 2026), word for word as the
 * website's own footer says it. Static text, on whatever switch. Never "tax-deductible":
 * that is not true until the IRS decides. Every line but the English awaits a native speaker's review.
 */
export const ORG_NAME = 'Indie Film Collective';
export const NONPROFIT_LINE = Object.freeze(phraseWithNewLanguages({
  en: 'Incorporated nonprofit · Federal 501(c)(3) recognition pending',
  es: 'Organización sin fines de lucro constituida · Reconocimiento federal 501(c)(3) pendiente',
  fr: 'Association à but non lucratif constituée · Reconnaissance fédérale 501(c)(3) en attente',
  pt: 'Organização sem fins lucrativos constituída · Reconhecimento federal 501(c)(3) pendente',
}, 'extra.nonprofit'));
export const nonprofitLine = (lang) => NONPROFIT_LINE[langOf(lang)] ?? NONPROFIT_LINE.en;

/** The founder's sign-off, until the Super Admin changes it (email_settings). */
export const DEFAULT_SIGNATURE = Object.freeze({ name: 'Joseph Eulo', title: 'Founder, Indie Film Collective' });

/** The words the layout itself needs, in every language the emails are written in (the eleven of LANG-015 from words/). */
const WORDS = withNewLanguages({
  en: { logoAlt: 'Indie Film Collective', unsubscribe: 'Unsubscribe', settings: 'Email settings', howOften: 'Change how often', rsvp: 'Save your seat', read: 'Read and reply', view: 'Open', tz: 'ET', by: 'By',
    whyRequired: 'You get this email because of your account with the Indie Film Collective.', online: 'Online',
    kicker: 'From the Indie Film Collective', weekKicker: 'Your week in the Collective', digestHeading: (n) => (n ? `Hi ${n}, we saved you a *seat*` : 'We saved you a *seat*'),
    digestIntro: "We’re so glad you’re part of this. This week the Collective grew a little bigger, a few brave films found their first audience, and there are screenings where we’d love to see your face in the crowd.", comingUp: 'Coming *up*', newMembers: "Please welcome our *newest family*", community: 'Fresh from the *community*',
    sayHi: 'Come say hi', watch: "Watch and cheer them on", discover: 'See everything on Discover', newMember: 'New member',
    human: 'A community of independent filmmakers, making films together.', textUnsubscribe: 'Unsubscribe:', textSettings: 'Change how often:', belong: "Whatever you’re working on right now, big or small, you belong here.", membersNote: "A kind hello goes a long way. Drop them a note and make their first week feel like home.", thanks: "Thank you for making this a place where filmmakers lift each other up.",
    textSettingsRequired: 'Email settings:' },
  es: { logoAlt: 'Indie Film Collective', unsubscribe: 'Darte de baja', settings: 'Configuración de correo', howOften: 'Cambiar la frecuencia', rsvp: 'Reserva tu lugar', read: 'Leer y responder', view: 'Abrir', tz: 'ET', by: 'Por',
    whyRequired: 'Recibes este correo por tu cuenta en el Indie Film Collective.', online: 'En línea',
    kicker: 'Del Indie Film Collective', weekKicker: 'Tu semana en el Collective', digestHeading: (n) => (n ? `Hola ${n}, te guardamos un *asiento*` : 'Te guardamos un *asiento*'),
    digestIntro: "Nos alegra mucho que seas parte de esto. Esta semana el Collective creció un poco más, algunas películas valientes encontraron a su primer público y hay proyecciones donde nos encantaría verte entre el público.", comingUp: '*Próximamente*', newMembers: "Démosle la bienvenida a nuestra *nueva familia*", community: 'Recién llegado de la *comunidad*',
    sayHi: 'Ven a saludar', watch: "Míralo y anímalos", discover: 'Ver todo en Descubrir', newMember: 'Nuevo miembro',
    human: 'Una comunidad de cineastas independientes que hacen películas juntos.', textUnsubscribe: 'Darte de baja:', textSettings: 'Cambiar la frecuencia:', belong: "Sea lo que sea en lo que estés trabajando ahora, grande o pequeño, este es tu lugar.", membersNote: "Un saludo amable ayuda mucho. Escríbeles una nota y haz que su primera semana se sienta como en casa.", thanks: "Gracias por hacer de esto un lugar donde los cineastas se apoyan unos a otros.",
    textSettingsRequired: 'Configuración de correo:' },
  fr: { logoAlt: 'Indie Film Collective', unsubscribe: 'Se désabonner', settings: 'Réglages des e-mails', howOften: 'Changer la fréquence', rsvp: 'Réserver ma place', read: 'Lire et répondre', view: 'Ouvrir', tz: 'ET', by: 'Par',
    whyRequired: 'Vous recevez cet e-mail en raison de votre compte à l’Indie Film Collective.', online: 'En ligne',
    kicker: 'De l’Indie Film Collective', weekKicker: 'Votre semaine au Collective', digestHeading: (n) => (n ? `Bonjour ${n}, on vous a gardé une *place*` : 'On vous a gardé une *place*'),
    digestIntro: "Nous sommes si heureux que vous en fassiez partie. Cette semaine, le Collective a encore grandi, quelques films courageux ont trouvé leur premier public, et il y a des projections où nous aimerions beaucoup vous voir dans la salle.", comingUp: 'À *venir*', newMembers: "Souhaitez la bienvenue à notre *nouvelle famille*", community: 'Tout frais de la *communauté*',
    sayHi: 'Venez dire bonjour', watch: "Regarder et les encourager", discover: 'Tout voir dans Découvrir', newMember: 'Nouveau membre',
    human: 'Une communauté de cinéastes indépendants qui font des films ensemble.', textUnsubscribe: 'Se désabonner :', textSettings: 'Changer la fréquence :', belong: "Quel que soit votre projet en ce moment, grand ou petit, vous avez votre place ici.", membersNote: "Un mot gentil compte beaucoup. Écrivez-leur et faites que leur première semaine ressemble à un retour à la maison.", thanks: "Merci de faire de ce lieu un endroit où les cinéastes se soutiennent les uns les autres.",
    textSettingsRequired: 'Réglages des e-mails :' },
  pt: { logoAlt: 'Indie Film Collective', unsubscribe: 'Cancelar inscrição', settings: 'Configurações de e-mail', howOften: 'Mudar a frequência', rsvp: 'Garanta seu lugar', read: 'Ler e responder', view: 'Abrir', tz: 'ET', by: 'Por',
    whyRequired: 'Você recebe este e-mail por causa da sua conta no Indie Film Collective.', online: 'On-line',
    kicker: 'Do Indie Film Collective', weekKicker: 'Sua semana no Collective', digestHeading: (n) => (n ? `Oi ${n}, guardamos um *lugar* para você` : 'Guardamos um *lugar* para você'),
    digestIntro: "Ficamos muito felizes por você fazer parte disto. Esta semana o Collective cresceu um pouco mais, alguns filmes corajosos encontraram seu primeiro público e há sessões onde adoraríamos ver você na plateia.", comingUp: 'Em *breve*', newMembers: "Deem as boas-vindas à nossa *nova família*", community: 'Fresquinho da *comunidade*',
    sayHi: 'Venha dizer oi', watch: "Assista e torça por eles", discover: 'Ver tudo em Descobrir', newMember: 'Novo membro',
    human: 'Uma comunidade de cineastas independentes fazendo filmes juntos.', textUnsubscribe: 'Cancelar inscrição:', textSettings: 'Mudar a frequência:', belong: "Seja no que for que você esteja trabalhando agora, grande ou pequeno, aqui é o seu lugar.", membersNote: "Um oi gentil faz muita diferença. Mande um recado e faça a primeira semana deles parecer um lar.", thanks: "Obrigado por fazer deste um lugar onde cineastas se apoiam.",
    textSettingsRequired: 'Configurações de e-mail:' },
}, 'layout');
const LOCALE = { en: 'en-US', es: 'es-ES', fr: 'fr-FR', pt: 'pt-BR', ...NEW_LOCALES };
/** Locales whose hour alone ("7 PM", "19 h") stands for a full hour; the others always say the minutes ("19:00"). */
const HOUR_ALONE = ['en-US', 'es-ES', 'fr-FR', 'pt-BR'];
const langOf = (lang) => (WORDS[lang] ? lang : 'en');
export const layoutWords = (lang) => WORDS[langOf(lang)];

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** Drops trailing slashes with a plain loop (a /\/+$/ regex is slow on long runs of slashes: CodeQL js/polynomial-redos). */
export const trimSlash = (u) => {
  const s = String(u ?? '');
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 47) end -= 1;
  return s.slice(0, end);
};
const isHttps = (u) => /^https:\/\/[^\s"'<>]+$/.test(String(u ?? ''));
/** A full stop, comma or bracket right after an address belongs to the sentence; split off with a loop, not a regex. */
function splitTrailing(s) {
  let end = s.length;
  while (end > 0 && '.,;:!?)'.includes(s[end - 1])) end -= 1;
  return [s.slice(0, end), s.slice(end)];
}

/**
 * A title fit for an email: formatting marks and stray brackets removed, spaces collapsed, at most 90 characters.
 * Only tidies how a title looks; what it says is the event's own (Engineer 6 fixed event titles at their source, #72).
 */
export function cleanTitle(title, max = 90) {
  const t = String(title ?? '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_#>`~|]+/g, '')
    .replace(/[​-‏‪-‮⁦-⁩]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ ([:,.;!?])/g, '$1')
    .trim();
  const chars = [...t];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : t;
}

/** Heading text with *one word* set in gold italic; everything else escaped. */
function goldWords(text) {
  return String(text ?? '').split(/(\*[^*\n]{1,60}\*)/g).map((p) => (/^\*[^*]+\*$/.test(p)
    ? `<em style="font-style:italic;color:${BRAND.gold}">${esc(p.slice(1, -1))}</em>` : esc(p))).join('');
}
/** The same heading as plain text (the asterisks dropped). */
const plainWords = (text) => String(text ?? '').replace(/\*([^*\n]{1,60})\*/g, '$1');

/** Escaped text with https addresses turned into gold links. */
function linkify(line) {
  return String(line).split(/(https:\/\/[^\s<>"']+)/g).map((p, i) => {
    if (i % 2 === 0) return esc(p);
    const [url, tail] = splitTrailing(p);
    return `<a href="${esc(url)}" style="color:${BRAND.gold};text-decoration:underline">${esc(url)}</a>${esc(tail)}`;
  }).join('');
}

/** A button that looks like one in every mail app, Outlook too: solid gold, or a gold outline (ghost). */
export function emailButton(href, label, { ghost = false } = {}) {
  if (!isHttps(href)) return '';
  const cell = ghost
    ? `style="border:1px solid ${BRAND.gold};border-radius:2px"`
    : `bgcolor="${BRAND.gold}" style="background:${BRAND.gold};border-radius:2px"`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td ${cell}>`
    + `<a href="${esc(href)}" style="display:inline-block;padding:12px 22px;font-family:${SANS};font-size:15px;font-weight:600;color:${ghost ? BRAND.gold : BRAND.onGold};text-decoration:none">${esc(label)}</a>`
    + '</td></tr></table>';
}

function dateTile(iso, locale) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const at = (o) => d.toLocaleString(locale, { timeZone: 'America/New_York', ...o });
  return {
    // Only a single dot at the end goes ("nov."): Thai writes "พ.ย.". The day and year are figures alone ("20", not "20日").
    month: at({ month: 'short' }).toUpperCase().replace(/^([^.]*)\.$/, '$1'),
    day: at({ day: 'numeric' }).replace(/\D/g, ''),
    weekday: at({ weekday: 'short' }),
    year: at({ year: 'numeric' }).replace(/\D/g, ''),
    // "7 PM", or "6:30 PM" when the minutes aren't zero.
    time: at(HOUR_ALONE.includes(locale) && Number(at({ minute: 'numeric' })) === 0 ? { hour: 'numeric' } : { hour: 'numeric', minute: '2-digit' }),
    when: at({ weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
  };
}

const H2 = (text) => `<h2 style="margin:28px 0 14px;font-family:${SERIF};font-size:28px;line-height:1.2;font-weight:600;color:${BRAND.gold}">${goldWords(text)}</h2>`;
/** One line of a list: its first sentence stands out when there is more after it, as in the sign-up email's steps. */
const listLine = (t) => { const m = /^(.{2,60}?[.!?])\s+(\S.*)$/.exec(t); return m ? `<b style="color:${BRAND.text}">${linkify(m[1])}</b> ${linkify(m[2])}` : linkify(t); };
/** The sign-up email's gold numbers (steps) and gold bullets. */
const listHtml = (items, numbered) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 10px">${items.map((t, i) => `<tr><td width="${numbered ? 40 : 24}" valign="top" style="padding:0 0 ${numbered ? 14 : 10}px;color:${BRAND.gold};font-family:${SANS};font-size:${numbered ? 14 : 22}px;line-height:27px">${numbered
  ? `<table role="presentation" width="28" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.gold}" style="background:${BRAND.gold};border-radius:14px"><tr><td align="center" style="font-family:${SANS};font-size:14px;font-weight:700;line-height:28px;color:#0b0b0d">${i + 1}</td></tr></table>`
  : '&bull;'}</td><td valign="top" style="padding:0 0 ${numbered ? 14 : 10}px;font-family:${SANS};font-size:17px;line-height:1.6;color:${BRAND.text}">${listLine(t)}</td></tr>`).join('')}</table>`;
const box = (inner, pad = '18px 20px') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.card}" style="background:${BRAND.card};border:1px solid ${BRAND.line};border-radius:2px;border-collapse:separate;margin:0 0 14px"><tr><td class="card-pad" style="padding:${pad}">${inner}</td></tr></table>`;
const space = (px) => `<div style="height:${px}px;line-height:${px}px;font-size:0">&nbsp;</div>`;

/** One event or post card: { kind: 'event' | 'post', title, date, where?, online?, by?, summary?, href, button? }. */
function cardHtml(c, w, locale) {
  const title = esc(cleanTitle(c.title, c.kind === 'post' ? 140 : 90));
  const href = isHttps(c.href) ? c.href : null;
  const linked = (inner) => (href ? `<a href="${esc(href)}" style="color:${BRAND.text};text-decoration:none">${inner}</a>` : inner);
  const summary = c.summary ? `<p style="margin:6px 0 0;font-family:${SANS};font-size:15px;line-height:1.55;color:${BRAND.muted}">${esc(c.summary)}</p>` : '';
  const action = href ? `${space(14)}${emailButton(href, c.button ?? (c.kind === 'event' ? w.rsvp : w.read), { ghost: c.kind !== 'event' })}` : '';
  if (c.kind === 'event') {
    const tile = dateTile(c.date, locale);
    const where = c.where ? cleanTitle(c.where, 80) : '';
    const tag = c.online ? ` <span style="display:inline-block;padding:1px 8px;border:1px solid ${BRAND.gold};font-family:${SANS};font-size:13px;font-weight:400;color:${BRAND.gold};vertical-align:middle">${esc(w.online)}</span>` : '';
    // The red calendar tile (owner's screenshot): a dark band with the month, the day big on red, the year under it,
    // a white edge and a soft shadow; the weekday and time under the tile. Tables, so every mail app keeps it.
    const cal = tile ? `<table role="presentation" width="72" cellpadding="0" cellspacing="0" border="0" align="center" bgcolor="${BRAND.calBody}" style="width:72px;margin:0 auto;background:${BRAND.calBody};border:2px solid ${BRAND.calEdge};border-radius:8px;border-collapse:separate;overflow:hidden;box-shadow:0 2px 6px rgba(0,0,0,.45)">`
      + `<tr><td align="center" bgcolor="${BRAND.calTop}" style="background:${BRAND.calTop};border-radius:6px 6px 0 0;padding:3px 0;font-family:${SANS};font-size:13px;font-weight:700;line-height:1.3;letter-spacing:.06em;text-transform:uppercase;color:${BRAND.calText}">${esc(tile.month)}</td></tr>`
      + `<tr><td align="center" style="padding:5px 0 1px;font-family:${SANS};font-size:34px;font-weight:700;line-height:1;color:${BRAND.calText}">${esc(tile.day)}</td></tr>`
      + `<tr><td align="center" style="padding:0 0 5px;font-family:${SANS};font-size:11px;font-weight:600;line-height:1.3;color:${BRAND.calText}">${esc(tile.year)}</td></tr></table>`
      + `<p style="margin:8px 0 0;font-family:${SANS};font-size:13px;font-weight:500;line-height:1.3;color:${BRAND.muted}">${esc(tile.weekday)} · ${esc(tile.time)}</p>` : '';
    const meta = [where, c.summary ? cleanTitle(c.summary, 160) : ''].filter(Boolean).join(' · ');
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.card}" style="background:${BRAND.card};border:1px solid ${BRAND.line};border-radius:2px;border-collapse:separate;margin:0 0 14px"><tr>`
      + (tile ? `<td class="cal-col" width="120" align="center" valign="middle" bgcolor="${BRAND.tile}" style="width:120px;background:${BRAND.tile};padding:16px 8px">${cal}</td>` : '')
      + `<td class="card-pad" valign="middle" style="padding:16px 18px"><p style="margin:0 0 4px;font-family:${SANS};font-size:17px;font-weight:600;line-height:1.3;color:${BRAND.text}">${linked(title)}${tag}</p>`
      + (meta ? `<p style="margin:0 0 12px;font-family:${SANS};font-size:14px;line-height:1.5;color:${BRAND.muted}">${esc(meta)}</p>` : '')
      + (href ? emailButton(href, c.button ?? w.rsvp) : '') + '</td></tr></table>';
  }
  const meta = c.by ? `<p style="margin:4px 0 0;font-family:${SANS};font-size:13px;line-height:1.4;color:${BRAND.muted}">${esc(`${w.by} ${cleanTitle(c.by, 60)}`)}</p>` : '';
  return box(`<p style="margin:0;font-family:${SANS};font-size:16px;line-height:1.55;color:${BRAND.text}">${linked(title)}</p>${meta}${summary}${action}`);
}

function cardText(c, w, locale) {
  const tile = c.kind === 'event' ? dateTile(c.date, locale) : null;
  const meta = c.kind === 'event'
    ? [c.online ? w.online : '', tile ? `${tile.when} ${w.tz}` : '', c.where ? cleanTitle(c.where, 80) : ''].filter(Boolean).join(' · ')
    : (c.by ? `${w.by} ${cleanTitle(c.by, 60)}` : '');
  return [`- ${cleanTitle(c.title, c.kind === 'post' ? 140 : 90)}`, meta ? `  ${meta}` : '', c.summary ? `  ${c.summary}` : '', isHttps(c.href) ? `  ${c.button ?? (c.kind === 'event' ? w.rsvp : w.read)}: ${c.href}` : '']
    .filter(Boolean).join('\n');
}

const initialsOf = (name) => [...String(name ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => [...p][0] ?? '')].join('').toUpperCase() || '·';
/** A gold circle with someone's initials (a photo when it's an https picture). */
function circle(name, photo, size = 44) {
  if (isHttps(photo)) return `<img src="${esc(photo)}" width="${size}" height="${size}" alt="${esc(name)}" style="display:block;width:${size}px;height:${size}px;border-radius:50%;border:0"/>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" valign="middle" width="${size}" height="${size}" bgcolor="${BRAND.gold}" style="width:${size}px;height:${size}px;background:${BRAND.gold};border-radius:50%;font-family:${SANS};font-size:${Math.round(size * 0.36)}px;font-weight:600;color:${BRAND.onGold}">${esc(initialsOf(name))}</td></tr></table>`;
}

/** New members as chips: { name, role?, chapter?, photo?, href? }, then one "Come say hi" button. */
function membersHtml(m, w) {
  const items = (m.items ?? []).slice(0, 6);
  if (!items.length) return '';
  const chips = items.map((p) => {
    const line = [p.role, p.chapter].filter(Boolean).map((x) => cleanTitle(x, 40)).join(' · ') || w.newMember;
    const name = esc(cleanTitle(p.name, 60));
    return `<tr><td style="padding:0 0 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.card}" style="background:${BRAND.card};border:1px solid ${BRAND.line};border-radius:2px;border-collapse:separate"><tr>`
      + `<td width="44" style="width:44px;padding:10px 12px">${circle(p.name, p.photo)}</td>`
      + `<td style="padding:10px 12px 10px 0"><p style="margin:0;font-family:${SANS};font-size:15px;font-weight:600;color:${BRAND.text}">${isHttps(p.href) ? `<a href="${esc(p.href)}" style="color:${BRAND.text};text-decoration:none">${name}</a>` : name}</p>`
      + `<p style="margin:2px 0 0;font-family:${SANS};font-size:13px;color:${BRAND.muted}">${esc(line)}</p></td></tr></table></td></tr>`;
  }).join('');
  return (m.heading ? H2(m.heading) : '')
    + (m.note ? `<p style="margin:-6px 0 14px;font-family:${SANS};font-size:14px;line-height:1.5;color:${BRAND.muted}">${esc(m.note)}</p>` : '')
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${chips}</table>`
    + (m.button && isHttps(m.button.href) ? `${space(4)}${emailButton(m.button.href, m.button.label, { ghost: true })}` : '');
}

/** A featured Rough Cut: { heading?, title, by?, summary?, image?, href, button }. */
function featureHtml(f, w) {
  const href = isHttps(f.href) ? f.href : null;
  const title = esc(cleanTitle(f.title, 90));
  const picture = isHttps(f.image)
    ? `${href ? `<a href="${esc(href)}">` : ''}<img src="${esc(f.image)}" width="536" alt="${title}" style="display:block;width:100%;max-width:536px;height:auto;border:0;margin:0 0 14px"/>${href ? '</a>' : ''}`
    : '';
  const by = f.by ? `<p style="margin:4px 0 0;font-family:${SANS};font-size:13px;color:${BRAND.muted}">${esc(`${w.by} ${cleanTitle(f.by, 60)}`)}</p>` : '';
  const summary = f.summary ? `<p style="margin:8px 0 0;font-family:${SANS};font-size:15px;line-height:1.55;color:${BRAND.muted}">${esc(cleanTitle(f.summary, 200))}</p>` : '';
  return (f.heading ? H2(f.heading) : '')
    + box(`${picture}<p style="margin:0;font-family:${SERIF};font-size:24px;line-height:1.2;font-weight:600;color:${BRAND.text}">${title}</p>${by}${summary}`
      + (href ? `${space(14)}${emailButton(href, f.button ?? w.watch)}` : ''));
}

/**
 * The whole email.
 * input: {
 *   lang, siteUrl, logoUrl?, hero? ({ url, alt }: a picture the width of the email, in place of the logo), subject, kicker?, heading? (with *one gold word*), preheader?,
 *   blocks: [{ p } | { quote } | { code } | { button: { href, label, ghost? } } | { small } | { h2 }
 *            | { cards: { heading?, items } } | { members: { heading?, items, button? } } | { feature: {...} }],
 *   signature?: { closing?, name, title, photo? },  // thanks: the digest's line; closing: none unless given
 *   signOff?,                                       // a plain sign-off instead (a guide signs as itself)
 *   footer: { note?, unsubscribeUrl?, settingsUrl? }, isTest?, testNote?,
 *   noLinks?,                                       // the sign-in code: no links at all
 *   area?,                                          // signatureAreaOptions(env): phone, WhatsApp, contact card, address
 * }
 * Every email then ends with the shared signature area (emailSignatureArea.js), whatever it was given.
 * Answers { subject, html, text }.
 */
export function brandedEmail(input) {
  const w = layoutWords(input.lang);
  const lang = langOf(input.lang);
  const locale = LOCALE[lang];
  const site = trimSlash(input.siteUrl || 'https://community.theindiefilmcollective.org');
  const logo = isHttps(input.logoUrl) ? input.logoUrl : `${site}/email/ifc-logo-hero.png`;
  const subject = String(input.subject ?? '').replace(/[\r\n]+/g, ' ').trim();
  const heading = input.heading === undefined ? subject : String(input.heading ?? '').trim();
  const kicker = String(input.kicker ?? w.kicker).trim();
  const blocks = input.blocks ?? [];
  const footer = input.footer ?? {};
  const noLinks = input.noLinks === true;
  const settingsUrl = isHttps(footer.settingsUrl) ? footer.settingsUrl : `${site}/settings`;
  const unsubscribeUrl = isHttps(footer.unsubscribeUrl) ? footer.unsubscribeUrl : null;
  const P = (inner) => `<p style="margin:0 0 16px;font-family:${SANS};font-size:17px;line-height:1.6;color:${BRAND.text}">${inner}</p>`;

  const rows = blocks.map((b) => {
    if (b.p != null) return P(String(b.p).split('\n').map((l) => linkify(l)).join('<br>'));
    if (b.gold != null) return P(String(b.gold).split('\n').map((l) => linkify(l).replace(/\*([^*]+)\*/g, `<b style="color:${BRAND.gold}">$1</b>`)).join('<br>'));
    if (b.steps) return listHtml(b.steps, true);
    if (b.bullets) return listHtml(b.bullets, false);
    if (b.h2 != null) return H2(b.h2);
    if (b.quote != null) return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px"><tr><td style="border-left:3px solid ${BRAND.gold};padding:4px 0 4px 14px;font-family:${SERIF};font-size:19px;font-style:italic;line-height:1.5;color:${BRAND.text}">${String(b.quote).split('\n').map((l) => linkify(l)).join('<br>')}</td></tr></table>`;
    if (b.code != null) return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px"><tr><td bgcolor="${BRAND.tile}" style="background:${BRAND.tile};border:1px solid ${BRAND.gold};border-radius:2px;padding:16px 26px;font-family:${SANS};font-size:32px;font-weight:600;letter-spacing:8px;color:${BRAND.gold}">${esc(b.code)}</td></tr></table>`;
    if (b.button) return `<div style="margin:6px 0 22px">${emailButton(b.button.href, b.button.label, { ghost: b.button.ghost })}</div>`;
    if (b.small != null) return `<p style="margin:0 0 16px;font-family:${SANS};font-size:13px;line-height:1.55;color:${BRAND.muted}">${linkify(String(b.small))}</p>`;
    if (b.cards) {
      const items = (b.cards.items ?? []).slice(0, 6);
      if (!items.length) return '';
      return (b.cards.heading ? H2(b.cards.heading) : '') + items.map((c) => cardHtml(c, w, locale)).join('');
    }
    if (b.members) return membersHtml(b.members, w);
    if (b.feature) return featureHtml(b.feature, w);
    return '';
  });

  const sig = input.signature && String(input.signature.name ?? '').trim() ? input.signature : null;
  // The one sign-off is "With Kindness," in the signature area (EM-SIG-002); an email may still pass its own closing. Who signs is the shared signature block under them (EM-SIG-001), not a name in a circle.
  const closingHtml = sig
    ? (sig.thanks ? `<p style="margin:28px 0 0;padding-top:24px;border-top:1px solid ${BRAND.line};font-family:${SANS};font-size:17px;line-height:1.6;color:${BRAND.text}">${esc(sig.thanks)}</p>` : '')
      + (sig.closing ? `<p style="margin:${sig.thanks ? '10px' : '28px'} 0 0;font-family:${SERIF};font-size:24px;font-style:italic;font-weight:600;color:${BRAND.gold}">${esc(sig.closing)}</p>` : '')
    : (input.signOff ? `<p style="margin:24px 0 0;font-family:${SANS};font-size:17px;line-height:1.6;color:${BRAND.text}">${esc(input.signOff).replace(/\n/g, '<br>')}</p>` : '');

  const why = footer.note ? footer.note : w.whyRequired;
  const area = signatureArea({ ...(input.area ?? {}), lang, noLinks, reason: why,
    links: [{ href: settingsUrl, label: unsubscribeUrl ? w.howOften : w.settings }, ...(unsubscribeUrl ? [{ href: unsubscribeUrl, label: w.unsubscribe }] : [])] });

  const preheader = String(input.preheader ?? '').trim();
  const html = [
    `<!doctype html><html lang="${htmlLang(lang)}"${dirAttr(lang)}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`,
    '<meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">',
    `<title>${esc(plainWords(heading) || subject)}</title>`,
    '<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,600;1,600&amp;family=Inter:wght@400;600&amp;family=Montserrat:wght@600;700&amp;display=swap" rel="stylesheet">',
    '<style>',
    ':root{color-scheme:dark;supported-color-schemes:dark}',
    `body{margin:0;padding:0;background:${BRAND.ink}}`,
    area.css,
    `@media (max-width:480px){.px{padding-left:20px!important;padding-right:20px!important}.card-pad{padding:14px 16px 16px!important}.m-h1{font-size:32px!important}.cal-col{width:92px!important;padding:14px 6px!important}${area.mediaCss}${area.footerMediaCss}}`,
    '</style>',
    `</head><body style="margin:0;padding:0;background:${BRAND.ink}">`,
    preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>` : '',
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.ink}" style="background:${BRAND.ink}"><tr><td align="center" style="padding:0 0 24px">`,
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.ink}" style="width:100%;max-width:600px;background:${BRAND.ink}">`,
    // The header: the full clapper logo over a soft gold glow, a small gold line, then the heading.
    ...(input.hero ? [`<tr><td align="center" bgcolor="#0b0b0d" style="padding:0 0 8px;background:#0b0b0d"><img src="${esc(input.hero.url)}" width="600" alt="${esc(input.hero.alt)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;color:${BRAND.gold};font-family:${SERIF};font-size:22px"/>`] : [
    `<tr><td class="px" align="center" bgcolor="${BRAND.ink}" style="padding:40px 32px 8px;background-color:${BRAND.ink};background-image:radial-gradient(ellipse at 50% 30%,${BRAND.glow} 0%,${BRAND.ink} 70%)">`,
    (noLinks ? '' : `<a href="${esc(site)}" style="text-decoration:none">`)
      + `<img src="${esc(logo)}" width="150" alt="${esc(w.logoAlt)}" style="display:block;margin:0 auto;border:0;width:150px;height:auto;color:${BRAND.gold};font-family:${SERIF};font-size:26px;font-weight:600;line-height:1.2"/>`
      + (noLinks ? '' : '</a>')]),
    kicker ? `<p style="margin:18px 0 0;font-family:${SANS};font-size:12px;font-weight:600;letter-spacing:2px;text-transform:uppercase;color:${BRAND.gold}">${esc(kicker)}</p>` : '',
    '</td></tr>',
    input.isTest && input.testNote ? `<tr><td class="px" style="padding:12px 32px 0;font-family:${SANS};font-size:13px;color:${BRAND.gold}">${esc(input.testNote)}</td></tr>` : '',
    `<tr><td class="px" style="padding:18px 32px 36px">`,
    heading ? `<h1 class="m-h1" style="margin:0 0 22px;font-family:${SERIF};font-size:42px;line-height:1.12;font-weight:600;color:${BRAND.text}">${goldWords(heading)}</h1>` : '',
    ...rows,
    closingHtml,
    area.signatureHtml,
    '</td></tr>',
    // The footer is the shared one: Follow the collective, the company, the nonprofit line, the address, then why you got
    // this with the email's own links.
    area.footerHtml,
    '</table></td></tr></table></body></html>',
  ].join('');

  const textBlocks = blocks.map((b) => {
    if (b.p != null) return String(b.p);
    if (b.gold != null) return String(b.gold).replace(/\*([^*]+)\*/g, '$1');
    if (b.steps) return b.steps.map((t, i) => `${i + 1}. ${t}`).join('\n');
    if (b.bullets) return b.bullets.map((t) => `• ${t}`).join('\n');
    if (b.h2 != null) return plainWords(b.h2);
    if (b.quote != null) return String(b.quote).split('\n').map((l) => `> ${l}`).join('\n');
    if (b.code != null) return String(b.code);
    if (b.button) return isHttps(b.button.href) ? `${b.button.label}: ${b.button.href}` : '';
    if (b.small != null) return String(b.small);
    if (b.cards) {
      const items = (b.cards.items ?? []).slice(0, 6);
      return items.length ? [plainWords(b.cards.heading ?? ''), ...items.map((c) => cardText(c, w, locale))].filter(Boolean).join('\n\n') : '';
    }
    if (b.members) {
      const items = (b.members.items ?? []).slice(0, 6);
      if (!items.length) return '';
      return [plainWords(b.members.heading ?? ''), b.members.note ?? '', ...items.map((p) => `- ${cleanTitle(p.name, 60)}${[p.role, p.chapter].filter(Boolean).length ? ` (${[p.role, p.chapter].filter(Boolean).join(' · ')})` : ''}${isHttps(p.href) ? `: ${p.href}` : ''}`),
        b.members.button && isHttps(b.members.button.href) ? `${b.members.button.label}: ${b.members.button.href}` : ''].filter(Boolean).join('\n');
    }
    if (b.feature) {
      const f = b.feature;
      return [plainWords(f.heading ?? ''), cleanTitle(f.title, 90), f.by ? `${w.by} ${f.by}` : '', f.summary ?? '', isHttps(f.href) ? `${f.button ?? w.watch}: ${f.href}` : ''].filter(Boolean).join('\n');
    }
    return '';
  }).filter(Boolean);
  const text = [
    input.isTest && input.testNote ? input.testNote : '',
    heading && plainWords(heading) !== subject ? plainWords(heading) : '',
    ...textBlocks,
    sig ? [sig.thanks, sig.closing].filter(Boolean).join('\n\n') : (input.signOff ?? ''),
    area.signatureText,
    area.footerText,
  ].filter(Boolean).join('\n\n');
  return { subject, html: forScript(html, lang, [area.signatureHtml, area.footerHtml]), text };
}

/** Whether the branded layout is on (email_template_v2). It starts off: a missing row reads as off. */
export async function emailTemplateV2On(env) {
  try {
    const row = await env.DB.prepare("select enabled from community_modules where id = 'email_template_v2'").first();
    return row?.enabled === 1;
  } catch { return false; }
}

/** The founder's sign-off from email_settings (migration 0045), or the default when there's no row or table yet. */
export async function emailSignature(env) {
  try {
    const row = await env.DB.prepare('select signoff_name, signoff_title from email_settings where id = 1').first();
    const name = String(row?.signoff_name ?? '').trim();
    return name ? { name, title: String(row.signoff_title ?? '').trim() } : { ...DEFAULT_SIGNATURE };
  } catch { return { ...DEFAULT_SIGNATURE }; }
}
