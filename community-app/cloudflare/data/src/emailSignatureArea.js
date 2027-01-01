/**
 * One signature area for every email the community sends (EM-SIG-001; owner, Dec 22, 2026: "I want all the emails to use
 * the same signature area as the first email sent to people when they sign up" ... "All emails not just the kindness code
 * emails moving forward").
 *
 * The first email people get when they sign up is the website's confirmation (site-ifc-landing-org,
 * worker/src/emailSignature.js). This is the same signature block and dark footer, written the same way, so every
 * community email ends exactly like it:
 *
 * - The signature block: "Lights. Camera. Community.", the photo, the handwritten signature, Joseph A. Eulo, Founder &
 *   Community Director, indie film collective, the phone row, the email and website rows, the "Follow my work" icons and
 *   the "Save my contact" button.
 * - The dark footer: "Follow the collective" (the Facebook group, and WhatsApp), the company name, the nonprofit line, the
 *   street address, then one line saying why the person got the email, followed by the email's own links (Change how
 *   often, Email settings, Unsubscribe), so every unsubscribe link keeps working as before.
 *
 * EM-SIG-002 (owner, Dec 23, 2026): "With Kindness," sits above the handwritten signature with a blank line after it, the
 * photo lines up with the signature, and the email, the website and "Follow my work" sit under "indie film collective", with
 * no line between them. It is the one sign-off: emails no longer add "See you on set," above it.
 *
 * Pictures are the website's own files (https://www.theindiefilmcollective.org/assets/email/), never attachments.
 *
 * The phone, the WhatsApp link and the contact card are private or live on the website, so they are never written here:
 * the phone comes only from the Worker setting SENDER_PHONE, the WhatsApp link only from WHATSAPP_FOUNDING_URL, and the
 * contact card only from CONTACT_CARD_URL. This Worker has none of them today, so those rows are left out (the website's
 * own emails show them). signatureAreaOptions(env) reads them, so setting them later fills the rows in with no code change.
 *
 * Small labels are in every email language (all but English await a native speaker's review; the twelve added in
 * LANG-015 and LANG-016 are in words/); the name, title and the "Lights. Camera. Community." line stay as the owner wrote them. In Arabic and Persian the
 * signature block keeps its left-to-right layout (a name, addresses and icons); only the footer's words run right to left.
 */
import { withNewLanguages, phraseWithNewLanguages } from './words/index.js';
import { dirAttr, isRtl, letterSpacing } from './words/script.js';

