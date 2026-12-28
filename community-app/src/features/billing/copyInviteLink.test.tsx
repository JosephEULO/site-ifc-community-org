/**
 * "Copy my invite link" (copy_invite_link; owner, Dec 14, 2026): the welcome email's gold button opens
 * /copy-link/<code>, which shows https://theindiefilmcollective.org/r/<code> with Copy link and, where the browser has a
 * share sheet, Share. The switch starts off, and off the page is the app's Not found page. The mock follows the data Worker
 * (cloudflare/data/test/copy-invite-link.test.mjs).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildViewer } from '@/core/api';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import * as billing from '@/core/billing';
import { buildModuleCatalog } from '@/core/modules/catalog';
import { MODULE_GROUPS } from '@/core/modules/groups';
import { gateOf } from '@/core/modules/hierarchy';
import { CopyInviteLinkPage } from './CopyInviteLinkPage';

const firstAccount = useSession.getState().accountId;
const theo = () => buildViewer('m-theo');

/** Theo's live link, made through the mock (whose made-up tokens are shorter than the Worker's 43 characters). */
async function theoToken(): Promise<string> {
  const s = await billing.getBillingSettings(buildViewer('m-joseph'));
  if (!s) throw new Error('no settings');
  await billing.saveBillingSettings(buildViewer('m-joseph'), { ...s, referralLinksFor: 'everyone' });
  const made = await billing.createReferralLink(theo());
  if (!made.ok || !made.value.token) throw new Error('no link');
  return made.value.token;
}

