import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import type { RoleSelection } from '@/core/types';
import { RoleSlotPicker } from './roles/RoleSlotPicker';

function Harness() {
  const [value, setValue] = useState<RoleSelection[]>([]);
  return <><RoleSlotPicker value={value} onChange={setValue} /><output data-testid="value">{JSON.stringify(value)}</output></>;
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('role picker', () => {
  it('fills three slots, blocks a fourth and blocks duplicates', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const list = screen.getByRole('group', { name: 'Roles' });
    await user.click(within(list).getByRole('button', { name: /^Actor/ }));
    await user.click(screen.getByRole('button', { name: 'Filmmaker' }));
    await user.click(within(list).getByRole('button', { name: /^Director/ }));
    await user.click(within(list).getByRole('button', { name: /^Producer/ }));
    expect(screen.getByText('3 of 3 chosen')).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: /^Editor/ })).toBeDisabled();
    expect(within(list).getByRole('button', { name: /^Director/ })).toBeDisabled();
    expect(JSON.parse(screen.getByTestId('value').textContent!)).toEqual([
      { roleId: 'actor', rank: 1 }, { roleId: 'director', rank: 2 }, { roleId: 'producer', rank: 3 },
    ]);
  });

  it('reorders with buttons and replaces in place', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const list = screen.getByRole('group', { name: 'Roles' });
    await user.click(within(list).getByRole('button', { name: /^Actor/ }));
    await user.click(screen.getByRole('button', { name: 'Filmmaker' }));
    await user.click(within(list).getByRole('button', { name: /^Director/ }));
    await user.click(screen.getByRole('button', { name: 'Move Director up' }));
    await user.click(screen.getByRole('button', { name: 'Replace Actor' }));
    await user.click(within(list).getByRole('button', { name: /^Editor/ }));
    expect(JSON.parse(screen.getByTestId('value').textContent!)).toEqual([{ roleId: 'director', rank: 1 }, { roleId: 'editor', rank: 2 }]);
  });
});

describe('join flow', () => {
  it('a visitor creates a profile and is signed in as it', async () => {
    useSession.setState({ accountId: 'visitor' });
    const user = userEvent.setup();
    renderAt('/join');
    await user.click(await screen.findByRole('button', { name: 'Get started' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText(/add your name/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Name'), 'Ana Ruiz');
    await user.type(screen.getByLabelText('Handle'), 'ana-ruiz');
    await user.type(screen.getByLabelText('Location'), 'Newark, NJ');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { name: 'What do you do?' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Choose a primary role.')).toBeInTheDocument();
    await user.click(within(screen.getByRole('group', { name: 'Roles' })).getByRole('button', { name: /^Actor/ }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: 'Create my profile' }));
    expect(await screen.findByText(/You're part of the/)).toBeInTheDocument();
    expect(useSession.getState().accountId).toBe('joined');
  });
});

describe('profile page', () => {
  it('shows portfolio sections with content and an edit button for the owner', async () => {
    useSession.setState({ accountId: 'applicant' });
    renderAt('/members/theo-marsh');
    expect(await screen.findByRole('heading', { name: 'Headshots' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Acting credits' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit profile' })).toBeInTheDocument();
  });

  it('hides empty sections and the edit button from other members', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/members/rosa-delgado');
    expect(await screen.findByRole('heading', { name: 'Demo reel' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit profile' })).not.toBeInTheDocument();
  });
});

describe('Actor or Actress title', () => {
  it('lets an actor choose to show Actress, and the profile shows it', async () => {
    const { useSession } = await import('@/core/auth/session');
    useSession.setState({ accountId: 'applicant' }); // Theo, primary role Actor
    const user = userEvent.setup();
    const router = renderAt('/me/edit');
    await user.selectOptions(await screen.findByLabelText('Show as'), 'Actress');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    await screen.findByRole('heading', { name: 'Theo Marsh', level: 1 });
    expect(router.state.location.pathname).toBe('/members/theo-marsh');
    expect(screen.getAllByText('Actress').length).toBeGreaterThan(0);
  });
});

describe('roles by department', () => {
  it('groups filmmaker roles under department headings in the picker', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Filmmaker' }));
    const camera = screen.getByRole('list', { name: 'Camera roles' });
    expect(within(camera).getByRole('button', { name: /^1st AC/ })).toBeInTheDocument();
    expect(within(camera).getByRole('button', { name: /^Cinematographer \/ DP/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Artist' }));
    expect(within(screen.getByRole('list', { name: 'Art, costume and makeup roles' })).getByRole('button', { name: /^Hair and Makeup/ })).toBeInTheDocument();
  });

  it('filters the member directory by department', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/members');
    await user.selectOptions(await screen.findByLabelText('Department'), 'Camera');
    const roleSelect = screen.getByLabelText('Role');
    expect(within(roleSelect).getByRole('option', { name: 'Steadicam Operator' })).toBeInTheDocument();
    expect(within(roleSelect).queryByRole('option', { name: 'Editor' })).not.toBeInTheDocument();
    expect(await screen.findByText('Maya Okafor')).toBeInTheDocument();
    expect(screen.getByText('Luis Ferreira')).toBeInTheDocument(); // Cinematographer is his second role
    expect(screen.queryByText('Nia Brooks')).not.toBeInTheDocument();
  });
});
