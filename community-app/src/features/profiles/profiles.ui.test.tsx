import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { buildViewer } from '@/core/api/mockApi';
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
  it('a visitor joins with name, email and password, is signed in as the new profile and starts the setup', async () => {
    useSession.setState({ accountId: 'visitor' });
    const user = userEvent.setup();
    const router = renderAt('/join');
    await user.click(await screen.findByRole('button', { name: 'Create my account' }));
    expect(await screen.findByText('Add your first name.')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('First name')).toHaveFocus());
    await user.type(screen.getByLabelText('First name'), 'Ana');
    await user.type(screen.getByLabelText('Last name'), 'Ruiz');
    await user.type(screen.getByLabelText('Email'), 'ana@example.com');
    await user.type(screen.getByLabelText('Password'), 'short1');
    await user.click(screen.getByRole('button', { name: 'Create my account' }));
    expect(await screen.findByText('Use at least 10 characters.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Password'));
    await user.type(screen.getByLabelText('Password'), 'lights-camera-2026');
    await user.click(screen.getByRole('button', { name: 'Create my account' }));
    expect(await screen.findByRole('heading', { name: 'Add a profile photo' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/welcome');
    expect(useSession.getState().accountId).toBe('joined');
    const joined = buildViewer(useSession.getState().joinedMemberId).member!;
    expect(joined).toMatchObject({ displayName: 'Ana Ruiz', handle: 'anaruiz', platformRole: 'member' });
    expect(buildViewer(joined.id).labApplication).toBe('not_applied');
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

describe('finding profile links', () => {
  it('shows a member with no links where to add them, on their own profile only', async () => {
    useSession.setState({ accountId: 'applicant' }); // Theo, who has no links yet
    renderAt('/members/theo-marsh');
    const add = await screen.findByRole('link', { name: 'Add links' });
    expect(add).toHaveAttribute('href', '/me/edit#links-h');
    expect(screen.getByText(/Add your website, link-in-bio and social media/)).toBeInTheDocument();
  });

  it("doesn't show the prompt on someone else's profile", async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/members/theo-marsh');
    await screen.findByRole('heading', { name: 'Theo Marsh', level: 1 });
    expect(screen.queryByRole('link', { name: 'Add links' })).not.toBeInTheDocument();
  });

  it('puts Links right after the basics in Edit Profile', async () => {
    useSession.setState({ accountId: 'applicant' });
    renderAt('/me/edit');
    const links = await screen.findByRole('heading', { name: 'Links', level: 2 });
    const roles = screen.getByRole('heading', { name: 'Professional roles', level: 2 });
    expect(links.compareDocumentPosition(roles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    expect(within(camera).getByRole('button', { name: /^Cinematographer/ })).toBeInTheDocument();
    expect(within(camera).getByRole('button', { name: /^DoP/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Artist' }));
    // Hair & Makeup and Wardrobe are their own departments (Joey, Nov 16).
    expect(within(screen.getByRole('list', { name: 'Hair & Makeup roles' })).getByRole('button', { name: /^Hair & Makeup/ })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Wardrobe roles' })).getByRole('button', { name: /^Costume Designer/ })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Art Department roles' })).getByRole('button', { name: /^Art Director/ })).toBeInTheDocument();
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