function open(code: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/copy-link/${code}`]}><Routes><Route path="/copy-link/:code" element={<CopyInviteLinkPage />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

const realClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const realShare = Object.getOwnPropertyDescriptor(navigator, 'share');
function setClipboard(writeText: (s: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
}
function setShare(share: ((d: ShareData) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, 'share', { configurable: true, value: share });
}

beforeEach(() => useSession.setState({ accountId: 'visitor' }));
afterEach(() => {
  adminStore.setModule('copy_invite_link', false);
  if (realClipboard) Object.defineProperty(navigator, 'clipboard', realClipboard); else delete (navigator as { clipboard?: unknown }).clipboard;
  if (realShare) Object.defineProperty(navigator, 'share', realShare); else delete (navigator as { share?: unknown }).share;
  useSession.setState({ accountId: firstAccount });
});

describe('the copy_invite_link switch', () => {
  it('is its own switch, starts off, has no gate, sits with the invite switches, and is in the catalog both Super Admin areas read', () => {
    expect(COMMUNITY_MODULES.find((m) => m.id === 'copy_invite_link')?.label).toBe('Copy my invite link page');
    expect(MODULES_OFF_BY_DEFAULT.has('copy_invite_link')).toBe(true);
    expect(adminStore.isModuleOn('copy_invite_link')).toBe(false);
    expect(gateOf('copy_invite_link')).toBe(null);
    expect(MODULE_GROUPS.find((g) => g.moduleIds.includes('copy_invite_link'))?.id).toBe(MODULE_GROUPS.find((g) => g.moduleIds.includes('short_referral_links'))?.id);
    expect(buildModuleCatalog().modules.find((m) => m.id === 'copy_invite_link')).toMatchObject({ defaultOn: false, optIn: true, gate: null });
  });
});

describe('the code shape', () => {
  it('takes a short code (3 to 30) or a long token (43), letters, digits, _ and -, and nothing else', () => {
    for (const ok of ['abc', 'theo-marsh', 'Theo_Marsh', 'a'.repeat(30), 'A'.repeat(43)]) expect(billing.isInviteCodeShape(ok)).toBe(true);
    for (const bad of ['', 'ab', 'a'.repeat(31), 'a'.repeat(42), 'a'.repeat(44), 'theo marsh', 'theo/marsh', '../x', 'théo', '<b>', 'a%20b']) expect(billing.isInviteCodeShape(bad)).toBe(false);
  });
  it('the link is always the main domain', () => {
    expect(billing.inviteLinkFor('theo-marsh')).toBe('https://theindiefilmcollective.org/r/theo-marsh');
  });
});

describe('the Copy my invite link page', () => {
  it('switch off: the Not found page, even for a live code, and the check says so too', async () => {
    const token = await theoToken();
    expect(await billing.checkInviteLink(token)).toEqual({ on: false, valid: false });
    open(token);
    expect(await screen.findByRole('heading', { level: 1, name: 'That scene was cut' })).toBeInTheDocument();
    expect(screen.queryByTestId('invite-link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /copy link/i })).not.toBeInTheDocument();
  });

  it('valid code: shows the link large, signed out, and Copy link copies it and says Copied!', async () => {
    adminStore.setModule('copy_invite_link', true);
    const token = await theoToken();
    const clicksBefore = (await billing.getMyReferralLink(theo()))?.clicks;
    const writeText = vi.fn(() => Promise.resolve());
    setClipboard(writeText);
    setShare(undefined);
    open(token);
    const link = `https://theindiefilmcollective.org/r/${token}`;
    expect(await screen.findByRole('heading', { level: 1, name: 'Your invite link' })).toBeInTheDocument();
    expect(screen.getByTestId('invite-link')).toHaveTextContent(link);
    expect(screen.getByText(/Send it to the filmmakers you’d most love to work with\. Everyone who joins through it is connected to you\./)).toBeInTheDocument();
    // No share sheet, no Share button.
    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /copy link/i }));
    expect(writeText).toHaveBeenCalledWith(link);
    expect(await screen.findByRole('button', { name: /copied!/i })).toBeInTheDocument();
    // Nothing about Theo is shown, and opening the page counts no click.
    expect(screen.queryByText(/Theo/)).not.toBeInTheDocument();
    expect((await billing.getMyReferralLink(theo()))?.clicks).toBe(clicksBefore);
  });

  it('Share opens the share sheet with the words and the link', async () => {
    adminStore.setModule('copy_invite_link', true);
    const code = await theoToken();
    const share = vi.fn((_: ShareData) => Promise.resolve());
    setShare(share);
    open(code);
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }));
    expect(share).toHaveBeenCalledWith({ title: 'Join me on the Indie Film Collective', text: 'Join me on the Indie Film Collective', url: `https://theindiefilmcollective.org/r/${code}` });
  });

  it('clipboard refused: says how to copy it by hand and selects the link', async () => {
    adminStore.setModule('copy_invite_link', true);
    const token = await theoToken();
    setClipboard(() => Promise.reject(new Error('NotAllowedError')));
    open(token);
    fireEvent.click(await screen.findByRole('button', { name: /copy link/i }));
    expect(await screen.findByText('Your browser didn’t let us copy it. Tap and hold the link above to select it, then copy.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /copied!/i })).not.toBeInTheDocument();
    await waitFor(() => expect(window.getSelection()?.toString()).toBe(`https://theindiefilmcollective.org/r/${token}`));
    // The link stays on the page to copy by hand.
    expect(screen.getByTestId('invite-link')).toHaveTextContent(token);
  });

  it('no clipboard at all (an old browser): the same help', async () => {
    adminStore.setModule('copy_invite_link', true);
    const token = await theoToken();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    open(token);
    fireEvent.click(await screen.findByRole('button', { name: /copy link/i }));
    expect(await screen.findByText(/Tap and hold the link above/)).toBeInTheDocument();
  });

  it('malformed code: "This invite link isn’t valid", without asking the data service', async () => {
    adminStore.setModule('copy_invite_link', true);
    const spy = vi.spyOn(billing, 'checkInviteLink');
    open('not%20a%20code');
    expect(await screen.findByRole('heading', { level: 1, name: 'This invite link isn’t valid' })).toBeInTheDocument();
    expect(screen.queryByTestId('invite-link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /copy link/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('unknown code (the right shape, but no live link): "This invite link isn’t valid"', async () => {
    adminStore.setModule('copy_invite_link', true);
    expect(await billing.checkInviteLink('nobody-here')).toEqual({ on: true, valid: false });
    open('nobody-here');
    expect(await screen.findByRole('heading', { level: 1, name: 'This invite link isn’t valid' })).toBeInTheDocument();
    expect(screen.queryByTestId('invite-link')).not.toBeInTheDocument();
  });

  it('a turned-off link is not valid', async () => {
    adminStore.setModule('copy_invite_link', true);
    const token = await theoToken();
    await billing.revokeReferralLink(theo());
    expect(await billing.checkInviteLink(token)).toEqual({ on: true, valid: false });
  });
});
