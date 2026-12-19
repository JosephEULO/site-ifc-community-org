/** Admin › Modules, Member levels (PLUS-001): the final level names, what each unlocks and which modules it opens. */
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';

const W = { timeout: 10000 };
function renderModules() {
  const router = createMemoryRouter(routes, { initialEntries: ['/admin?tab=modules'] });
  return render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}

describe('Admin › Modules, Member levels', () => {
  beforeEach(() => { useSession.setState({ accountId: 'admin' }); try { localStorage.clear(); } catch { /* none */ } });
  afterEach(() => { adminStore.replaceModules({ collective_plus: false }); adminStore.replaceModuleAccess({}); });

  it('lists every level by its final name, with what it unlocks; the ladder while Collective+ levels is off', async () => {
    renderModules();
    const card = await screen.findByRole('region', { name: 'Member levels' }, W);
    for (const name of ['Community', 'Collective+ Emerging', 'Collective+ Talent', 'Collective+ Creator', 'Collective+ Talent & Creator', 'Studio']) {
      expect(within(card).getByRole('heading', { level: 3, name })).toBeInTheDocument();
    }
    expect(within(card).getByText(/each level includes every level listed before it/)).toBeInTheDocument();
    expect(within(card).getByText(/Offered while Collective\+ levels is on/)).toBeInTheDocument();
    expect(within(card).getByText(/Unlocks: Member resources/)).toBeInTheDocument();
    expect(within(card).queryByText(/Storyteller|Filmmaker|Community Member/)).not.toBeInTheDocument();
    // The owner's list prices (Dec 19, 2026): shown, not charged.
    const price = (name: string) => within(within(card).getByRole('heading', { level: 3, name }).closest('li')!).getByText(/\/mo$/).textContent;
    expect([price('Collective+ Emerging'), price('Collective+ Talent'), price('Collective+ Creator'), price('Collective+ Talent & Creator'), price('Studio')])
      .toEqual(['$9.99/mo', '$19.99/mo', '$29.99/mo', '$39.99/mo', '$49.99/mo']);
  });

  it('follows the saved rules: a module set to Collective+ Creator and up is listed under that level', async () => {
    adminStore.setModuleAccess('jobs', { kind: 'min', tier: 'filmmaker', below: 'locked' });
    renderModules();
    const card = await screen.findByRole('region', { name: 'Member levels' }, W);
    const creator = within(card).getByRole('heading', { level: 3, name: 'Collective+ Creator' }).closest('li')!;
    expect(within(creator).getByText(/Modules open at this level beyond Community: .*Job board/)).toBeInTheDocument();
  });

  it('says Talent and Creator are separate while Collective+ levels is on', async () => {
    adminStore.replaceModules({ collective_plus: true });
    renderModules();
    const card = await screen.findByRole('region', { name: 'Member levels' }, W);
    expect(within(card).getByText(/are separate options and neither includes the other/)).toBeInTheDocument();
  });
});
