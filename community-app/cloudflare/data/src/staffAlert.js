// An urgent alert to the Super Admins that a kit module can raise (GUIDE-001; the owner, Dec 23, 2026: "Alert me"): a
// notification on the site, a phone or browser push for whoever turned that on, and a short email to each one's own
// address. The email's words are the caller's fixed ones and must never hold what a member wrote: they show on a locked
// phone, and an inbox isn't the place for it. The site's page behind the link is.
import { sendTransactionalEmail } from './email.js';
import { notifyStatements } from './notify.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * { to, statements, email }: how many Super Admins there are; the notification and push inserts, for the caller's own
 * env.DB.batch; and email({ subject, text }), to call after that batch (route context `later`), which never throws.
 */
export async function superAdminAlert(env, kind, link) {
  const { results: admins } = await env.DB.prepare("select id, email from profiles where platform_role = 'super_admin' and deleted_at is null order by id").all();
  return {
    to: admins.length,
    statements: admins.flatMap((a) => notifyStatements(env, a.id, kind, null, { link })),
    email: async ({ subject, text }) => {
      const url = `${String(env.APP_ORIGIN || 'https://community.theindiefilmcollective.org').split(',')[0].trim().replace(/\/+$/, '')}${link}`;
      for (const a of admins) {
        if (!a.email) continue;
        try {
          const r = await sendTransactionalEmail(env, { kind: 'staff-alert', to: { email: a.email }, subject, text: `${text}\n\n${url}`, html: `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#1d1b18"><p>${esc(text)}</p><p><a href="${esc(url)}">${esc(url)}</a></p></body></html>`, tags: ['staff-alert'] });
          if (r.outcome !== 'sent') console.error(`staff-alert: not emailed to one Super Admin. ${r.error ?? r.outcome}`);
        } catch (e) { console.error(`staff-alert: not emailed to one Super Admin. ${e?.message ?? e}`); }
      }
    },
  };
}
