/**
 * The Lab emails and their adapters. The preview adapter keeps what it's given; the Resend adapter is not
 * connected yet and must never call the network. Nothing here sends anything.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPreviewEmailAdapter, createResendAdapter, deliverOutbox, EMAIL_TEMPLATES, type OutboxRow, plainMessage, readResendConfig,
  renderEmail, RESEND_NOT_CONNECTED, resendRequest,
} from './email';

const SITE = 'https://community.example.test';

afterEach(() => vi.restoreAllMocks());

describe('Lab email templates', () => {
  it('greet by first name, link to the right page, and sign off as Joseph', () => {
    const received = renderEmail('lab_received', { firstName: 'Theo' }, { siteUrl: `${SITE}/` });
    expect(received.subject).toBe('We got your Indie Film Lab application');
    expect(received.text).toMatch(/^Hi Theo,/);
    expect(received.text).toContain(`${SITE}/lab/apply`);
    expect(received.text).toContain('Sending it doesn’t open the Lab yet.');
    expect(received.text).toContain('Joseph Eulo\nIndie Film Lab');
    expect(renderEmail('lab_received', { firstName: 'Theo', again: true }, { siteUrl: SITE }).subject).toBe('Your updated Indie Film Lab application is in');
    expect(renderEmail('lab_approved', {}, { siteUrl: SITE }).text).toMatch(/^Hi there,/);
    expect(renderEmail('lab_approved', { firstName: 'Nia' }, { siteUrl: SITE }).text).toContain(`Come on in: ${SITE}/lab`);
  });

  it('carry Joseph’s message to the applicant, set apart, and say plainly when access has ended', () => {
    const info = renderEmail('lab_info_requested', { firstName: 'Nia', message: 'Could you add a **link** to [your reel](https://vimeo.com/1)?' }, { siteUrl: SITE });
    expect(info.text).toContain('Could you add a link to your reel (https://vimeo.com/1)?');
    expect(info.html).toContain('<blockquote');
    expect(renderEmail('lab_declined', { firstName: 'Nia' }, { siteUrl: SITE }).subject).toBe('About your Indie Film Lab application');
    const ended = renderEmail('lab_declined', { firstName: 'Nia', wasApproved: true, message: 'We need to pause your place.' }, { siteUrl: SITE });
    expect(ended.subject).toBe('Your Indie Film Lab access has changed');
    expect(ended.text).toContain('your access to Indie Film Lab has ended');
    expect(ended.text).toContain('We need to pause your place.');
  });

  it('escape what members wrote in the HTML version, and say the emails can’t be switched off', () => {
    const e = renderEmail('lab_declined', { firstName: '<b>Theo</b>', message: '<script>alert(1)</script>' }, { siteUrl: SITE });
    expect(e.html).not.toContain('<script>');
    expect(e.html).toContain('&lt;script&gt;');
    expect(e.html).not.toContain('<b>Theo</b>');
    for (const t of EMAIL_TEMPLATES) expect(renderEmail(t, {}, { siteUrl: SITE }).text).toContain('can’t be switched off');
  });

  it('read plainly, with none of the filler an assistant might add', () => {
    for (const t of EMAIL_TEMPLATES) {
      for (const data of [{}, { again: true }, { wasApproved: true, message: 'x' }]) {
        const { text } = renderEmail(t, data, { siteUrl: SITE });
        expect(text).not.toMatch(/\bdelve\b|I hope this (email|message) finds you|don't hesitate|do not hesitate|journey|exciting opportunity|thrilled|we are pleased to inform/i);
        expect(text).not.toMatch(/—/);
      }
    }
  });

  it('turn editor marks into plain text', () => {
    expect(plainMessage('_Please_ add **one** link.\n\n\n\n> quoted')).toBe('Please add one link.\n\nquoted');
    expect(plainMessage(null)).toBe('');
  });
});

describe('the preview adapter (local outbox mock)', () => {
  it('keeps every email in order and sends nothing', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const adapter = createPreviewEmailAdapter();
    expect(adapter.connected).toBe(false);
    expect(adapter.label).toMatch(/never sent/);
    const rows: OutboxRow[] = [
      { id: 1, template: 'lab_received', profileId: 'm-theo', data: { firstName: 'Theo' }, status: 'queued' },
      { id: 2, template: 'lab_approved', profileId: 'm-theo', data: { firstName: 'Theo' }, status: 'sent' },
      { id: 3, template: 'lab_approved', profileId: 'm-gone', data: {}, status: 'queued' },
      { id: 4, template: 'lab_info_requested', profileId: 'm-nia', data: { firstName: 'Nia', message: 'Add a link.' }, status: 'queued' },
    ];
    const results = await deliverOutbox(rows, { adapter, siteUrl: SITE, addressFor: (id) => (id === 'm-gone' ? null : `${id}@example.test`) });
    expect(results).toEqual([
      { id: 1, outcome: 'sent', providerId: 'preview-1' },
      { id: 3, outcome: 'cancelled', error: 'No address for this member.' },
      { id: 4, outcome: 'sent', providerId: 'preview-2' },
    ]);
    expect(adapter.delivered.map((e) => [e.to, e.template])).toEqual([['m-theo@example.test', 'lab_received'], ['m-nia@example.test', 'lab_info_requested']]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('the Resend adapter (not connected yet)', () => {
  it('reads its key from the environment only, and is not configured without both settings', () => {
    expect(readResendConfig(() => undefined)).toBeNull();
    expect(readResendConfig((k) => (k === 'RESEND_API_KEY' ? 're_test_not_real' : undefined))).toBeNull();
    const env: Record<string, string> = { RESEND_API_KEY: 're_test_not_real', EMAIL_FROM: 'Indie Film Lab <lab@example.test>' };
    expect(readResendConfig((k) => env[k])).toEqual({ apiKey: 're_test_not_real', from: 'Indie Film Lab <lab@example.test>' });
  });

  it('never calls the network: every email waits, labelled "Not connected yet: Resend"', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    for (const config of [null, { apiKey: 're_test_not_real', from: 'lab@example.test' }]) {
      const adapter = createResendAdapter(config);
      expect(adapter.connected).toBe(false);
      expect(adapter.label).toBe(RESEND_NOT_CONNECTED);
      expect(adapter.configured).toBe(Boolean(config));
      const results = await deliverOutbox([{ id: 'a', template: 'lab_approved', profileId: 'p', data: {}, status: 'queued' }], { adapter, siteUrl: SITE, addressFor: () => 'p@example.test' });
      expect(results).toEqual([{ id: 'a', outcome: 'waiting', error: RESEND_NOT_CONNECTED }]);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('knows the request it will make once connected (key in the header only)', () => {
    const email = { to: 'theo@example.test', template: 'lab_approved' as const, ...renderEmail('lab_approved', { firstName: 'Theo' }, { siteUrl: SITE }) };
    const r = resendRequest({ apiKey: 're_test_not_real', from: 'lab@example.test', replyTo: 'joseph@example.test' }, email);
    expect(r.url).toBe('https://api.resend.com/emails');
    expect((r.init.headers as Record<string, string>).Authorization).toBe('Bearer re_test_not_real');
    const body = JSON.parse(String(r.init.body));
    expect(body).toMatchObject({ from: 'lab@example.test', to: ['theo@example.test'], reply_to: 'joseph@example.test', subject: 'You’re in: welcome to Indie Film Lab' });
    expect(String(r.init.body)).not.toContain('re_test_not_real');
  });
});

describe('membership emails (milestone 6)', () => {
  it('trial ending names the date and tier; payment failed says until when access stays; both link to Manage billing', () => {
    const trial = renderEmail('trial_ending', { firstName: 'Maya', tier: 'talent', trialEnd: '2026-11-20T15:00:00Z' }, { siteUrl: 'https://community.example.org' });
    expect(trial.subject).toBe('Your free trial ends in 3 days');
    expect(trial.text).toContain('Your free Collective+ Talent trial ends on Friday, November 20.');
    expect(trial.text).toContain('https://community.example.org/settings#membership');
    expect(trial.text).toContain('The Indie Film Collective');
    expect(trial.text).not.toContain('Indie Film Lab');
    const failed = renderEmail('payment_failed', { firstName: 'Maya', graceUntil: '2026-11-25T15:00:00Z' }, { siteUrl: 'https://community.example.org/' });
    expect(failed.text).toContain('You keep everything until Wednesday, November 25.');
    expect(failed.html).toContain('<a href="https://community.example.org/settings#membership">');
  });
});

describe('milestone 7 emails', () => {
  it('a member invite carries its one-time link, made at send time, and says it works once for 7 days', async () => {
    const { renderEmail: render, deliverOutbox: deliver } = await import('./email');
    const e = render('member_invite', { firstName: 'Nia', inviterName: 'Joseph Eulo', inviteUrl: `${SITE}/accept-invite?code=abc` }, { siteUrl: SITE });
    expect(e.subject).toBe('You’re invited to the Indie Film Collective');
    expect(e.text).toContain(`${SITE}/accept-invite?code=abc`);
    expect(e.text).toMatch(/works once and for 7 days/);
    const sent: string[] = [];
    const adapter = { name: 'resend' as const, connected: true, label: 'test', send: async (m: { text: string }) => { sent.push(m.text); return { ok: true as const, providerId: 'x' }; } };
    const rows = [
      { id: 1, template: 'member_invite' as const, profileId: 'p1', data: { firstName: 'Nia' }, status: 'queued' as const },
      { id: 2, template: 'member_invite' as const, profileId: 'p2', data: {}, status: 'queued' as const },
    ];
    const out = await deliver(rows, { adapter, siteUrl: SITE, addressFor: (id) => `${id}@example.test`, prepare: (r) => (r.profileId === 'p1' ? { ...r.data, inviteUrl: `${SITE}/accept-invite?code=fresh` } : null) });
    expect(out.map((r) => r.outcome)).toEqual(['sent', 'cancelled']);
    expect(sent[0]).toContain('/accept-invite?code=fresh');
    expect(sent[0]).toContain('works once and for 7 days');
  });

  it('team emails point to Admin and keep the member’s words short', async () => {
    const { renderEmail: render } = await import('./email');
    const bug = render('bug_report', { firstName: 'Mo', reporterName: 'Ana', what: 'x'.repeat(400), whereSeen: 'Settings' }, { siteUrl: SITE });
    expect(bug.subject).toBe('Bug report from Ana');
    expect(bug.text).toContain(`${SITE}/admin?tab=support`);
    expect(bug.text).not.toContain('x'.repeat(301));
    const alert = render('health_alert', { firstName: 'Joey', alerts: ['No nightly backup has been recorded yet.'] }, { siteUrl: SITE });
    expect(alert.text).toContain('- No nightly backup has been recorded yet.');
  });
});

describe('the weekly summary (milestone 8)', () => {
  it('lists the week’s posts and coming events, links to Discover, and says how to switch it off', () => {
    const email = renderEmail('weekly_digest', {
      firstName: 'Maya', posts: [{ id: 'p1', excerpt: 'Our short got into **Tribeca**!' }],
      events: [{ id: 'e1', title: 'Lighting workshop', startsAt: '2026-11-19T23:00:00Z', location: 'Brooklyn, NY' }],
    }, { siteUrl: SITE });
    expect(email.subject).toBe('This week in the Indie Film Collective');
    expect(email.text).toContain('Our short got into Tribeca! https://');
    expect(email.text).toContain('Lighting workshop, Thursday, November 19, Brooklyn, NY');
    expect(email.text).toContain('/discover');
    expect(email.text).toContain('Email summary is set to Weekly');
  });
});

describe('guide emails (milestone 9b)', () => {
  it('carry the guide’s words, sign as the AI guide, and end with a one-click unsubscribe', () => {
    const email = renderEmail('guide_welcome', {
      firstName: 'Nia', guideName: 'Reel Guide', message: 'Hi Nia, welcome to the Collective. The **Lounge** is a good first stop.',
      unsubscribeUrl: `${SITE}/unsubscribe?token=abc`,
    }, { siteUrl: SITE });
    expect(email.subject).toBe('Welcome to the Indie Film Collective');
    expect(email.text).toContain('Hi Nia, welcome to the Collective. The Lounge is a good first stop.');
    expect(email.text).toContain('Reel Guide (AI)');
    expect(email.text).toContain('written by the Collective’s AI community guide, not a person');
    expect(email.text).toContain(`${SITE}/unsubscribe?token=abc`);
    // With the guide's AI tag switched off (Joey, 2026-11-14), the email drops it too.
    const plain = renderEmail('guide_welcome', { firstName: 'Nia', guideName: 'Reel Guide', guideAiTag: false, message: 'Hi Nia.' }, { siteUrl: SITE });
    expect(plain.text).toContain('Reel Guide\nThe Indie Film Collective’s community guide');
    expect(plain.text).not.toContain('(AI)');
    expect(plain.text).not.toContain('AI community guide');
    expect(email.listUnsubscribe).toBe(`${SITE}/unsubscribe?token=abc`);
    expect(renderEmail('guide_checkin', { firstName: 'Nia', message: 'Hi Nia.' }, { siteUrl: SITE }).subject).toMatch(/missed you/);
  });
});
