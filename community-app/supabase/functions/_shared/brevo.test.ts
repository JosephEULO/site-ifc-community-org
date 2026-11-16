import { describe, expect, it, vi } from 'vitest';
import { MEMBER_INTRO, NEWSLETTER_TEXT_EN, readBrevoConfig, renderConfirmEmail, renderNewsletter, sendBrevoEmail, unsubscribeHeaders, VISITOR_FOOTER, type NewsletterCard } from './brevo';

const CFG = { apiKey: 'xkeysib-test', senderEmail: 'news@example.test', senderName: 'Indie Film Collective' };
const UNSUB = 'https://site.test/newsletter/unsubscribe?token=abc';

describe('newsletter email', () => {
  it('escapes the text, keeps paragraphs and turns https addresses into links', () => {
    const e = renderNewsletter({ subject: 'News', body: 'Hello <b>all</b>.\nSecond line.\n\nSee https://example.test/a?x=1&y=2.', unsubscribeUrl: UNSUB });
    expect(e.html).toContain('Hello &lt;b&gt;all&lt;/b&gt;.<br>Second line.');
    expect(e.html).toContain('<a href="https://example.test/a?x=1&amp;y=2" style="color:#8a6d1f">https://example.test/a?x=1&amp;y=2</a>.');
    expect(e.html).not.toContain('<b>');
    expect(e.html).toContain(UNSUB.replace('&', '&amp;'));
    expect(e.text).toContain(`Unsubscribe: ${UNSUB}`);
    expect(e.text).toContain('Turn it off any time in your settings');
    expect(e.html).toContain('or turn it off any time in your settings');
    expect(e.subject).toBe('News');
    expect(renderNewsletter({ subject: 'News', body: 'x', unsubscribeUrl: UNSUB, isTest: true }).subject).toBe('[Test] News');
  });

  it('never links javascript or plain http addresses', () => {
    const e = renderNewsletter({ subject: 'S', body: 'javascript:alert(1) http://plain.test', unsubscribeUrl: UNSUB });
    expect(e.html).not.toMatch(/href="(javascript|http:)/);
  });

  it('gives visitors their own footer, with no Settings, and opens a member\'s first issue with the intro', () => {
    const v = renderNewsletter({ subject: 'News', body: 'Hi', unsubscribeUrl: UNSUB, kind: 'visitor', intro: true });
    expect(v.html).toContain(VISITOR_FOOTER);
    expect(v.html).not.toMatch(/settings/i);
    expect(v.text).not.toMatch(/settings/i);
    expect(v.html).not.toContain('member of the Indie Film Collective');
    const first = renderNewsletter({ subject: 'News', body: 'Hi', unsubscribeUrl: UNSUB, intro: true });
    expect(first.html.indexOf(MEMBER_INTRO)).toBeLessThan(first.html.indexOf('<h1'));
    expect(first.text.startsWith(MEMBER_INTRO)).toBe(true);
    expect(renderNewsletter({ subject: 'News', body: 'Hi', unsubscribeUrl: UNSUB }).html).not.toContain(MEMBER_INTRO);
  });

  it('opens with the logo on the dark band, with a text fallback when pictures are blocked', () => {
    const e = renderNewsletter({ subject: 'News', body: 'Hi', unsubscribeUrl: UNSUB, siteUrl: 'https://site.test/' });
    expect(e.html).toContain('bgcolor="#14120f"');
    expect(e.html).toContain('border-bottom:3px solid #c8a24a');
    expect(e.html).toMatch(/<img src="https:\/\/site\.test\/email\/ifc-logo\.png" width="180" height="61" alt="Indie Film Collective" style="[^"]*color:#c8a24a/);
    expect(e.html).toContain('<a href="https://site.test" style="text-decoration:none">');
    // Table layout, at most 600px, with a phone rule.
    expect(e.html).toContain('max-width:600px');
    expect(e.html).toContain('@media (max-width:480px)');
    // No double quote inside a style, which would end the attribute early.
    for (const style of e.html.match(/style="[^"]*"/g) ?? []) expect(style).not.toMatch(/style="[^"]*"[^ >]/);
    expect(e.html).not.toContain('"Times');
  });

  const CARDS: NewsletterCard[] = [
    { kind: 'event', id: 'e1', title: 'Shoot With What You Got', summary: 'A free workshop.', where: 'Brooklyn', date: '2026-11-22T19:00:00Z', image: null, colour: '#2b4a6f', link: '/events/e1' },
    { kind: 'post', id: 'p1', title: 'Low Tide <wrapped>', summary: 'Three weekends in Ocean City.', by: 'Maya Rivera', date: '2026-11-10T15:00:00Z', image: 'https://cdn.test/still.jpg', link: '/posts/p1' },
    { kind: 'post', id: 'p2', title: 'Bad link', date: '2026-11-11T15:00:00Z', image: 'http://insecure.test/a.jpg', link: 'javascript:alert(1)' },
  ];
  it('shows posts and events as cards: the event date tile in the community\'s time, Read and RSVP buttons to the site', () => {
    const e = renderNewsletter({ subject: 'News', body: 'Hi', unsubscribeUrl: UNSUB, siteUrl: 'https://site.test', cards: CARDS });
    expect(e.html.indexOf('From the community')).toBeLessThan(e.html.indexOf('Coming up'));
    expect(e.html).toContain('bgcolor="#c62f2a"');
    expect(e.html).toContain('>NOV</div><div style="font-size:26px;font-weight:bold;line-height:1.1">22</div>');
    expect(e.html).toContain('Sun, Nov 22, 2:00 PM ET · Brooklyn');
    expect(e.html).toContain('href="https://site.test/events/e1" style="display:inline-block');
    expect(e.html).toContain('>RSVP</a>');
    expect(e.html).toContain('<img src="https://cdn.test/still.jpg" width="536" alt="Low Tide &lt;wrapped&gt;"');
    expect(e.html).toContain('By Maya Rivera · Nov 10');
    expect(e.html).toContain('>Read</a>');
    // Only https pictures, and only links on the site.
    expect(e.html).not.toContain('insecure.test');
    expect(e.html).not.toContain('javascript:');
    expect(e.html).toContain('bgcolor="#2b4a6f"');
    expect(e.text).toContain('Coming up\n- Shoot With What You Got\n  Sun, Nov 22, 2:00 PM ET · Brooklyn\n  A free workshop.\n  RSVP: https://site.test/events/e1');
    expect(e.text).toContain('  Read: https://site.test/posts/p1');
  });

  it('takes its words from one table, ready for other languages', () => {
    const text = { ...NEWSLETTER_TEXT_EN, read: 'Leer', rsvp: 'Confirmar', events: 'Próximamente', memberFooter: 'Recibes esto como miembro.' };
    const e = renderNewsletter({ subject: 'Noticias', body: 'Hola', unsubscribeUrl: UNSUB, cards: CARDS.slice(0, 2), text, locale: 'es-ES' });
    expect(e.html).toContain('>Confirmar</a>');
    expect(e.html).toContain('>Leer</a>');
    expect(e.html).toContain('Próximamente');
    expect(e.html).toContain('Recibes esto como miembro.');
    expect(e.html).toContain('>NOV</div>');
  });

  it('writes the confirm email with the link once, escaped', () => {
    const c = renderConfirmEmail('https://site.test/newsletter/confirm?token=ab&x=1');
    expect(c.subject).toBe('Confirm your sign-up for the Indie Film Collective newsletter');
    expect(c.html).toContain('href="https://site.test/newsletter/confirm?token=ab&amp;x=1"');
    expect(c.text).toContain('https://site.test/newsletter/confirm?token=ab&x=1');
    expect(c.text).toContain('works for 3 days');
  });

  it('needs the key and the sender', () => {
    expect(readBrevoConfig(() => undefined)).toBeNull();
    expect(readBrevoConfig((n) => ({ BREVO_API_KEY: 'k', BREVO_SENDER_EMAIL: 'a@b.co' } as Record<string, string>)[n])).toEqual({ apiKey: 'k', senderEmail: 'a@b.co', senderName: 'Indie Film Collective' });
  });
});

describe('sending through Brevo', () => {
  const email = renderNewsletter({ subject: 'S', body: 'B', unsubscribeUrl: UNSUB });
  it('sends with the key and an unsubscribe header', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ messageId: '<m1>' }), { status: 201 }));
    expect(await sendBrevoEmail(f as unknown as typeof fetch, CFG, { email: 'a@b.co', name: 'Ana' }, email, UNSUB)).toEqual({ outcome: 'sent', messageId: '<m1>' });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((init.headers as Record<string, string>)['api-key']).toBe('xkeysib-test');
    const body = JSON.parse(String(init.body));
    expect(body.headers['List-Unsubscribe']).toBe(`<${UNSUB}>`);
    expect(body.to).toEqual([{ email: 'a@b.co', name: 'Ana' }]);
  });
  it('sends a confirm email without unsubscribe headers', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ messageId: '<c1>' }), { status: 201 }));
    expect(await sendBrevoEmail(f as unknown as typeof fetch, CFG, { email: 'v@b.co' }, renderConfirmEmail('https://site.test/c'), null)).toEqual({ outcome: 'sent', messageId: '<c1>' });
    const body = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.headers).toBeUndefined();
    expect(body.tags).toEqual(['newsletter-confirm']);
    expect(body.to).toEqual([{ email: 'v@b.co' }]);
  });
  it('stops on a bad key or a full day, and fails only a refused address', async () => {
    const answer = (status: number) => vi.fn(async () => new Response(JSON.stringify({ message: 'no' }), { status })) as unknown as typeof fetch;
    expect(await sendBrevoEmail(answer(401), CFG, { email: 'a@b.co' }, email, UNSUB)).toMatchObject({ outcome: 'retry', stop: true });
    expect(await sendBrevoEmail(answer(429), CFG, { email: 'a@b.co' }, email, UNSUB)).toMatchObject({ outcome: 'retry', stop: true });
    expect(await sendBrevoEmail(answer(400), CFG, { email: 'a@b.co' }, email, UNSUB)).toMatchObject({ outcome: 'failed' });
  });
  it('a sender problem stops the run and keeps every email queued', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ code: 'invalid_parameter', message: 'Sender is not valid' }), { status: 400 })) as unknown as typeof fetch;
    expect(await sendBrevoEmail(f, CFG, { email: 'a@b.co' }, email, UNSUB)).toMatchObject({ outcome: 'retry', stop: true });
    const recipient = vi.fn(async () => new Response(JSON.stringify({ code: 'invalid_parameter', message: 'email is not valid in to' }), { status: 400 })) as unknown as typeof fetch;
    expect(await sendBrevoEmail(recipient, CFG, { email: 'a@b.co' }, email, UNSUB)).toMatchObject({ outcome: 'failed' });
  });
  it('sends one-click unsubscribe headers when there is a one-click address', async () => {
    expect(unsubscribeHeaders(UNSUB, 'https://sched.test/newsletter/unsubscribe?token=abc')).toEqual({
      'List-Unsubscribe': `<https://sched.test/newsletter/unsubscribe?token=abc>, <${UNSUB}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
    expect(unsubscribeHeaders(UNSUB)).toEqual({ 'List-Unsubscribe': `<${UNSUB}>` });
  });
});
