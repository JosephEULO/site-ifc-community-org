/**
 * Short referral links (Joey, Nov 29, 2026: "EveryMember but can we simplify the refferal link? its too long..." and "Any
 * way we could just use the main domain I. The referral link?"), behind short_referral_links, which starts off. The mock
 * follows the data Worker (cloudflare/data/test/short-referral-links.test.mjs).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { buildViewer } from '@/core/api';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { MAIN_SITE_ORIGIN, shortReferralUrl } from '@/core/billing';
import * as billing from '@/core/billing/mockBilling';
import { InviteFriendsButton } from './InviteFriendsButton';
import { MembershipSection } from './MembershipSection';

const joseph = () => buildViewer('m-joseph');
const sam = () => buildViewer('m-sam');
const theo = () => buildViewer('m-theo');
const everyone = async () => {
  const s = await billing.getBillingSettings(joseph());
  if (!s) throw new Error('no settings');
  await billing.saveBillingSettings(joseph(), { ...s, referralLinksFor: 'everyone' });
};
const firstAccount = useSession.getState().accountId;
const wrap = (ui: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>
);

// Short referral links fold under Onboarding (nested switches), which starts off: these tests run with it on.
beforeEach(() => adminStore.setModule('onboarding', true));
afterEach(() => {
  adminStore.setModule('short_referral_links', false);
  adminStore.setModule('onboarding', false);
  useSession.setState({ accountId: firstAccount });
  vi.unstubAllGlobals();
});

describe('the short_referral_links switch', () => {
  it('is its own module, in Outreach, and starts off', () => {
    expect(COMMUNITY_MODULES.some((m) => m.id === 'short_referral_links')).toBe(true);
    expect(MODULES_OFF_BY_DEFAULT.has('short_referral_links')).toBe(true);
    expect(adminStore.isModuleOn('short_referral_links')).toBe(false);
  });
});

describe('short codes in the preview', () => {
  it('off: a link is the long token only', async () => {
    await everyone();
    const made = await billing.createReferralLink(sam());
    expect(made.ok && made.value.shortCode).toBe(null);
  });

  it('on: the existing link keeps its counts and long token and gets the handle as its code; the code works in any case', async () => {
    await everyone();
    const first = await billing.createReferralLink(theo());
    if (!first.ok || !first.value.token) throw new Error('no link');
    await billing.referralClick(first.value.token);
    adminStore.setModule('short_referral_links', true);
    const got = await billing.createReferralLink(theo());
    expect(got.ok && got.value).toMatchObject({ id: first.value.id, shortCode: 'theo-marsh', clicks: 1 });
    expect(got.ok && got.value.token).toBeUndefined();
    expect(await billing.referralClick('Theo-Marsh')).toMatchObject({ valid: true });
    expect(await billing.referralClick(first.value.token)).toMatchObject({ valid: true });
    expect((await billing.getMyReferralLink(theo()))?.clicks).toBe(3);
  });
});

describe('the address', () => {
  it('uses the main domain on the community’s own address, and the site itself anywhere else', () => {
    expect(shortReferralUrl('joseph')).toBe(`${window.location.origin}/r/joseph`);
    vi.stubGlobal('location', { origin: 'https://community.theindiefilmcollective.org' });
    expect(shortReferralUrl('joseph')).toBe(`${MAIN_SITE_ORIGIN}/r/joseph`);
    expect(MAIN_SITE_ORIGIN).toBe('https://theindiefilmcollective.org');
  });
});

describe('where members find it', () => {
  it('switch off: no Invite friends button, and the card is today’s', async () => {
    await everyone();
    useSession.setState({ accountId: 'admin' });
    render(wrap(<><InviteFriendsButton /><MembershipSection memberId="m-joseph" /></>));
    expect(await screen.findByText('Your referral link')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Invite friends' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('short-referral-card')).not.toBeInTheDocument();
  });

  it('switch on: the card shows the whole short link with Copy link; Invite friends copies the same link', async () => {
    await everyone();
    adminStore.setModule('short_referral_links', true);
    useSession.setState({ accountId: 'admin' });
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(wrap(<><InviteFriendsButton /><MembershipSection memberId="m-joseph" /></>));
    fireEvent.click(await screen.findByRole('button', { name: 'Invite friends' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/r/joseph`));
    expect(await screen.findByText('Link copied. Paste it anywhere.')).toBeInTheDocument();
    const card = await screen.findByTestId('short-referral-card');
    await waitFor(() => expect(card.querySelector('input')?.value).toBe(`${window.location.origin}/r/joseph`));
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make a new link' })).not.toBeInTheDocument();
  });

  it('a member who already has a short link: Invite friends copies it straight away, making nothing new', async () => {
    await everyone();
    adminStore.setModule('short_referral_links', true);
    const made = await billing.createReferralLink(joseph());
    expect(made.ok && made.value.shortCode).toBe('joseph');
    useSession.setState({ accountId: 'admin' });
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(wrap(<InviteFriendsButton />));
    const button = await screen.findByRole('button', { name: 'Invite friends' });
    await waitFor(async () => expect((await billing.getMyReferralLink(joseph()))?.shortCode).toBe('joseph'));
    await new Promise((r) => setTimeout(r, 50));
    fireEvent.click(button);
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/r/joseph`);
    expect((await billing.getMyReferralLink(joseph()))?.id).toBe(made.ok ? made.value.id : 'none');
    expect(await screen.findByText('Link copied. Paste it anywhere.')).toBeInTheDocument();
  });
});
