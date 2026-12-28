/**
 * The community newsletter through Brevo (Services builder, Joey 2026-11-16). Resend keeps the site's own emails;
 * Brevo only sends the newsletter the Super Admin writes in Admin, Newsletter, at most the daily cap each day
 * (public.newsletter_claim_batch decides how many). Plain TypeScript with no imports, checked by brevo.test.ts.
 *
 * The newsletter is written as plain text: blank lines make paragraphs, single line breaks stay, and https web
 * addresses become links. Everything else is escaped, so no HTML from the text reaches the email.
 * Keys (Admin, API keys, Brevo): BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME. Never in the code.
 */

export const BREVO_KEY_NAMES = ['BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME'] as const;
export const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

export interface BrevoConfig { apiKey: string; senderEmail: string; senderName: string }

export function readBrevoConfig(env: (name: string) => string | undefined): BrevoConfig | null {
  const apiKey = env('BREVO_API_KEY')?.trim();
  const senderEmail = env('BREVO_SENDER_EMAIL')?.trim();
  const senderName = env('BREVO_SENDER_NAME')?.trim() || 'Indie Film Collective';
  return apiKey && senderEmail ? { apiKey, senderEmail, senderName } : null;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// The site's colours, written out because mail apps don't read the site's stylesheet.
const INK = '#14120f';
const GOLD = '#fcc01a'; // the logo's yellow (Nov 26), the app's --color-gold
const RED = '#c62f2a';
const PAPER = '#f2efe8';
const TEXT = '#1d1b18';
const MUTED = '#6b665c';
const LINE = '#e6e1d6';
const SANS = 'Arial,Helvetica,sans-serif';
const SERIF = "Georgia,'Times New Roman',serif";

/** Escaped text with https addresses turned into links (the address is escaped too). */
function linkify(line: string): string {
  const parts = line.split(/(https:\/\/[^\s<>"']+)/g);
  return parts.map((p, i) => {
    if (i % 2 === 0) return escapeHtml(p);
    // A full stop or comma right after an address belongs to the sentence.
    const m = /^(.*?)([.,;:!?)]*)$/.exec(p)!;
    const url = escapeHtml(m[1]!);
    return `<a href="${url}" style="color:#836102">${url}</a>${escapeHtml(m[2]!)}`;
  }).join('');
}

export function newsletterParagraphs(body: string): string[] {
  return body.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
}

export interface NewsletterEmail { subject: string; html: string; text: string }

/**
 * Who it goes to: a member (the footer names Settings) or a visitor who signed up on the site (file 56; no Settings).
 * intro: a member's first newsletter opens with a line saying why they get it and how to stop (Code Checker M1).
 */
export type NewsletterAudience = 'member' | 'visitor';

/**
 * Every word the email shows, in one place, so the Languages builder can hand in another language (and a locale for
 * dates) without touching the layout. English is the default.
 */
export interface NewsletterText {
  logoAlt: string;
  testCopy: string;
  memberIntro: string;
  introUnsubscribe: string;
  introTail: string;
  posts: string;
  events: string;
  read: string;
  rsvp: string;
  by: string;
  memberFooter: string;
  visitorFooter: string;
  unsubscribe: string;
  inOneClick: string;
  settingsTail: string;
  textUnsubscribe: string;
  textSettings: string;
  timeZoneLabel: string;
  /** The plain-text email's last line, before the address. */
  textUnsubscribeLabel: string;
}
export const NEWSLETTER_TEXT_EN: NewsletterText = {
  logoAlt: 'Indie Film Collective',
  testCopy: 'Test copy: only you got this one.',
  memberIntro: 'You’re getting this because you’re a member of the Indie Film Collective. It comes now and then, and you can turn it off any time.',
  introUnsubscribe: 'Unsubscribe',
  introTail: 'in one click, or in your settings.',
  posts: 'From the community',
  events: 'Coming up',
  read: 'Read',
  rsvp: 'RSVP',
  by: 'By',
  memberFooter: 'You get this as a member of the Indie Film Collective.',
  visitorFooter: 'You get this because you signed up for the Indie Film Collective newsletter.',
  unsubscribe: 'Unsubscribe',
  inOneClick: 'in one click.',
  settingsTail: 'in one click, or turn it off any time in your settings.',
  textUnsubscribe: 'Unsubscribe in one click:',
  textSettings: 'Turn it off any time in your settings, or unsubscribe in one click:',
  timeZoneLabel: 'ET',
  textUnsubscribeLabel: 'Unsubscribe:',
};
export const MEMBER_FOOTER = NEWSLETTER_TEXT_EN.memberFooter;
export const VISITOR_FOOTER = NEWSLETTER_TEXT_EN.visitorFooter;
export const MEMBER_INTRO = NEWSLETTER_TEXT_EN.memberIntro;

/** A post or an event picked for the issue (file 57: newsletter_issues.cards, copied when picked). */
export interface NewsletterCard {
  kind: 'post' | 'event';
  id: string;
  title: string;
  summary?: string | null;
  /** Who wrote a post. */
  by?: string | null;
  /** Where an event is. */
  where?: string | null;
  /** A post's date, or when an event starts (ISO). */
  date: string;
  /** A picture a mail app can load (https), or none. */
  image?: string | null;
  /** The picture's main colour, for a band when there's no picture. */
  colour?: string | null;
  /** The page on the site, like /events/<id>. */
  link: string;
}

const COMMUNITY_TZ = 'America/New_York';
function eventWhen(iso: string, locale: string, text: NewsletterText): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleString(locale, { timeZone: COMMUNITY_TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ${text.timeZoneLabel}`;
}
function postWhen(iso: string, locale: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale, { timeZone: COMMUNITY_TZ, month: 'short', day: 'numeric' });
}
function dateTile(iso: string, locale: string): { month: string; day: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { month: '', day: '' };
  return {
    month: d.toLocaleString(locale, { timeZone: COMMUNITY_TZ, month: 'short' }).toUpperCase(),
    day: d.toLocaleString(locale, { timeZone: COMMUNITY_TZ, day: 'numeric' }),
  };
}
const safeColour = (c: string | null | undefined) => (c && /^#[0-9A-Fa-f]{6}$/.test(c) ? c : '#3a342b');
const siteLink = (site: string, path: string) => (/^\/[A-Za-z0-9/_-]*$/.test(path) ? `${site}${path}` : site);

/** A button that looks like one in every mail app, Outlook too (no images, no CSS it ignores). */
function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${INK}" style="background:${INK};border-radius:4px">`
    + `<a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 18px;font-family:${SANS};font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:4px">${escapeHtml(label)}</a>`
    + '</td></tr></table>';
}

function cardHtml(c: NewsletterCard, site: string, locale: string, text: NewsletterText): string {
  const href = siteLink(site, c.link);
  const title = escapeHtml(c.title);
  const picture = c.image && /^https:\/\//.test(c.image)
    ? `<tr><td style="padding:0;line-height:0"><a href="${escapeHtml(href)}"><img src="${escapeHtml(c.image)}" width="536" alt="${title}" style="display:block;width:100%;max-width:536px;height:auto;border:0;background:${safeColour(c.colour)};color:#ffffff;font-family:${SANS};font-size:14px"></a></td></tr>`
    : `<tr><td height="8" bgcolor="${safeColour(c.colour)}" style="height:8px;line-height:8px;font-size:0;background:${safeColour(c.colour)}">&nbsp;</td></tr>`;
  const summary = c.summary ? `<p style="margin:6px 0 0;font-family:${SERIF};font-size:15px;line-height:1.5;color:${TEXT}">${escapeHtml(c.summary)}</p>` : '';
  let body: string;
  if (c.kind === 'event') {
    const tile = dateTile(c.date, locale);
    const where = c.where ? ` · ${escapeHtml(c.where)}` : '';
    body = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
      + `<td width="64" valign="top" style="width:64px;padding:0 16px 0 0"><table role="presentation" width="64" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${RED}" style="background:${RED};border-radius:6px;padding:8px 0;font-family:${SANS};color:#ffffff">`
      + `<div style="font-size:12px;font-weight:bold;letter-spacing:1px;line-height:1.2">${escapeHtml(tile.month)}</div><div style="font-size:26px;font-weight:bold;line-height:1.1">${escapeHtml(tile.day)}</div></td></tr></table></td>`
      + `<td valign="top"><p style="margin:0;font-family:${SERIF};font-size:18px;line-height:1.3;font-weight:bold;color:${TEXT}"><a href="${escapeHtml(href)}" style="color:${TEXT};text-decoration:none">${title}</a></p>`
      + `<p style="margin:4px 0 0;font-family:${SANS};font-size:13px;line-height:1.4;color:${MUTED}">${escapeHtml(eventWhen(c.date, locale, text))}${where}</p>${summary}`
      + `<div style="height:12px;line-height:12px;font-size:0">&nbsp;</div>${button(href, text.rsvp)}</td></tr></table>`;
  } else {
    const meta = [c.by ? `${text.by} ${c.by}` : '', postWhen(c.date, locale)].filter(Boolean).join(' · ');
    body = `<p style="margin:0;font-family:${SERIF};font-size:18px;line-height:1.3;font-weight:bold;color:${TEXT}"><a href="${escapeHtml(href)}" style="color:${TEXT};text-decoration:none">${title}</a></p>`
      + (meta ? `<p style="margin:4px 0 0;font-family:${SANS};font-size:13px;line-height:1.4;color:${MUTED}">${escapeHtml(meta)}</p>` : '')
      + summary + `<div style="height:12px;line-height:12px;font-size:0">&nbsp;</div>${button(href, text.read)}`;
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${LINE};border-radius:6px;border-collapse:separate;margin:0 0 16px">`
    + picture + `<tr><td class="card-pad" style="padding:16px 20px 20px">${body}</td></tr></table>`;
}

function cardSection(cards: NewsletterCard[], heading: string, site: string, locale: string, text: NewsletterText): string {
  if (!cards.length) return '';
  return `<tr><td class="px" style="padding:8px 32px 0"><p style="margin:0 0 12px;font-family:${SANS};font-size:12px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:#836102">${escapeHtml(heading)}</p>`
    + cards.map((c) => cardHtml(c, site, locale, text)).join('') + '</td></tr>';
}

function cardText(c: NewsletterCard, site: string, locale: string, text: NewsletterText): string {
  const when = c.kind === 'event' ? eventWhen(c.date, locale, text) + (c.where ? ` · ${c.where}` : '') : [c.by ? `${text.by} ${c.by}` : '', postWhen(c.date, locale)].filter(Boolean).join(' · ');
  return [`- ${c.title}`, when ? `  ${when}` : '', c.summary ? `  ${c.summary}` : '', `  ${c.kind === 'event' ? text.rsvp : text.read}: ${siteLink(site, c.link)}`].filter(Boolean).join('\n');
}

/**
 * The newsletter email (Joey 2026-11-16: the header band and the post and event cards). Built from tables with the styles
 * written on each element, which Gmail, Outlook and Apple Mail all keep, and 600px wide at most, so it fits a phone.
 * With pictures blocked it still reads: the logo's alt text shows in gold on the dark band, and cards keep their colour
 * band, title, date and button.
 */
export function renderNewsletter(input: {
  subject: string; body: string; name?: string | null; unsubscribeUrl: string; isTest?: boolean; kind?: NewsletterAudience; intro?: boolean;
  cards?: NewsletterCard[]; siteUrl?: string; logoUrl?: string; text?: NewsletterText; locale?: string;
  /** The html lang attribute (the recipient's language); English by default. */
  lang?: string;
}): NewsletterEmail {
  const t = input.text ?? NEWSLETTER_TEXT_EN;
  const locale = input.locale ?? 'en-US';
  const site = (input.siteUrl ?? 'https://community.theindiefilmcollective.org').replace(/\/+$/, '');
  const logo = input.logoUrl ?? `${site}/email/ifc-logo.png`;
  const paras = newsletterParagraphs(input.body);
  const visitor = input.kind === 'visitor';
  const intro = !visitor && Boolean(input.intro);
  const cards = (input.cards ?? []).slice(0, 6);
  const posts = cards.filter((c) => c.kind === 'post');
  const events = cards.filter((c) => c.kind === 'event');
  const unsubscribe = escapeHtml(input.unsubscribeUrl);
  const subject = (input.isTest ? '[Test] ' : '') + input.subject.replace(/[\r\n]+/g, ' ').trim();
  const heading = escapeHtml(subject.replace(/^\[Test\] /, ''));
  const html = [
    `<!doctype html><html lang="${escapeHtml(/^[a-z]{2,3}$/.test(input.lang ?? '') ? input.lang! : 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`,
    '<meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light only">',
    `<title>${heading}</title>`,
    '<style>@media (max-width:480px){.px{padding-left:20px!important;padding-right:20px!important}.card-pad{padding:14px 16px 18px!important}}</style>',
    `</head><body style="margin:0;padding:0;background:${PAPER}">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAPER}" style="background:${PAPER}"><tr><td align="center" style="padding:24px 12px">`,
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background:#ffffff;border-radius:8px;border-collapse:separate;overflow:hidden">',
    // The header band: the logo on near-black, with a gold rule under it.
    `<tr><td class="px" bgcolor="${INK}" style="background:${INK};padding:24px 32px;border-bottom:3px solid ${GOLD}">`,
    `<a href="${escapeHtml(site)}" style="text-decoration:none"><img src="${escapeHtml(logo)}" width="180" height="61" alt="${escapeHtml(t.logoAlt)}" style="display:block;border:0;width:180px;height:auto;color:${GOLD};font-family:${SERIF};font-size:22px;font-weight:bold;line-height:1.2"></a>`,
    '</td></tr>',
    input.isTest ? `<tr><td class="px" style="padding:16px 32px 0;font-family:${SANS};font-size:13px;color:#836102">${escapeHtml(t.testCopy)}</td></tr>` : '',
    intro ? `<tr><td class="px" style="padding:20px 32px 0"><p style="margin:0;padding:10px 12px;background:${PAPER};border-radius:6px;font-family:${SANS};font-size:13px;line-height:1.5;color:${MUTED}">${escapeHtml(t.memberIntro)} <a href="${unsubscribe}" style="color:${MUTED}">${escapeHtml(t.introUnsubscribe)}</a> ${escapeHtml(t.introTail)}</p></td></tr>` : '',
    `<tr><td class="px" style="padding:28px 32px 8px"><h1 style="margin:0 0 20px;font-family:${SERIF};font-size:26px;line-height:1.25;color:${TEXT}">${heading}</h1>`,
    ...paras.map((p) => `<p style="margin:0 0 16px;font-family:${SERIF};font-size:16px;line-height:1.6;color:${TEXT}">${p.split('\n').map(linkify).join('<br>')}</p>`),
    '</td></tr>',
    cardSection(posts, t.posts, site, locale, t),
    cardSection(events, t.events, site, locale, t),
    `<tr><td class="px" style="padding:16px 32px 28px"><p style="margin:0;padding-top:16px;border-top:1px solid ${LINE};font-family:${SANS};font-size:12px;line-height:1.5;color:${MUTED}">`,
    visitor
      ? `${escapeHtml(t.visitorFooter)} <a href="${unsubscribe}" style="color:${MUTED}">${escapeHtml(t.unsubscribe)}</a> ${escapeHtml(t.inOneClick)}</p>`
      : `${escapeHtml(t.memberFooter)} <a href="${unsubscribe}" style="color:${MUTED}">${escapeHtml(t.unsubscribe)}</a> ${escapeHtml(t.settingsTail)}</p>`,
    '</td></tr></table></td></tr></table></body></html>',
  ].join('');
  const cardBlock = (list: NewsletterCard[], heading: string) => (list.length ? `\n\n${heading}\n${list.map((c) => cardText(c, site, locale, t)).join('\n\n')}` : '');
  const text = [input.isTest ? `${t.testCopy}\n` : '',
    intro ? `${t.memberIntro} ${t.textUnsubscribe} ${input.unsubscribeUrl}\n\n` : '',
    paras.join('\n\n'), cardBlock(posts, t.posts), cardBlock(events, t.events), '\n\n--\n',
    visitor ? `${t.visitorFooter} ${t.textUnsubscribe}\n` : `${t.memberFooter} ${t.textSettings}\n`,
    `${t.textUnsubscribeLabel} ${input.unsubscribeUrl}`].join('');
  return { subject, html, text };
}

/** The double opt-in email for a visitor's sign-up (file 56). The link opens the site's confirm page, which has a button,
 * so a mail scanner opening links can't confirm for them. */
export function renderConfirmEmail(confirmUrl: string, words: {
  subject: string; heading: string; body: string; button: string; small: string; textIntro: string;
} = CONFIRM_WORDS_EN, lang = 'en'): NewsletterEmail {
  const url = escapeHtml(confirmUrl);
  const w = words;
  const html = [
    `<!doctype html><html lang="${/^[a-z]{2,3}$/.test(lang) ? lang : 'en'}"><body style="margin:0;padding:24px;background:#f6f4ef;font-family:Georgia,serif;color:#1d1b18">`,
    '<div style="max-width:600px;margin:0 auto;background:#ffffff;padding:32px;border-radius:8px">',
    `<h1 style="font-size:22px;line-height:1.3;margin:0 0 16px">${escapeHtml(w.heading)}</h1>`,
    `<p style="font-size:16px;line-height:1.6;margin:0 0 20px">${escapeHtml(w.body)}</p>`,
    `<p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;background:#1d1b18;color:#ffffff;font-family:Arial,sans-serif;font-size:15px;text-decoration:none;padding:12px 20px;border-radius:6px">${escapeHtml(w.button)}</a></p>`,
    `<p style="font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#6b665c">${escapeHtml(w.small)}</p>`,
    '</div></body></html>',
  ].join('');
  const text = `${w.textIntro}\n${confirmUrl}\n\n${w.small}`;
  return { subject: w.subject, html, text };
}

/** The confirm email's English words (newsletterWords.ts has the other languages). */
export const CONFIRM_WORDS_EN = {
  subject: 'Confirm your sign-up for the Indie Film Collective newsletter',
  heading: 'One step left',
  body: 'Someone, hopefully you, asked for the Indie Film Collective newsletter at this address. Confirm to start getting it.',
  button: 'Confirm my sign-up',
  small: 'The link works for 3 days. If it wasn’t you, ignore this email: nothing is sent without a confirmation.',
  textIntro: 'Someone, hopefully you, asked for the Indie Film Collective newsletter at this address. Confirm to start getting it:',
};

export type SendOutcome = { outcome: 'sent'; messageId: string | null } | { outcome: 'retry' | 'failed'; error: string; stop?: boolean };

/**
 * Sends one newsletter email. Brevo answers 201 with a messageId. A wrong key (401) or a full day (429) stops the
 * run and keeps the email queued; a refused address (400) fails just that email.
 */
/**
 * The List-Unsubscribe headers: the one-click https address (an answer to a POST, as Gmail and Yahoo send it) when
 * there is one, then the page address. Without a one-click address, only the page.
 */
export function unsubscribeHeaders(pageUrl: string, oneClickUrl?: string | null): Record<string, string> {
  return oneClickUrl
    ? { 'List-Unsubscribe': `<${oneClickUrl}>, <${pageUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
    : { 'List-Unsubscribe': `<${pageUrl}>` };
}

/** unsubscribeUrl null: a confirm email, with no unsubscribe headers. */
export async function sendBrevoEmail(fetchFn: typeof fetch, cfg: BrevoConfig, to: { email: string; name?: string | null }, email: NewsletterEmail, unsubscribeUrl: string | null, oneClickUrl?: string | null): Promise<SendOutcome> {
  let res: Response;
  try {
    res = await fetchFn(BREVO_ENDPOINT, {
      method: 'POST',
      headers: { 'api-key': cfg.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: cfg.senderEmail, name: cfg.senderName },
        to: [{ email: to.email, ...(to.name ? { name: to.name.slice(0, 70) } : {}) }],
        subject: email.subject,
        htmlContent: email.html,
        textContent: email.text,
        ...(unsubscribeUrl ? { headers: unsubscribeHeaders(unsubscribeUrl, oneClickUrl) } : {}),
        tags: [unsubscribeUrl ? 'newsletter' : 'newsletter-confirm'],
      }),
    });
  } catch (e) {
    return { outcome: 'retry', error: `Couldn't reach Brevo: ${(e as Error).message}`.slice(0, 300), stop: true };
  }
  let data: { messageId?: string; message?: string; code?: string } = {};
  try { data = await res.json(); } catch { /* an empty answer */ }
  if (res.ok) return { outcome: 'sent', messageId: typeof data.messageId === 'string' ? data.messageId : null };
  const why = `Brevo answered ${res.status}${data.message ? `: ${data.message}` : ''}`.slice(0, 300);
  if (res.status === 401 || res.status === 403) return { outcome: 'retry', error: `${why}. Check the Brevo key in Admin, API keys.`.slice(0, 300), stop: true };
  if (res.status === 429 || res.status >= 500) return { outcome: 'retry', error: why, stop: true };
  // A refusal about the sender or the account (not this one address) would fail every email: keep them all queued.
  if (/sender|not activated|suspended|unauthori[sz]ed|permission denied/i.test(`${data.code ?? ''} ${data.message ?? ''}`)) {
    return { outcome: 'retry', error: `${why}. Check the sender in Admin, API keys and in Brevo, Senders.`.slice(0, 300), stop: true };
  }
  return { outcome: 'failed', error: why };
}

/** After this many refused addresses in a row, a run stops and keeps the rest queued: something bigger is wrong. */
export const MAX_FAILURES_IN_A_ROW = 5;

/** "Check connection" in Admin, API keys: Brevo's account page, a harmless read. */
export async function checkBrevo(fetchFn: typeof fetch, env: (name: string) => string | undefined): Promise<{ ok: boolean; message: string }> {
  const cfg = readBrevoConfig(env);
  if (!cfg) return { ok: false, message: 'The Brevo API key and the sender email are both needed.' };
  try {
    const res = await fetchFn('https://api.brevo.com/v3/account', { headers: { 'api-key': cfg.apiKey, accept: 'application/json' } });
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'Brevo turned the key down. Make a new one in Brevo, SMTP & API, and save it here.' };
    if (!res.ok) return { ok: false, message: `Brevo didn’t answer as expected (${res.status}). Try again.` };
    return { ok: true, message: `Brevo accepted the key. Newsletters come from ${cfg.senderEmail}, which must be a confirmed sender in Brevo.` };
  } catch {
    return { ok: false, message: 'Brevo couldn’t be reached. Try again.' };
  }
}
