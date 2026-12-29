/**
 * The warmer invite page (owner, Dec 14, 2026: the inviter's profile photo at the top and "<name> invited you to join them
 * at the Indie Film Collective"), behind invite_page_welcome, which starts off. Owner decision: with no photo, only the
 * warm headline shows, with no initials placeholder. Review of #80: the photo is the inviter's own community avatar
 * (design-system Avatar, xl, rounded square, primary-role outline), shown by the visitor card's rule. The mock follows the
 * data Worker (cloudflare/data/test/invite-page-welcome.test.mjs); its photo lookup is core/billing/mockInvitePhoto.ts.
 */
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildViewer } from '@/core/api';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { store } from '@/core/api/store';
import { useSession } from '@/core/auth/session';
import * as billing from '@/core/billing';
import { buildModuleCatalog } from '@/core/modules/catalog';
import { MODULE_GROUPS } from '@/core/modules/groups';
import { gateOf } from '@/core/modules/hierarchy';
import { ReferralLanding } from './ReferralLanding';

const PHOTO = 'https://media.example.test/pictures/member/m-theo/avatar/800/face.webp';
const PHOTO_400 = 'https://media.example.test/pictures/member/m-theo/avatar/400/face.webp';
const theo = () => buildViewer('m-theo');
const firstAccount = useSession.getState().accountId;
const theoBefore = store.byId('m-theo')!;

async function theoLink(): Promise<string> {
  const s = await billing.getBillingSettings(buildViewer('m-joseph'));
  if (!s) throw new Error('no settings');
  await billing.saveBillingSettings(buildViewer('m-joseph'), { ...s, referralLinksFor: 'everyone' });
  const made = await billing.createReferralLink(theo());
  if (!made.ok || !made.value.token) throw new Error('no link');
  return made.value.token;
}
const withPhoto = () => store.upsert({ ...theoBefore, avatar: { ...theoBefore.avatar, src: PHOTO } });
function openLink(token: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/r/${token}`]}><Routes><Route path="/r/:token" element={<ReferralLanding />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => useSession.setState({ accountId: 'visitor' }));
afterEach(() => {
  adminStore.setModule('invite_page_welcome', false);
  store.upsert(theoBefore);
  adminStore.setModule('role_colors', false);
  useSession.setState({ accountId: firstAccount });
});

describe('the invite_page_welcome switch', () => {
  it('is its own switch, starts off, has no gate, and is in the catalog both Super Admin areas read', () => {
    expect(COMMUNITY_MODULES.find((m) => m.id === 'invite_page_welcome')?.label).toBe('Invite page photo');
    expect(MODULES_OFF_BY_DEFAULT.has('invite_page_welcome')).toBe(true);
    expect(adminStore.isModuleOn('invite_page_welcome')).toBe(false);
    expect(gateOf('invite_page_welcome')).toBe(null);
    expect(MODULE_GROUPS.find((g) => g.moduleIds.includes('invite_page_welcome'))?.id).toBe(MODULE_GROUPS.find((g) => g.moduleIds.includes('short_referral_links'))?.id);
    expect(buildModuleCatalog().modules.find((m) => m.id === 'invite_page_welcome')).toMatchObject({ defaultOn: false, optIn: true, gate: null });
  });
});

describe('the invite page', () => {
  it('switch off: unchanged, the old headline and no photo, even for an inviter with a photo', async () => {
    withPhoto();
    const token = await theoLink();
    expect(await billing.referralClick(token)).toEqual({ valid: true, referrer: 'Theo Marsh' });
    openLink(token);
    expect(await screen.findByRole('heading', { level: 1, name: 'Theo Marsh invited you to the Indie Film Collective' })).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText(/A community of filmmakers, actors and crew/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Request an invite' })).toHaveAttribute('href', '/join');
  });

  it('switch on with a photo: his community avatar (xl, rounded square, primary-role outline) above the warm headline; body and button kept', async () => {
    withPhoto();
    adminStore.setModule('invite_page_welcome', true);
    adminStore.setModule('role_colors', true);
    const token = await theoLink();
    // Theo's roles are actor (1) and director (2): only the primary role id is sent.
    expect(await billing.referralClick(token)).toEqual({ valid: true, referrer: 'Theo Marsh', referrerPhoto: PHOTO_400, referrerRole: 'actor' });
    openLink(token);
    const heading = await screen.findByRole('heading', { level: 1, name: 'Theo Marsh invited you to join them at the Indie Film Collective' });
    const photo = screen.getByRole('img', { name: 'Theo Marsh' });
    expect(photo.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const frame = photo.querySelector('[data-role-color]') as HTMLElement;
    expect(frame).toHaveClass('rounded-[22%]', 'size-28');
    expect(frame.getAttribute('data-role-color')).toMatch(/^#|^rgb|^hsl/);
    expect(frame.style.boxShadow).toContain('3px');
    expect(photo.querySelector('img')).toHaveAttribute('src', PHOTO_400);
    expect(screen.getByText(/A community of filmmakers, actors and crew/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Request an invite' })).toHaveAttribute('href', '/join');
  });

  it('switch on without a photo: the warm headline only, and no avatar of any kind', async () => {
    adminStore.setModule('invite_page_welcome', true);
    const token = await theoLink();
    expect(await billing.referralClick(token)).toEqual({ valid: true, referrer: 'Theo Marsh' });
    openLink(token);
    expect(await screen.findByRole('heading', { level: 1, name: 'Theo Marsh invited you to join them at the Indie Film Collective' })).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByTestId('inviter-photo')).not.toBeInTheDocument();
    expect(screen.queryByText('TM')).not.toBeInTheDocument();
  });

  it('the preview finds the inviter by name, so when two members share it no photo is guessed', async () => {
    withPhoto();
    adminStore.setModule('invite_page_welcome', true);
    const token = await theoLink();
    store.upsert({ ...theoBefore, id: 'm-theo-twin', handle: 'theo-marsh-2', avatar: { ...theoBefore.avatar, src: PHOTO } });
    try {
      expect(await billing.referralClick(token)).toEqual({ valid: true, referrer: 'Theo Marsh' });
    } finally {
      store.reset();
    }
  });

  it('switch on: the photo follows the visitor card, so a members-only profile still shows it', async () => {
    withPhoto();
    adminStore.setModule('invite_page_welcome', true);
    const token = await theoLink();
    openLink(token);
    expect(await screen.findByRole('img', { name: 'Theo Marsh' })).toBeInTheDocument();
  });
});
