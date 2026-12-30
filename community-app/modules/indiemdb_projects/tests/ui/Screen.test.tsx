/** Publish to IndieMDb: owners publish, the team answers, and nobody is named without a yes. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Screen from '../../ui/Screen';
import type { Mine, ProjectsApi } from '../../client/api';

const site = vi.hoisted(() => ({ on: true }));
vi.mock('@/core/public', async (orig) => {
  const real = await orig<typeof import('@/core/public')>();
  return { ...real, useViewer: () => ({ viewer: { member: { id: 'm1' } } }), isSignedIn: () => true, isSwitchOn: (id: string) => (id === 'app_indiemdb' ? site.on : real.isSwitchOn(id)) };
});

const sample = (access: 'full' | 'view' = 'full'): Mine => ({
  access,
  owned: [{ id: 'p1', title: 'Night Bus', published: false, allowed: true, team: [{ handle: 'ana', name: 'Ana Test', role: 'Gaffer', answer: 'yes' }, { handle: 'bo', name: 'Bo Test', role: 'Editor', answer: null }] }],
  credited: [{ id: 'p2', title: 'Paper Moons', role: 'Lead', owner_name: 'Cam Test', published: true, answer: null }],
});
const fake = (start: Mine) => {
  const calls: string[] = [];
  const api: ProjectsApi = {
    mine: async () => start,
    publish: async (id, p) => { calls.push(`publish ${id} ${p}`); return true; },
    answer: async (id, a) => { calls.push(`answer ${id} ${a}`); return true; },
  };
  return { api, calls };
};
const show = (api: ProjectsApi) => render(<MemoryRouter><Screen api={api} /></MemoryRouter>);

describe('indiemdb_projects screen', () => {
  it('lists the team’s answers and publishes on a tap', async () => {
    const { api, calls } = fake(sample());
    show(api);
    expect(await screen.findByText('Ana Test (Gaffer): Agreed to be named')).toBeInTheDocument();
    expect(screen.getByText('Bo Test (Editor): Hasn’t answered (not named)')).toBeInTheDocument();
    expect(screen.getByText(/1 of 2 team members agreed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish to IndieMDb' }));
    await waitFor(() => expect(calls).toEqual(['publish p1 true']));
  });

  it('a team member says yes or no to being named', async () => {
    const { api, calls } = fake(sample());
    show(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Name me' }));
    await waitFor(() => expect(calls).toEqual(['answer p2 yes']));
  });

  it('a project in a private Room can’t be published, and says why', async () => {
    const m = sample();
    m.owned[0]!.allowed = false;
    show(fake(m).api);
    expect(await screen.findByRole('button', { name: 'Publish to IndieMDb' })).toBeDisabled();
    expect(screen.getByText(/private Room/)).toBeInTheDocument();
  });

  it('below Creator, publishing is off but answering still works', async () => {
    const { api } = fake(sample('view'));
    show(api);
    expect(await screen.findByRole('button', { name: 'Publish to IndieMDb' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Name me' })).not.toBeDisabled();
  });

  it('with the IndieMDb site switch off, says so and never calls the data service', () => {
    site.on = false;
    const mine = vi.fn(async () => sample());
    show({ mine, publish: vi.fn(), answer: vi.fn() });
    expect(screen.getByText('IndieMDb is switched off')).toBeInTheDocument();
    expect(mine).not.toHaveBeenCalled();
    site.on = true;
  });
});
