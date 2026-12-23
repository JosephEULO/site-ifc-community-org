// An urgent alert to the Super Admins that a kit module can raise (GUIDE-001; the owner, Dec 23, 2026: "Alert me"): a
// notification on the site, a phone or browser push for whoever turned that on, and a short email to each one's own
// address. The email's words are the caller's fixed ones and must never hold what a member wrote: they show on a locked
// phone, and an inbox isn't the place for it. The site's page behind the link is.
import { sendTransactionalEmail } from './email.js';
import { signatureAreaBlock, signatureAreaOptions } from './emailSignatureArea.js';
import { notifyStatements } from './notify.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The email: the words, the link, then the signature area every community email ends with (EM-SIG-001). */
export function renderStaffAlert(text, url, { siteUrl, area = {} }) {
  const end = signatureAreaBlock({ ...area, lang: 'en', reason: 'You get this because you are a Super Admin of the indie film collective.', links: [{ href: `${siteUrl}/settings`, label: 'Email settings' }] });
  return {
    text: `${text}\n\n${url}\n\n${end.text}`,
    html: `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#1d1b18"><p>${esc(text)}</p><p><a href="${esc(url)}">${esc(url)}</a></p>${end.html}</body></html>`,
  };
}

/**
 * { to, statements, email }: how many Super Admins there are; the notification and push inserts, for the caller's own
 * env.DB.batch; and email({ subject, text }), to call after that batch (route context `later`), which never throws and says
 * whether everyone with an address was emailed. A failed one is tried once more.
 */
export async function superAdminAlert(env, kind, link) {
  const { results: admins } = await env.DB.prepare("select id, email from profiles where platform_role = 'super_admin' and deleted_at is null order by id").all();
  return {
    to: admins.length,
    statements: admins.flatMap((a) => notifyStatements(env, a.id, kind, null, { link })),
    email: async ({ subject, text }) => {
      const siteUrl = String(env.APP_ORIGIN || 'https://community.theindiefilmcollective.org').split(',')[0].trim().replace(/\/+$/, '');
      const mail = renderStaffAlert(text, `${siteUrl}${link}`, { siteUrl, area: signatureAreaOptions(env) });
      const to = admins.filter((a) => a.email); let went = 0;
      const once = async (a) => {
        try {
          const r = await sendTransactionalEmail(env, { kind: 'staff-alert', to: { email: a.email }, subject, text: mail.text, html: mail.html, tags: ['staff-alert'] });
          return r.outcome;
        } catch { return 'error'; }
      };
      for (const a of to) {
        let outcome = await once(a);
        if (outcome !== 'sent') outcome = await once(a);
        // Only the outcome: the provider's own error text could hold an address.
        if (outcome === 'sent') went += 1; else console.error(`staff-alert: not emailed to one Super Admin (${outcome}).`);
      }
      return to.length > 0 && went === to.length;
    },
  };
}
