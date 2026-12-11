/**
 * send-newsletter (server function; runs on the Cloudflare functions Worker like the others). Sends the waiting
 * newsletter emails through Brevo, never more than the daily cap (Admin, Newsletter; 280 by default, under Brevo's
 * free 300 a day). The scheduler Worker (cloudflare/scheduler) calls it every 10 minutes with the service role key;
 * a browser can't. Keys come from Admin, API keys (Brevo), then the server's own secrets.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { json } from '../_shared/http.ts';
import { keyReader } from '../_shared/keys.ts';
import { BREVO_KEY_NAMES, MAX_FAILURES_IN_A_ROW, readBrevoConfig, renderNewsletter, sendBrevoEmail, type NewsletterCard } from '../_shared/brevo.ts';
import { newsletterWords } from '../_shared/newsletterWords.ts';

interface Claimed { id: number; issueId: string; profileId: string | null; kind?: 'member' | 'visitor'; email?: string | null; intro?: boolean; isTest: boolean; subject: string; body: string; name: string | null; unsubscribeToken: string }

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, {});
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey || req.headers.get('Authorization') !== `Bearer ${serviceKey}`) return json({ error: 'Not allowed.' }, 401, {});
  const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });
  const cfg = readBrevoConfig(await keyReader(db, BREVO_KEY_NAMES, (n) => Deno.env.get(n)));
  if (!cfg) return json({ error: 'Not connected yet: Brevo. Save its keys in Admin, API keys.', connected: false }, 503, {});

  // The scheduler passes its public one-click unsubscribe address (cloudflare/scheduler: POST /newsletter/unsubscribe).
  let oneClick: string | null = null;
  try {
    const posted = (await req.json()) as { unsubscribeEndpoint?: unknown };
    if (typeof posted.unsubscribeEndpoint === 'string' && /^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9/_-]*$/.test(posted.unsubscribeEndpoint)) oneClick = posted.unsubscribeEndpoint;
  } catch { /* no body: page link only */ }
  const site = (Deno.env.get('APP_ORIGIN') ?? 'https://community.theindiefilmcollective.org').split(',')[0]!.trim().replace(/\/+$/, '');
  const { data, error } = await db.rpc('newsletter_claim_batch', { max_rows: 40 });
  if (error) return json({ error: error.message }, 500, {});
  const rows = ((data as { rows?: Claimed[] })?.rows ?? []);
  // The posts and events picked for each issue (file 57), copied when they were picked.
  const issueIds = [...new Set(rows.map((r) => r.issueId))];
  const { data: cardData, error: cardError } = issueIds.length ? await db.rpc('newsletter_issue_cards', { issues: issueIds }) : { data: {}, error: null };
  const cardsFor = (id: string): NewsletterCard[] => (((cardData ?? {}) as Record<string, NewsletterCard[]>)[id] ?? []);
  // Each reader's language (file 60): a member's choice in Settings, a visitor's from the page they signed up on.
  // If it can't be read (file 60 not run yet), everyone gets English, as before.
  const memberIds = [...new Set(rows.filter((r) => r.kind !== 'visitor' && r.profileId).map((r) => r.profileId!))];
  const visitorEmails = [...new Set(rows.filter((r) => r.kind === 'visitor' && r.email).map((r) => r.email!.toLowerCase()))];
  const langOf = new Map<string, string>();
  if (memberIds.length) {
    const { data: langs } = await db.from('account_settings').select('profile_id, language').in('profile_id', memberIds);
    for (const l of (langs ?? []) as Array<{ profile_id: string; language: string | null }>) if (l.language) langOf.set(`m:${l.profile_id}`, l.language);
  }
  if (visitorEmails.length) {
    const { data: langs } = await db.from('newsletter_subscribers').select('email, lang').in('email', visitorEmails);
    for (const l of (langs ?? []) as Array<{ email: string; lang: string | null }>) if (l.lang) langOf.set(`v:${l.email}`, l.lang);
  }
  let sent = 0; let failed = 0; let inARow = 0; let stopped: string | null = null;
  // Never send an issue without the posts and events it was meant to carry: if they can't be read, the run waits.
  if (cardError) stopped = `The newsletter's posts and events couldn't be read, so the emails wait for the next run. ${cardError.message}`.slice(0, 300);
  for (const row of rows) {
    if (stopped) { await db.rpc('newsletter_mark', { delivery: row.id, outcome: 'retry', error: stopped }); continue; }
    // A visitor's email comes with the row (file 56); a member's from their sign-in.
    let email: string | null | undefined = row.kind === 'visitor' ? row.email : null;
    if (row.kind !== 'visitor' && row.profileId) email = (await db.auth.admin.getUserById(row.profileId)).data.user?.email;
    if (!email) { await db.rpc('newsletter_mark', { delivery: row.id, outcome: 'failed', error: 'No email address on the account' }); failed++; continue; }
    const unsubscribeUrl = `${site}/newsletter/unsubscribe?token=${encodeURIComponent(row.unsubscribeToken)}`;
    const words = newsletterWords(row.kind === 'visitor' ? langOf.get(`v:${email.toLowerCase()}`) : langOf.get(`m:${row.profileId}`));
    const message = renderNewsletter({ subject: row.subject, body: row.body, name: row.name, unsubscribeUrl, isTest: row.isTest, kind: row.kind === 'visitor' ? 'visitor' : 'member', intro: Boolean(row.intro), cards: cardsFor(row.issueId), siteUrl: site, text: words.text, locale: words.locale, lang: words.lang });
    const oneClickUrl = oneClick ? `${oneClick}?token=${encodeURIComponent(row.unsubscribeToken)}` : null;
    const r = await sendBrevoEmail(fetch, cfg, { email, name: row.kind === 'visitor' ? null : row.name }, message, unsubscribeUrl, oneClickUrl);
    if (r.outcome === 'sent') { await db.rpc('newsletter_mark', { delivery: row.id, outcome: 'sent', message_id: r.messageId }); sent++; inARow = 0; }
    else {
      await db.rpc('newsletter_mark', { delivery: row.id, outcome: r.outcome, error: r.error });
      if (r.outcome === 'failed') { failed++; inARow++; }
      if (r.stop) stopped = r.error;
      else if (inARow >= MAX_FAILURES_IN_A_ROW) stopped = `${inARow} emails in a row were refused, so the rest wait. Last answer: ${r.error}`.slice(0, 300);
    }
  }
  return json({ claimed: rows.length, sent, failed, stopped, reason: (data as { reason?: string })?.reason ?? null }, 200, {});
});
