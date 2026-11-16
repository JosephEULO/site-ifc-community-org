import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer, createDemoAccount, getOnboarding, saveOnboardingStep } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

/** A new member made the way Join makes one in the preview, signed in. */
async function newMember() {
  const r = await createDemoAccount({ firstName: 'Ana', lastName: 'Ruiz', email: 'ana@example.com', password: 'lights-camera-2026' });
  if (!r.ok) throw new Error(r.errors.join(' '));
  useSession.getState().signInAsJoined(r.value.id);
  return r.value;
}

const bar = () => screen.getByRole('progressbar', { name: 'Profile setup' });

describe('guided setup', () => {
  it('walks through the five steps, any of which can be skipped, and ends in The Lounge', async () => {
    const ana = await newMember();
    const user = userEvent.setup();
    const router = renderAt('/welcome');
    expect(await screen.findByRole('heading', { name: 'Add a profile photo' })).toBeInTheDocument();
    expect(bar()).toHaveAttribute('aria-valuenow', '0');
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(await screen.findByRole('heading', { name: 'Add a cover image' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));

    // Name and place: checked like the profile editor before it's sent.
    expect(await screen.findByRole('heading', { name: 'Your name and where you are' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save and continue' }));
    // Where you're based is picked from the city list, and required (Joey, Nov 16).
    expect(await screen.findByText(/Add where you’re based/)).toBeInTheDocument();
    await user.type(screen.getByRole('combobox', { name: 'Where you’re based' }), 'Newa');
    await user.click(await screen.findByRole('option', { name: /Newark, New Jersey, United States/ }, { timeout: 5000 }));
    await user.click(screen.getByRole('button', { name: 'Save and continue' }));

    expect(await screen.findByRole('heading', { name: 'What do you do?' })).toBeInTheDocument();
    expect(bar()).toHaveAttribute('aria-valuenow', '1');
    await user.click(screen.getByRole('button', { name: 'Save and continue' }));
    expect(await screen.findByText('Choose a primary role.')).toBeInTheDocument();
    await user.click(within(screen.getByRole('group', { name: 'Roles' })).getByRole('button', { name: /^Actor/ }));
    await user.click(screen.getByRole('button', { name: 'Save and continue' }));

    expect(await screen.findByRole('heading', { name: 'A short bio' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save and finish' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Write a line or two, or skip this step.');
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));

    // Finished, with the skipped steps listed to come back to.
    expect(await screen.findByRole('heading', { level: 1, name: /That's the setup/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to The Lounge' })).toHaveAttribute('href', '/spaces/lounge');
    expect(router.state.location.search).toBe('');
    const member = buildViewer(ana.id).member!;
    expect(member.location).toBe('Newark, New Jersey');
    expect(member.roles).toEqual([{ roleId: 'actor', rank: 1 }]);
    const progress = (await getOnboarding(buildViewer(ana.id)))!;
    expect(progress).toMatchObject({ done: ['basics', 'roles'], skipped: ['photo', 'cover', 'bio'], next: null, left: ['photo', 'cover', 'bio'] });
    expect(buildViewer(ana.id).labApplication).toBe('not_applied');
  });

  it('resumes where you stopped, even after leaving, and the home page card returns to the right step', async () => {
    const ana = await newMember();
    await saveOnboardingStep(buildViewer(ana.id), 'photo', null);
    await saveOnboardingStep(buildViewer(ana.id), 'cover', null);
    renderAt('/welcome');
    expect(await screen.findByRole('heading', { name: 'Your name and where you are' })).toBeInTheDocument();
    cleanup();

    const user = userEvent.setup();
    const router = renderAt('/');
    const card = await screen.findByRole('heading', { name: 'Finish setting up your profile' });
    const section = card.closest('section')!;
    expect(within(section).getByText(/Still to do: photo, cover, name and place, roles, bio/)).toBeInTheDocument();
    const go = within(section).getByRole('link', { name: /Continue setup/ });
    expect(go).toHaveAttribute('href', '/welcome?step=basics');
    await user.click(go);
    expect(await screen.findByRole('heading', { name: 'Your name and where you are' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?step=basics');
  });

  it('when only skipped steps are left, the card goes back to the first one', async () => {
    const ana = await newMember();
    const v = buildViewer(ana.id);
    for (const step of ['photo', 'cover', 'basics', 'roles', 'bio'] as const) await saveOnboardingStep(v, step, null);
    renderAt('/');
    const card = (await screen.findByRole('heading', { name: 'Finish setting up your profile' })).closest('section')!;
    expect(within(card).getByRole('link', { name: /Continue setup/ })).toHaveAttribute('href', '/welcome?step=photo');
  });

  it('members who were here before the setup arrived see no card, and visitors are asked to join', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/');
    await screen.findByRole('heading', { name: 'Community feed' });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('heading', { name: 'Finish setting up your profile' })).not.toBeInTheDocument();
    cleanup();
    useSession.setState({ accountId: 'visitor' });
    renderAt('/welcome');
    expect(await screen.findByRole('heading', { level: 1, name: 'Join to set up your profile' })).toBeInTheDocument();
  });

  it('lets you jump between steps from the step list and go back', async () => {
    await newMember();
    const user = userEvent.setup();
    renderAt('/welcome');
    await screen.findByRole('heading', { name: 'Add a profile photo' });
    await user.click(within(screen.getByRole('navigation', { name: 'Setup steps' })).getByRole('button', { name: /Roles/ }));
    expect(await screen.findByRole('heading', { name: 'What do you do?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Your name and where you are' })).toBeInTheDocument());
  });
});
