/**
 * The onboarding invite email (file 67, Joey Nov 17): a short note with a button to the join page. The link only fills
 * in the join form from the person's sign-up card; they still confirm their own email to get in. Plain TypeScript with
 * no imports, checked by onboardingInvite.test.ts.
 */
export interface InviteEmail { subject: string; html: string; text: string }

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** The join page for a token, on the app's first allowed address. Null when there's no usable address or token. */
export function inviteLink(appOrigin: string | undefined, token: string): string | null {
  const origin = (appOrigin ?? '').split(',').map((s) => s.trim()).find((s) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(s));
  if (!origin || !/^[0-9a-f]{64}$/.test(token)) return null;
  return `${origin}/join?invite=${token}`;
}

export function renderInviteEmail(firstName: string, link: string): InviteEmail {
  const name = firstName.trim().slice(0, 60);
  const hi = name ? `Hi ${name},` : 'Hi,';
  const body = 'Thanks for signing up. Your spot in the Indie Film Collective is ready: actors, artists and filmmakers sharing work, crewing up and making films together.';
  const small = 'The link works for 30 days. It fills in the join form with what you told us; you choose your own password or sign in with Google. If this wasn’t you, ignore this email.';
  const url = escapeHtml(link);
  const html = [
    '<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f6f4ef;font-family:Georgia,serif;color:#1d1b18">',
    '<div style="max-width:600px;margin:0 auto;background:#ffffff;padding:32px;border-radius:8px">',
    `<p style="font-size:16px;line-height:1.6;margin:0 0 12px">${escapeHtml(hi)}</p>`,
    `<p style="font-size:16px;line-height:1.6;margin:0 0 20px">${escapeHtml(body)}</p>`,
    `<p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;background:#1d1b18;color:#ffffff;font-family:Arial,sans-serif;font-size:15px;text-decoration:none;padding:12px 20px;border-radius:6px">Join the Collective</a></p>`,
    `<p style="font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#6b665c">${escapeHtml(small)}</p>`,
    '</div></body></html>',
  ].join('');
  const text = `${hi}\n\n${body}\n\nJoin here: ${link}\n\n${small}`;
  return { subject: 'You’re invited to the Indie Film Collective', html, text };
}
