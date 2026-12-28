/**
 * Member card in the profile menu (Joey, 2026-12-02: "put a menu option in the members drop-down menu in the right corner
 * for their card ... let's just call it member card"), behind the member_card switch, which starts off. Demo backend.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { getMemberById } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { GROUP_OF_MODULE } from '@/core/modules/groups';
import { memberCardBaseUrl, memberCardUrl } from './memberCard';

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };

async function openMenu() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /Account menu/ }, W));
  return screen.findByRole('menu', undefined, W);
}

beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));
afterEach(() => { adminStore.setModule('member_card', false); vi.unstubAllEnvs(); });

describe('Member card address', () => {
  it('is unset until it is a plain https address, and drops a trailing slash', () => {
    expect(memberCardBaseUrl(undefined)).toBeNull();
    expect(memberCardBaseUrl('')).toBeNull();
    expect(memberCardBaseUrl('   ')).toBeNull();
    expect(memberCardBaseUrl('not a url')).toBeNull();
    expect(memberCardBaseUrl('http://card.example.org')).toBeNull();
    expect(memberCardBaseUrl('javascript:alert(1)')).toBeNull();
    expect(memberCardBaseUrl('https://user:pw@card.example.org')).toBeNull();
    expect(memberCardBaseUrl('https://card.example.org/?x=1')).toBeNull();
    expect(memberCardBaseUrl('https://card.example.org/#x')).toBeNull();
    expect(memberCardBaseUrl('https://card.example.org/')).toBe('https://card.example.org');
    expect(memberCardBaseUrl(' https://example.org/cards// ')).toBe('https://example.org/cards');
  });

  it("adds the member's handle, encoded", () => {
    expect(memberCardUrl('https://card.example.org', 'josepheulo72')).toBe('https://card.example.org/josepheulo72');
    expect(memberCardUrl('https://card.example.org', 'a b/c')).toBe('https://card.example.org/a%20b%2Fc');
  });
});

describe('Member card in the profile menu', () => {
  it('starts off, sits in the You group and has an Admin switch', () => {
    expect(MODULES_OFF_BY_DEFAULT.has('member_card')).toBe(true);
    expect(GROUP_OF_MODULE.get('member_card')).toBe(GROUP_OF_MODULE.get('report_bug'));
    expect(COMMUNITY_MODULES.some((m) => m.id === 'member_card')).toBe(true);
  });

  it('switch off: the menu has no Member card', { timeout: 20000 }, async () => {
    vi.stubEnv('VITE_MEMBER_CARD_URL', 'https://card.example.org');
    renderAt('/', 'member');
    const menu = await openMenu();
    expect(within(menu).queryByRole('menuitem', { name: /Member card/ })).not.toBeInTheDocument();
  });

  it("switch on: opens the member's own card in a new tab", { timeout: 20000 }, async () => {
    vi.stubEnv('VITE_MEMBER_CARD_URL', 'https://card.example.org/');
    adminStore.setModule('member_card', true);
    renderAt('/', 'member');
    const menu = await openMenu();
    const link = within(menu).getByRole('menuitem', { name: /Member card/ });
    const me = await getMemberById('m-maya');
    expect(link).toHaveAttribute('href', `https://card.example.org/${encodeURIComponent(me!.handle)}`);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAccessibleName(/opens in a new tab/);
  });

  it('switch on, no card address yet: shows Soon and links nowhere', { timeout: 20000 }, async () => {
    vi.stubEnv('VITE_MEMBER_CARD_URL', '');
    adminStore.setModule('member_card', true);
    renderAt('/', 'member');
    const menu = await openMenu();
    const item = within(menu).getByRole('menuitem', { name: /Member card/ });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).not.toHaveAttribute('href');
    expect(within(item).getByText('Soon')).toBeInTheDocument();
  });
});
