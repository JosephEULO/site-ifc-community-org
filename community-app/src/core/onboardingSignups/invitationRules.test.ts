/** admin_card_v2's rules: the status map, "x of 8", the agreement states, engagement order, filters and the sequences. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emailStatus, STATUS_LOOK, untrackedDate } from './emailStatus';
import { linkLabel, zoneName } from './format';
import { RESENDABLE_EMAILS, SEQUENCES } from './sequences';
import { agreementState, engagement, matchesFilter, needsAttention, onboardingProgress } from './summary';
import { SERIES_EMAILS, type OnboardingSignup, type SeriesEmailEvents } from './types';

const mail = (e: Partial<SeriesEmailEvents> = {}): SeriesEmailEvents => ({ sent: [], delivered: [], opened: [], clicks: [], bounce: null, complained: null, unsubscribed: null, ...e });
const T = '2026-12-18T15:00:00.000Z';
const card = (p: Partial<OnboardingSignup> = {}): OnboardingSignup => ({ id: 'x', email: 'a@example.test', firstName: 'Alex', lastName: 'Rivera', role: 'Director', roleOther: null, country: 'US', state: 'New Jersey', city: 'Newark', workLink: null, whyJoining: [], status: 'new', invitedAt: null, inviteCount: 0, joinedAt: null, createdAt: T, ...p });
const one = SEQUENCES[0]!.emails[1]!; const zero = SEQUENCES[0]!.emails[0]!;

describe('email status', () => {
  it('follows the strength order: bounced, spam, clicked, opened, delivered, sent', () => {
    expect(emailStatus(one, mail({ sent: [T], clicks: [{ link: null, at: T }], bounce: { kind: 'hard', at: T } }), card())).toBe('bounced');
    expect(emailStatus(one, mail({ sent: [T], complained: T, clicks: [{ link: null, at: T }] }), card())).toBe('complained');
    expect(emailStatus(one, mail({ sent: [T], opened: [T], clicks: [{ link: null, at: T }] }), card())).toBe('clicked');
    expect(emailStatus(one, mail({ sent: [T], delivered: [T], opened: [T] }), card())).toBe('opened');
    expect(emailStatus(one, mail({ sent: [T], delivered: [T] }), card())).toBe('delivered');
    expect(emailStatus(one, mail({ sent: [T] }), card())).toBe('sent');
  });
  it('an invite RECORDED as sent before tracking is "untracked"; an email with no sender is "Not set up", never Scheduled', () => {
    expect(emailStatus(one, undefined, card({ invitedAt: T, inviteSentAt: T }))).toBe('untracked');
    expect(untrackedDate('1', card({ invitedAt: '2026-12-01T00:00:00.000Z', inviteSentAt: T }))).toBe(T);
    expect(emailStatus(one, undefined, card())).toBe('not_sent');
    for (const e of SEQUENCES.flatMap((s) => s.emails).filter((x) => !x.sender)) expect(emailStatus(e, undefined, card({ invitedAt: T, inviteSentAt: T }))).toBe('not_set_up');
  });
  it('Dec 20, 2026 fix: nothing reads "Sent" without a record (invitedAt alone, or the sign-up date for email 0)', () => {
    // An invited card with no recorded send (brought over with no email behind it) is not sent.
    expect(emailStatus(one, undefined, card({ status: 'invited', invitedAt: T }))).toBe('not_sent');
    expect(emailStatus(one, undefined, card({ status: 'invited', invitedAt: T, inviteSentAt: null }))).toBe('not_sent');
    // Email 0 (the website's confirmation) is never assumed from the sign-up date: Not sent until Brevo reports it.
    expect(emailStatus(zero, undefined, card())).toBe('not_sent');
    expect(emailStatus(zero, undefined, card({ invitedAt: T, inviteSentAt: T }))).toBe('not_sent');
    expect(untrackedDate('0', card())).toBeNull();
    expect(emailStatus(zero, mail({ sent: [T] }), card())).toBe('sent');
    expect(emailStatus(zero, mail({ sent: [T], delivered: [T] }), card())).toBe('delivered');
    expect(emailStatus(zero, mail({ bounce: { kind: 'hard', at: T } }), card())).toBe('bounced');
  });
  it('colours: gray not sent, amber scheduled, blue sent, green delivered/opened/clicked, red failed', () => {
    expect([STATUS_LOOK.not_sent.tone, STATUS_LOOK.not_set_up.tone, STATUS_LOOK.scheduled.tone, STATUS_LOOK.sent.tone, STATUS_LOOK.delivered.tone, STATUS_LOOK.opened.tone, STATUS_LOOK.clicked.tone, STATUS_LOOK.bounced.tone])
      .toEqual(['gray', 'gray', 'amber', 'blue', 'green', 'green', 'green', 'red']);
  });
});

describe('summary', () => {
  it('"x of 8" counts all eight onboarding emails, the recorded untracked invite included', () => {
    // Dec 20, 2026: a sign-up alone is not a sent confirmation, and invitedAt alone is not a sent invite.
    expect(onboardingProgress(card())).toEqual({ done: 0, total: 8 });
    expect(onboardingProgress(card({ status: 'invited', invitedAt: T }))).toEqual({ done: 0, total: 8 });
    expect(onboardingProgress(card({ invitedAt: T, inviteSentAt: T }))).toEqual({ done: 1, total: 8 });
    expect(onboardingProgress(card({ invitedAt: T, inviteSentAt: T, emails: { 0: mail({ sent: [T] }) } }))).toEqual({ done: 2, total: 8 });
    expect(onboardingProgress(card({ emails: { A: mail({ sent: [T] }) } }))).toEqual({ done: 0, total: 8 });
    expect(onboardingProgress(card({ emails: { 0: mail({ sent: [T], bounce: { kind: 'hard', at: T } }) } }))).toEqual({ done: 1, total: 8 });
  });
  it('agreement: accepted, update required, pending, couldn’t check', () => {
    const site = { countryName: null, regionCode: null, placeLabel: null, roles: [], policies: [], consentAt: T };
    expect(agreementState({ ...site, consent: 'launch-v2' })).toBe('accepted');
    expect(agreementState({ ...site, consent: 'launch-v1' })).toBe('update_required');
    expect(agreementState({ ...site, consent: null })).toBe('pending');
    expect(agreementState(null)).toBe('unknown');
    expect(agreementState(undefined)).toBe('unknown');
  });
  it('engagement: a failure first, then clicked, opened, delivered, sent, none', () => {
    expect(engagement(card({ emails: { 0: mail({ bounce: { kind: 'hard', at: T } }), 1: mail({ clicks: [{ link: null, at: T }] }) } }))).toBe('failed');
    expect(engagement(card({ emails: { 0: mail({ opened: [T] }), 1: mail({ clicks: [{ link: null, at: T }] }) } }))).toBe('clicked');
    expect(engagement(card({ invitedAt: T, inviteSentAt: T }))).toBe('sent');
    expect(engagement(card())).toBe('none');
    expect(engagement(card({ invitedAt: T }))).toBe('none');
  });
  it('filters: archived only under Archived; Referred; Needs attention', () => {
    const archived = card({ archivedAt: T });
    expect(matchesFilter(archived, 'all')).toBe(false);
    expect(matchesFilter(archived, 'archived')).toBe(true);
    expect(matchesFilter(card({ referral: { status: 'referred', profile: { id: 'm', handle: 'h', displayName: 'Maya Chen', avatar: { from: '#000000', to: '#000000', alt: 'x' } } } }), 'referred')).toBe(true);
    expect(matchesFilter(card({ referral: { status: 'unrecognised' } }), 'referred')).toBe(false);
    expect(needsAttention(card({ website: { consent: null, consentAt: null, countryName: null, regionCode: null, placeLabel: null, roles: [], policies: [] } }))).toBe(true);
    expect(needsAttention(card({ website: null }))).toBe(false);
  });
});

describe('sequences', () => {
  it('match the data service’s series and resend list', () => {
    expect(SEQUENCES.flatMap((s) => s.emails.map((e) => e.id))).toEqual([...SERIES_EMAILS]);
    const server = readFileSync(resolve(process.cwd(), 'cloudflare/data/src/modules/emailTracking.js'), 'utf8');
    expect(server).toContain("export const SERIES = ['0', '1', '2', '3', '4', '5', '6', '7', 'A', 'B', 'C'];");
    const card = readFileSync(resolve(process.cwd(), 'cloudflare/data/src/modules/invitationCard.js'), 'utf8');
    expect(card).toContain(`export const RESENDABLE = new Set([${[...RESENDABLE_EMAILS].map((e) => `'${e}'`).join(', ')}]);`);
  });
});

describe('format', () => {
  it('names the time zone and shortens links to host and path', () => {
    expect(zoneName(new Date(T))).toMatch(/\S+/);
    expect(linkLabel('https://example.test/join?invite=abc')).toBe('example.test/join');
    expect(linkLabel('https://example.test/')).toBe('example.test');
    expect(linkLabel(null)).toBeNull();
  });
});