/** Where the website keeps the email pictures. */
export const EMAIL_ASSETS = 'https://www.theindiefilmcollective.org/assets/email/';
/** The organisation's public address, as on the website's footer and its emails (CAN-SPAM). POSTAL_ADDRESS can change it. */
export const DEFAULT_POSTAL = 'Indie Film Collective, 668 N. Broad St, Studio A-7, Elizabeth, NJ 07208';
const FACEBOOK_GROUP = 'https://www.facebook.com/groups/IndieFilmCollective';
const SIG_NONPROFIT = Object.freeze(phraseWithNewLanguages({
  en: 'Incorporated nonprofit · Federal 501(c)(3) recognition pending',
  es: 'Organización sin fines de lucro constituida · Reconocimiento federal 501(c)(3) pendiente',
  fr: 'Association à but non lucratif constituée · Reconnaissance fédérale 501(c)(3) en attente',
  pt: 'Organização sem fins lucrativos constituída · Reconhecimento federal 501(c)(3) pendente',
}, 'extra.nonprofit'));
/** The area's own words. */
export const SIG_WORDS = Object.freeze(withNewLanguages({
  en: { withKindness: 'With Kindness,', followMyWork: 'Follow my work', saveContact: 'Save my contact', followCollective: 'Follow the collective: ', facebookGroup: 'Facebook group' },
  es: { withKindness: 'Con amabilidad,', followMyWork: 'Sigue mi trabajo', saveContact: 'Guardar mi contacto', followCollective: 'Sigue al colectivo: ', facebookGroup: 'Grupo de Facebook' },
  fr: { withKindness: 'Avec bienveillance,', followMyWork: 'Suivez mon travail', saveContact: 'Enregistrer mon contact', followCollective: 'Suivez le collectif : ', facebookGroup: 'Groupe Facebook' },
  pt: { withKindness: 'Com gentileza,', followMyWork: 'Siga meu trabalho', saveContact: 'Salvar meu contato', followCollective: 'Siga o coletivo: ', facebookGroup: 'Grupo no Facebook' },
}, 'sig'));
const sigLang = (lang) => (SIG_WORDS[lang] ? lang : 'en');

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Only an https link counts; anything else is treated as not set. */
export function httpsUrl(v) { try { const u = new URL(String(v || '').trim()); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; } }
/** SENDER_PHONE in any common form, shown as the website shows it (see the website's phoneOf); 7 to 15 digits or left out. */
export function phoneOf(v) {
  const raw = String(v || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  const d = raw.replace(/\D/g, '');
  if (d.length < 7 || d.length > 15) return null;
  const tel = '+' + (d.length === 10 && !raw.startsWith('+') ? '1' + d : d);
  const nanp = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(tel);
  return { show: nanp ? `(${nanp[1]}) ${nanp[2]}-${nanp[3]}` : raw, tel };
}

/** The Worker settings the area reads. None is set in this Worker today; each row it feeds is left out until it is. */
export function signatureAreaOptions(env) {
  return { senderPhone: env?.SENDER_PHONE, whatsappUrl: env?.WHATSAPP_FOUNDING_URL, vcardUrl: env?.CONTACT_CARD_URL, postal: env?.POSTAL_ADDRESS };
}

/**
 * The pieces every email uses.
 * opts: { lang, reason, links: [{ href, label }], noLinks, senderPhone, whatsappUrl, vcardUrl, postal, assetBase }
 *   reason   the footer's last line: why the person got this email
 *   links    the email's own footer links (settings, unsubscribe), after the reason; only https ones are kept
 *   noLinks  the sign-in code: the same area with no links at all
 * Answers { css, mediaCss, footerMediaCss, signatureHtml, footerHtml, signatureText, footerText }.
 */
export function signatureArea(opts = {}) {
  const lang = sigLang(opts.lang);
  const w = SIG_WORDS[lang];
  // Nothing for a left-to-right language, so its emails read as they always did.
  const ltr = isRtl(lang) ? ' dir="ltr"' : '';
  const noLinks = opts.noLinks === true;
  const wa = noLinks ? '' : httpsUrl(opts.whatsappUrl);
  const phone = phoneOf(opts.senderPhone);
  const vcard = noLinks ? '' : httpsUrl(opts.vcardUrl);
  const img = (f) => (opts.assetBase || EMAIL_ASSETS) + f;
  const reason = String(opts.reason ?? '').replace(/\s+/g, ' ').trim();
  const links = noLinks ? [] : (opts.links ?? []).filter((l) => l && httpsUrl(l.href) && String(l.label ?? '').trim());
  const street = String(opts.postal || DEFAULT_POSTAL).replace(/^\s*indie film collective(,\s*|\s+inc\.?,?\s*)/i, '');
  // An anchor, or just its content when the email carries no links.
  const a = (attrs, inner) => (noLinks ? inner : `<a ${attrs}>${inner}</a>`);
  const social = [['instagram', 'https://www.instagram.com/josepheulo/', 'Instagram', 'Instagram', 17.5], ['facebook', 'https://www.facebook.com/JosephEULO/', 'Facebook', 'Facebook', 17.5],
    ['linkedin', 'https://www.linkedin.com/in/josephaeulo/', 'LinkedIn', 'LinkedIn', 17.5], ['vimeo', 'https://vimeo.com/josepheulo', 'Vimeo', 'Vimeo', 17.5],
    ['imdb', 'https://www.imdb.com/name/nm4571272/', 'IMDb', 'IMDb', 31], ['globe', 'https://www.josepheulo.com/', 'Website', 'josepheulo.com', 17.5],
    ['portfolio', 'https://www.josepheulo.com/portfolio', 'Portfolio', 'Portfolio', 17.5]]
    .map(([k, href, alt, title, wd]) => `<td valign="middle" style="padding:0 9.5px 0 0;color:#ffffff">${a(`target="_blank" rel="noopener" href="${href}"`, `<img class="ico-w" src="${img('s-' + k + '.png')}" width="${wd}" height="17.5" alt="${alt}" title="${title}" style="display:block;width:${wd}px;height:17.5px;border:0">${noLinks ? '' : `<img class="ico-g" src="${img('g-' + k + '.png')}" width="${wd}" height="17.5" alt="" style="display:none;max-height:0;overflow:hidden;mso-hide:all;width:${wd}px;height:17.5px;border:0">`}`)}</td>`).join('');
  const cRow = (icon, cls, inner) => `<tr><td class="sig-ico-td" width="21" valign="middle" style="padding:1.0px 0;color:#ffffff"><img src="${img(icon)}" width="13" height="13" alt="" style="display:block;width:13px;height:13px;border:0"></td><td valign="middle" style="padding:1.0px 0;line-height:1.3;font-family:Montserrat,'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:11px;font-weight:600;color:#ffffff" class="${cls}">${inner}</td></tr>`;
  const css = '.sig-soctbl a img{transition:transform .15s ease}.sig-soctbl a:hover img{transform:translateY(-2px)}.sig-soctbl a:hover .ico-w{display:none!important}.sig-soctbl a:hover .ico-g{display:block!important;max-height:none!important;overflow:visible!important}';
  const mediaCss = '.sig-photo{width:76px!important;height:74px!important}.sig-photo-td{width:86px!important;padding-right:10px!important}.sig-lcc{font-size:18px!important}.sig-rows td{font-size:9px!important}.sig-ico-td{width:15px!important}.sig-ico-td img{width:11px!important;height:11px!important}.sig-btnwrap{display:block!important;margin-top:6px!important}.sig-socwrap{display:block!important;margin:0 0 4px!important}.sig-soctbl td{padding:0 8px 0 0!important}.t-full{display:none!important}.t-short{display:inline!important;max-height:none!important;overflow:visible!important}';
  const footerMediaCss = '.f-co{display:block!important}.f-sep{display:none!important}';
  const signatureHtml = `<table${ltr} role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:17.5px;border-top:1.0px solid #2a2a30"><tr><td style="padding:14.5px 0 0;color:#ffffff">
<p class="sig-lcc" style="margin:0 0 17.5px;text-align:center;font-family:Georgia,'Times New Roman',serif;font-size:20px;font-weight:600;line-height:1.15;color:#ffffff">Lights. Camera. <em style="color:#fcc01a">Community.</em></p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:0;line-height:0;color:#ffffff">&nbsp;</td><td class="sig-kind" style="padding:0 0 26px;font-family:Georgia,'Times New Roman',serif;font-size:17px;font-style:${isRtl(lang) ? 'normal' : 'italic'};line-height:1.2;color:#ffffff">${isRtl(lang) ? `<span dir="rtl">${esc(w.withKindness)}</span>` : esc(w.withKindness)}</td></tr>
<tr><td class="sig-photo-td" width="89.5" valign="top" style="padding:0 13px 0 0;color:#ffffff"><img class="sig-photo" src="${img('photo2.jpg')}" width="83" height="81" alt="Joseph Eulo" style="display:block;width:83px;height:81px;border:2.5px solid #fcc01a;border-radius:13px"></td>
<td valign="top" style="color:#ffffff">
<img class="sig-sig" src="${img('signature-white.png')}" width="195" alt="Joseph Eulo signature" style="display:block;width:195px;max-width:100%;height:auto;border:0;margin:0 0 3px">
<p style="margin:0;font-family:Montserrat,'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:16px;font-weight:700;line-height:1.1;color:#ffffff" class="sig-name">Joseph A. Eulo</p>
<p style="margin:1.5px 0 0;line-height:1.25;font-family:Montserrat,'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;color:#fcc01a" class="sig-title">Founder &amp; Community <span class="t-full">Director</span><span class="t-short" style="display:none;max-height:0;overflow:hidden;mso-hide:all">Dir.</span></p>
<p style="margin:0;line-height:1.25;font-family:Montserrat,'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;color:#ffffff">indie film collective</p>
<table class="sig-rows" role="presentation" cellpadding="0" cellspacing="0" style="margin:5px 0 0">
${phone ? cRow('c-phone.png', 'sig-c', a(`href="tel:${esc(phone.tel)}" style="color:#ffffff;text-decoration:none"`, esc(phone.show))) + '\n' : ''}${cRow('c-email.png', 'sig-c sig-mail', a('href="mailto:joseph.eulo@theindiefilmcollective.org" style="color:#ffffff;text-decoration:none"', 'joseph.eulo@theindiefilmcollective.org'))}
${cRow('c-community.png', 'sig-c', a('target="_blank" rel="noopener" href="https://www.theindiefilmcollective.org/" style="color:#ffffff;text-decoration:none"', 'theindiefilmcollective.org'))}
</table>
<div style="margin-top:12px">
<div class="sig-socwrap" style="display:inline-block;vertical-align:bottom;margin:0 8px 5px 0"><p class="sig-mywork" style="margin:0 0 5px;font-family:Montserrat,'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:9px;font-weight:700;letter-spacing:${letterSpacing(lang, '1.5px')};text-transform:uppercase;color:#8e8e94">${esc(w.followMyWork)}</p><table class="sig-soctbl" role="presentation" cellpadding="0" cellspacing="0"><tr>${social}</tr></table></div>
${vcard ? `<div class="sig-btnwrap" style="display:inline-block;vertical-align:bottom;margin:0 0 5px"><table class="sig-btntbl" role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#fcc01a" style="background:#fcc01a;border-radius:3px;color:#0b0b0d"><a href="${esc(vcard)}" download="Joseph Eulo.vcf" style="display:inline-block;font-family:Montserrat,'Helvetica Neue',Helvetica,Arial,sans-serif;color:#0b0b0d;font-weight:700;font-size:10px;text-decoration:none;padding:5px 10px;white-space:nowrap">${esc(w.saveContact)}</a></td></tr></table></div>\n` : ''}</div>
</td></tr></table>
</td></tr></table>`;
  const linkHtml = links.map((l) => ` · <a href="${esc(l.href)}" style="color:#b0b0b4">${esc(l.label)}</a>`).join('');
  // The website's footer, with its font written on the cell: this layout's table sets no font of its own.
  const footerHtml = `<tr><td${dirAttr(lang)} bgcolor="#08080a" align="center" style="background:#08080a;border-top:1px solid #2a2a30;padding:16px 20px 14px;font-family:Helvetica,Arial,sans-serif;font-size:11px;line-height:1.5;color:#8e8e94">
<p style="margin:0 0 8px;color:#8e8e94">${esc(w.followCollective)}${a(`target="_blank" rel="noopener" href="${FACEBOOK_GROUP}" style="color:#fcc01a;font-weight:600;text-decoration:none"`, esc(w.facebookGroup))}${wa ? ` · <a target="_blank" rel="noopener" href="${esc(wa)}" style="color:#fcc01a;font-weight:600;text-decoration:none">WhatsApp</a>` : ''}</p>
<p${ltr} style="margin:0;color:#8e8e94"><span class="f-co" style="color:#c8c8cc;font-weight:600">indie film collective inc.</span></p>
<p class="f-np" style="margin:0;color:#8e8e94">${esc(SIG_NONPROFIT[lang])}</p>
<p class="f-addr"${ltr} style="margin:0;color:#8e8e94">${esc(street)}</p>
${reason || linkHtml ? `<p style="margin:0;color:#8e8e94">${esc(reason)}${reason ? linkHtml : linkHtml.replace(/^ · /, '')}</p>\n` : ''}</td></tr>`;
  const signatureText = ['Lights. Camera. Community.', w.withKindness,
    ['Joseph A. Eulo', 'Founder & Community Director', 'indie film collective', ...(phone ? [phone.show] : []), 'joseph.eulo@theindiefilmcollective.org', 'theindiefilmcollective.org'].join('\n')].join('\n\n');
  const footerText = ['---',
    `${w.followCollective}${w.facebookGroup}${noLinks ? '' : ` ${FACEBOOK_GROUP}`}${wa ? ` · WhatsApp ${wa}` : ''}`,
    `indie film collective inc.\n${SIG_NONPROFIT[lang]}\n${street}`,
    [reason, ...links.map((l) => `${l.label}: ${l.href}`)].filter(Boolean).join('\n')].filter(Boolean).join('\n\n');
  return { css, mediaCss, footerMediaCss, signatureHtml, footerHtml, signatureText, footerText };
}

/**
 * The area on its own, for an email that is not built on the branded layout (the light layouts used while
 * email_template_v2 is off): the dark card the website's email ends with, holding the signature block and the footer.
 * Answers { html, text }; html is a <style> and a 600px table, to go at the end of the email's body.
 */
export function signatureAreaBlock(opts = {}) {
  const s = signatureArea(opts);
  const html = `<style>${s.css}@media only screen and (max-width:480px){${s.mediaCss}${s.footerMediaCss}}</style>`
    + '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#0b0b0d" style="width:100%;max-width:600px;margin:24px auto 0;background:#0b0b0d;border:1px solid #2a2a30;font-family:Helvetica,Arial,sans-serif;color:#f2f1ee">'
    + `<tr><td bgcolor="#0b0b0d" style="padding:4px 28px 24px;background:#0b0b0d;color:#f2f1ee">${s.signatureHtml}</td></tr>${s.footerHtml}</table>`;
  return { html, text: `${s.signatureText}\n\n${s.footerText}`, ...s };
}
