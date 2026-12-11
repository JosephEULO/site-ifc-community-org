import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { MAX_SKILLS, normalizeSkills, suggestedGroupsFor } from '@/core/profile/skills';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('skills module', () => {
  it('tidies a list: trims, squeezes spaces, drops repeats ignoring case, caps the count', () => {
    expect(normalizeSkills(['  Stage   combat ', 'stage combat', '', 'Steadicam', 7, 'x'.repeat(41)])).toEqual(['Stage combat', 'Steadicam']);
    expect(normalizeSkills(Array.from({ length: 40 }, (_, i) => `Skill ${i}`))).toHaveLength(MAX_SKILLS);
    expect(normalizeSkills(null)).toEqual([]);
  });

  it('puts the suggestion groups for a member’s roles first, primary role first', () => {
    const ids = suggestedGroupsFor([{ roleId: 'actor', rank: 1 }, { roleId: 'director', rank: 2 }]).map((g) => g.group.id);
    expect(ids.slice(0, 2)).toEqual(['performance', 'directing']);
    expect(suggestedGroupsFor([])[0]?.matches).toBe(false);
  });
});

describe('skills on profiles (Joey, 2026-11-15: separate from roles)', () => {
  it('lets a member pick a suggestion and add their own in Edit profile, and shows them on the profile', async () => {
    useSession.setState({ accountId: 'applicant' }); // Theo, an actor
    const user = userEvent.setup();
    renderAt('/me/edit');
    const section = (await screen.findByRole('heading', { name: 'Skills', level: 2 })).closest('section')!;
    // An actor sees the Performance suggestions without asking.
    const performance = within(section).getByRole('group', { name: 'Performance' });
    await user.click(within(performance).getByRole('button', { name: 'Stage combat' }));
    expect(within(performance).getByRole('button', { name: 'Stage combat' })).toHaveAttribute('aria-pressed', 'true');
    await user.type(within(section).getByLabelText('Add your own'), 'Spanish{Enter}');
    const mine = within(section).getByRole('list', { name: 'Your skills' });
    expect(within(mine).getAllByRole('listitem').map((li) => li.textContent?.replace('×', '').trim())).toEqual(['Screen acting', 'Stage acting', 'Directing', 'Script analysis', 'Stage combat', 'Spanish']);
    await user.click(within(mine).getByRole('button', { name: 'Remove Spanish' }));
    await user.type(within(section).getByLabelText('Add your own'), 'Spanish');
    await user.click(within(section).getByRole('button', { name: 'Add' }));
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    await screen.findByRole('heading', { name: 'Theo Marsh', level: 1 });
    const skills = screen.getByRole('list', { name: 'Skills' });
    expect(within(skills).getByText('Stage combat')).toBeInTheDocument();
    expect(within(skills).getByText('Spanish')).toBeInTheDocument();
  });

  it('filters the member directory by skill, from a link or by typing', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/members?skill=Handheld');
    expect(await screen.findByText('Maya Okafor')).toBeInTheDocument();
    expect(screen.queryByText('Theo Marsh')).not.toBeInTheDocument();
    const box = screen.getByLabelText('Skill');
    expect(box).toHaveValue('Handheld');
    await user.clear(box);
    await user.type(box, 'premiere');
    expect(await screen.findByText(/^1 member$/)).toBeInTheDocument();
    expect(screen.queryByText('Maya Okafor')).not.toBeInTheDocument();
  });
});
