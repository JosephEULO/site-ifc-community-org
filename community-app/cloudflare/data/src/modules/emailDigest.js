// email_insights' daily digest (EMAILSEND-003, owner Dec 20, 2026). Once a day (the '0 9 * * *' cron, job email-digest),
// while the switch is on: what happened in the last 24 hours to the onboarding emails that went out, by email (sent,
// delivered, opened, clicked, bounced, marked as spam), from Brevo's events (email_events, migration 0063). Counts only:
// no names, no addresses. It goes to every Super Admin's own address, read from the data on every run (never written in
// the code), one email each (never BCC, never one email to several people). Nothing goes when nothing was sent, and it
// goes once a day at most (email_digest_runs, migration 0074).
import { nowIso } from '../http.js';
import { sendTransactionalEmail } from '../email.js';
import { brandedEmail, emailTemplateV2On } from '../emailLayout.js';
import { signatureAreaBlock, signatureAreaOptions } from '../emailSignatureArea.js';
import { emailInsightsOn } from './emailInsights.js';
import { SERIES } from './emailTracking.js';

/** The onboarding emails' names, as the cards show them (1 to 8, then A to C). */
export const SERIES_NAMES = {
  0: 'Sign-up confirmation', 1: 'Welcome home', 2: 'Your front door', 3: 'Find your people', 4: 'How to earn your year',
  5: 'Show us your work', 6: 'A note from Joseph', 7: 'Pilot testing begins', A: 'You earned points', B: 'You reached a new level', C: 'We miss you',
};
export const displayNumber = (s) => (/^[0-7]$/.test(s) ? String(Number(s) + 1) : s);
const COUNTS = ['sent', 'delivered', 'opened', 'clicked', 'bounced', 'complained'];

/**
 * Per email of the series, the last 24 hours before `at`: how many people it went to (Brevo's "sent"), and of those how
 * many were delivered, opened, clicked, bounced or marked as spam (by now). Emails with nothing sent are left out.
 */
export async function digestCounts(env, at = new Date()) {
  const since = new Date(at.getTime() - 86400e3).toISOString();
  const until = at.toISOString();
  // One per person and email: a resend the same day counts once.
  const { results } = await env.DB.prepare(`with sent as (
      select distinct email, series from email_events where event = 'sent' and happened_at >= ?1 and happened_at < ?2)
    select s.series as series, e.event as event, count(distinct s.email) as n
      from sent s join email_events e on e.email = s.email and e.series = s.series and e.happened_at >= ?1
     group by s.series, e.event`).bind(since, until).all();
  const by = new Map();
  for (const r of results) {
    if (!COUNTS.includes(r.event)) continue;
    const c = by.get(r.series) ?? Object.fromEntries(COUNTS.map((k) => [k, 0]));
    c[r.event] = r.n;
    by.set(r.series, c);
  }
  return SERIES.filter((s) => (by.get(s)?.sent ?? 0) > 0).map((s) => ({ series: s, number: displayNumber(s), name: SERIES_NAMES[s], ...by.get(s) }));
}

