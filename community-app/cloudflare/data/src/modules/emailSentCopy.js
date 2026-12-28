// email_insights' "View sent copy" (EMAILSEND-003): what an onboarding email said when it went out, drawn again from what
// was kept (emailInsights.js recordSentCopy: the wording version and the first name, never a token or a link). The join
// link is a placeholder and every link, the unsubscribe link too, is turned off, so nothing in the copy can be followed.
// Super Admin only; 404 module_off while the switch is off or its row is missing (moduleGate.js SEEDED_OFF).
//   GET /admin/onboarding/email/sent-copy?signupId=&email=[&copyId=]   the card's copies of that email (newest first) and
//                                                                       the one asked for (default: the newest)
import { anyone } from '../policies.js';
import { json } from '../http.js';
import { switchedOff } from './onboardingShared.js';
import { emailInsightsOn } from './emailInsights.js';
import { SERIES } from './emailTracking.js';
import { renderInviteEmail, siteUrl } from './senders.js';
import { emailSignature } from '../emailLayout.js';
import { wordingLinks, wordingVersion } from './emailWording.js';
import { inertLinks } from './emailSendControls.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The placeholder join link a copy is drawn with: never a real token. */
export const COPY_JOIN_LINK = 'https://preview.invalid/join';

/** One kept copy drawn again, every link inert. */
export async function drawCopy(env, row) {
  let wording = null;
  if (row.wording_id) wording = (await wordingVersion(env, row.series, row.wording_id)) ?? null;
  const v2 = row.layout === 'v2';
  const e = renderInviteEmail(String(row.first_name ?? ''), COPY_JOIN_LINK, { v2, siteUrl: siteUrl(env), signature: v2 ? await emailSignature(env) : undefined, wording: wording?.id ? wording : null, links: wordingLinks(env), at: row.sent_at });
  return { subject: e.subject, html: inertLinks(e.html), text: String(e.text).replace(/https?:\/\/[^\s)]+/g, '[link turned off in the copy]') };
}

async function sentCopy({ env, actor, request }) {
  if (!actor.signedIn) return json({ error: 'Sign in first.' }, 401);
  if (actor.role !== 'super_admin') return json({ error: 'Only the Super Admin can do this.' }, 403);
  if (!(await emailInsightsOn(env))) return switchedOff();
  const q = new URL(request.url).searchParams;
  const signupId = String(q.get('signupId') ?? '');
  const series = String(q.get('email') ?? '');
  if (!UUID.test(signupId)) return json({ error: 'That sign-up can’t be found.' }, 400);
  if (!SERIES.includes(series)) return json({ error: 'That email doesn’t exist.' }, 400);
  const { results } = await env.DB.prepare(`select * from email_sent_copies where signup_id = ?1 and series = ?2
    order by sent_at desc limit 50`).bind(signupId, series).all();
  const copies = results.map((r) => ({ id: r.id, sentAt: r.sent_at, wordingVersion: r.wording_version }));
  const askedId = q.get('copyId');
  const row = askedId ? results.find((r) => r.id === askedId) : results[0];
  if (askedId && !row) return json({ error: 'That copy can’t be found.' }, 404);
  return json({ ok: true, email: series, copies, copy: row ? { id: row.id, sentAt: row.sent_at, wordingVersion: row.wording_version, ...(await drawCopy(env, row)) } : null });
}

export const emailSentCopyRoutes = [
  { method: 'GET', path: '/admin/onboarding/email/sent-copy', module: 'email_insights', allow: anyone, handler: sentCopy },
];