// The sign-up email's signature area ends the digest too (EM-SIG-001), with its Email settings link.
const block = (area, siteUrl) => signatureAreaBlock({ ...area, lang: 'en', reason: DIGEST_REASON, links: [{ href: `${siteUrl}/settings`, label: 'Email settings' }] });
const sigText = (area, siteUrl) => block(area, siteUrl).text;
/** The digest's words (plain text, and the branded layout when it is on). */
const DIGEST_REASON = 'You get this because you are a Super Admin of the Indie Film Collective.';
export function renderDigest(rows, { day, siteUrl, v2, area = {} }) {
  const total = rows.reduce((n, r) => n + r.sent, 0);
  const subject = `Email digest for ${day}: ${total} sent`;
  const line = (r) => `${r.number} · ${r.name}: sent ${r.sent}, delivered ${r.delivered}, opened ${r.opened}, clicked ${r.clicked}, bounced ${r.bounced}, spam ${r.complained}`;
  const note = 'Opens can be counted by Apple Mail’s privacy protection when the person never opened the email, so a high open count can be inflated; clicks are the reliable signal.';
  const where = `${siteUrl}/admin?tab=members`;
  const text = [`In the last 24 hours, ${total} onboarding email${total === 1 ? '' : 's'} went out.`, '', ...rows.map(line), '', note, '', `See the cards: ${where}`].join('\n');
  if (v2) {
    const html = brandedEmail({ lang: 'en', siteUrl, subject, heading: 'Your daily email *digest*', preheader: `${total} sent`,
      blocks: [{ p: `In the last 24 hours, ${total} onboarding email${total === 1 ? '' : 's'} went out.` }, ...rows.map((r) => ({ p: line(r) })),
        { small: note }, { button: { href: where, label: 'Open the sign-up cards' } }],
      footer: { note: DIGEST_REASON, settingsUrl: `${siteUrl}/settings` }, area });
    return { subject, html: html.html, text: `${text}\n\n${sigText(area, siteUrl)}` };
  }
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const html = `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#1d1b18"><p>${esc(`In the last 24 hours, ${total} onboarding email${total === 1 ? '' : 's'} went out.`)}</p><ul>${rows.map((r) => `<li>${esc(line(r))}</li>`).join('')}</ul><p style="font-size:12px;color:#6b665c">${esc(note)}</p><p><a href="${esc(where)}">Open the sign-up cards</a></p>${block(area, siteUrl).html}</body></html>`;
  return { subject, html, text: `${text}\n\n${sigText(area, siteUrl)}` };
}

/** Every Super Admin's own address, from the data. */
export async function digestRecipients(env) {
  const { results } = await env.DB.prepare(`select id, email, display_name from profiles
    where platform_role = 'super_admin' and deleted_at is null and email is not null and email <> '' order by id`).all();
  return results;
}

/** The job. Answers counts only. */
export async function runEmailDigest(env, at = new Date(), { siteUrl = '' } = {}) {
  if (!(await emailInsightsOn(env))) return { status: 200, body: { skipped: 'Email insights are switched off.' } };
  const day = at.toISOString().slice(0, 10);
  if (await env.DB.prepare('select 1 from email_digest_runs where day = ?1').bind(day).first()) return { status: 200, body: { skipped: 'Already sent today.' } };
  const rows = await digestCounts(env, at);
  if (!rows.length) return { status: 200, body: { skipped: 'Nothing was sent in the last 24 hours.' } };
  const to = await digestRecipients(env);
  if (!to.length) return { status: 200, body: { skipped: 'No Super Admin has an address.' } };
  // The day is claimed first, so a second run at the same time sends nothing.
  const claim = await env.DB.prepare('insert into email_digest_runs (day, recipients, sends, created_at) values (?1, 0, ?2, ?3) on conflict (day) do nothing')
    .bind(day, rows.reduce((n, r) => n + r.sent, 0), nowIso()).run();
  if (!claim.meta.changes) return { status: 200, body: { skipped: 'Already sent today.' } };
  const mail = renderDigest(rows, { day, siteUrl, v2: await emailTemplateV2On(env), area: signatureAreaOptions(env) });
  let sent = 0;
  for (const p of to) {
    // One email per Super Admin, to their own address only.
    const r = await sendTransactionalEmail(env, { kind: 'email-digest', to: { email: p.email, name: p.display_name || null },
      subject: mail.subject, html: mail.html, text: mail.text, tags: ['email-digest'] });
    if (r.outcome === 'sent') sent += 1;
    else console.error(`email-digest: not sent to one Super Admin. ${r.error ?? r.outcome}`);
  }
  await env.DB.prepare('update email_digest_runs set recipients = ?2 where day = ?1').bind(day, sent).run();
  console.log(`email-digest ${JSON.stringify({ day, emails: rows.length, recipients: sent })}`);
  return { status: 200, body: { day, emails: rows.length, recipients: sent } };
}
