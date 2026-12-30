/** collab_matching's pages with a stand-in data service: the list and picks, offering to help, the preview, and the owner's page. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import Screen from '../../ui/Screen';
import OwnerScreen from '../../ui/OwnerScreen';
import type * as Api from '../../client/api';

const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });
const project = (over: Partial<Api.WelcomeProject> = {}): Api.WelcomeProject => ({
  id: 'p1', title: 'Testcity Nights', summary: 'A short at night.', stageKey: 'development', location: 'Testcity', genre: '', format: '',
  note: 'We shoot weekends.', markedAt: '2027-01-02T00:00:00Z', learnRoles: [{ id: 'sound', label: 'Sound Mixer' }],
  owner: { id: 'o1', handle: 'ada', displayName: 'Ada Owner', avatar: null }, mine: false, onTeam: false, asked: false, ...over,
});

function fakeApi(over: Partial<typeof Api> = {}) {
  return {
    listProjects: vi.fn(() => ok<Api.ProjectList>({ access: 'full', projects: [project(), project({ id: 'p2', title: 'Otherville Days', learnRoles: [], location: 'Otherville' })] })),
    forMe: vi.fn(() => ok<Api.ForMe>({ usedRoles: true, usedPlace: true, projects: [project({ why: { roles: ['sound'], anyRole: false, near: true, newThisWeek: true } })] })),
    roles: vi.fn(() => ok<Api.RoleOption[]>([{ id: 'sound', label: 'Sound Mixer' }, { id: 'gaffer', label: 'Gaffer' }])),
    myProjects: vi.fn(() => ok<Api.MyProject[]>([])),
    getWelcome: vi.fn(() => ok<Api.Welcome>({ welcome: true, learnRoles: [{ id: 'sound', label: 'Sound Mixer' }], note: 'Weekends.', canEdit: true })),
    setWelcome: vi.fn(() => ok({ welcome: true })),
    offerHelp: vi.fn(() => ok({ requestId: 'r1' })),
    helpers: vi.fn(() => ok<Api.Helper[]>([{ requestId: 'r1', status: 'pending', role: 'Sound Mixer', message: 'I would love to learn.', sentAt: '2027-01-02T00:00:00Z', member: { id: 'm1', handle: 'bo', displayName: 'Bo Newer', avatar: null } }])),
    answerRequest: vi.fn(() => ok(true)),
    ...over,
  } as unknown as typeof Api;
}
const inRouter = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('Beginners welcome page', () => {
  it('shows the picks with why each was chosen, and every project with what the owner would teach', async () => {
    inRouter(<Screen signedIn api={fakeApi()} />);
    expect(screen.getByRole('heading', { name: 'Beginners welcome', level: 1 })).toBeInTheDocument();
    const picks = await screen.findByRole('region', { name: 'Projects that welcome you' });
    expect(within(picks).getByText('Matches your roles')).toBeInTheDocument();
    expect(within(picks).getByText('Near you')).toBeInTheDocument();
    const all = screen.getByRole('region', { name: 'Every project that welcomes beginners' });
    expect(await within(all).findByText('Otherville Days')).toBeInTheDocument();
    expect(within(all).getByText('Open to any role')).toBeInTheDocument();
    expect(within(all).getAllByText('We shoot weekends.').length).toBeGreaterThan(0);
  });

  it('sends an offer to help with the chosen role and a message, then says it was sent', async () => {
    const api = fakeApi({ forMe: vi.fn(() => ok({ usedRoles: false, usedPlace: false, projects: [] })) } as Partial<typeof Api>);
    inRouter(<Screen signedIn api={api} />);
    const all = await screen.findByRole('region', { name: 'Every project that welcomes beginners' });
    const card = (await within(all).findByText('Testcity Nights')).closest('li')!;
    await userEvent.click(within(card as HTMLElement).getByRole('button', { name: "I'd like to help" }));
    await userEvent.click(within(card as HTMLElement).getByRole('button', { name: 'Send' }));
    expect(api.offerHelp).toHaveBeenCalledWith('p1', expect.objectContaining({ roleId: 'sound', role: 'Sound Mixer' }));
    expect(await within(card as HTMLElement).findByRole('status')).toHaveTextContent('Sent.');
    expect(screen.getByText('Add your roles and place to your profile to get picks that suit you.')).toBeInTheDocument();
  });

  it('refuses a message that is too short without calling the data service', async () => {
    const api = fakeApi();
    inRouter(<Screen signedIn api={api} />);
    const all = await screen.findByRole('region', { name: 'Every project that welcomes beginners' });
    const card = (await within(all).findByText('Otherville Days')).closest('li') as HTMLElement;
    await userEvent.click(within(card).getByRole('button', { name: "I'd like to help" }));
    const box = within(card).getByRole('textbox');
    await userEvent.clear(box);
    await userEvent.type(box, 'hi');
    await userEvent.click(within(card).getByRole('button', { name: 'Send' }));
    expect(within(card).getByRole('alert')).toHaveTextContent('10 characters');
    expect(api.offerHelp).not.toHaveBeenCalled();
  });

  it('below the level it is a preview: no offer buttons', async () => {
    const api = fakeApi({ listProjects: vi.fn(() => ok({ access: 'view', projects: [project()] })), forMe: vi.fn(() => Promise.resolve({ ok: false, error: { status: 403, error: 'level_needed', errors: ['x'] } })) } as Partial<typeof Api>);
    inRouter(<Screen signedIn api={api} />);
    expect(await screen.findByText('Collective+ Emerging members can offer to help.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "I'd like to help" })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Projects that welcome you' })).not.toBeInTheDocument();
    expect(api.forMe).not.toHaveBeenCalled();
  });

  it('asks a visitor to sign in and calls nothing', () => {
    const api = fakeApi();
    inRouter(<Screen signedIn={false} api={api} />);
    expect(screen.getByRole('heading', { name: 'Sign in to see projects that welcome beginners.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
    for (const f of ['listProjects', 'forMe', 'myProjects', 'roles'] as const) expect(api[f]).not.toHaveBeenCalled();
  });

  it('lists the member’s own projects with a link to manage each', async () => {
    const api = fakeApi({ myProjects: vi.fn(() => ok([{ id: 'p9', title: 'My Short', location: '', welcome: false, waiting: 2 }])) } as Partial<typeof Api>);
    inRouter(<Screen signedIn api={api} />);
    const mine = await screen.findByRole('region', { name: 'Your projects' });
    expect(within(mine).getByText(/2 offers waiting/)).toBeInTheDocument();
    expect(within(mine).getByRole('link', { name: 'Manage' })).toHaveAttribute('href', '/beginners-welcome/project/p9');
  });
});

describe('owner page', () => {
  const at = (api: typeof Api) => render(
    <MemoryRouter initialEntries={['/beginners-welcome/project/p1']}>
      <Routes><Route path="/beginners-welcome/project/:id" element={<OwnerScreen api={api} />} /></Routes>
    </MemoryRouter>,
  );

  it('saves the switch, the roles and the note', async () => {
    const api = fakeApi();
    at(api);
    expect(await screen.findByRole('checkbox', { name: 'Welcome beginners on this project' })).toBeChecked();
    await userEvent.click(await screen.findByText('Gaffer'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.setWelcome).toHaveBeenCalledWith('p1', { on: true, learnRoles: ['sound', 'gaffer'], note: 'Weekends.' });
    expect(await screen.findByRole('status')).toHaveTextContent('Saved.');
  });

  it('shows offers and accepts one through the usual join request answer', async () => {
    const api = fakeApi();
    at(api);
    expect(await screen.findByText('Bo Newer')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(api.answerRequest).toHaveBeenCalledWith('r1', true);
  });

  it('says this one project could not be loaded', async () => {
    at(fakeApi({ getWelcome: vi.fn(() => Promise.resolve({ ok: false, error: { status: 404, error: 'refused', errors: ['x'] } })) } as Partial<typeof Api>));
    expect(await screen.findByRole('heading', { name: 'This project couldn’t be loaded. Try again in a moment.' })).toBeInTheDocument();
  });

  it('tells someone who isn’t the owner that it isn’t theirs', async () => {
    at(fakeApi({ getWelcome: vi.fn(() => ok({ welcome: false, learnRoles: [], note: '', canEdit: false })) } as Partial<typeof Api>));
    expect(await screen.findByRole('heading', { name: 'Only the project’s owner can change this.' })).toBeInTheDocument();
  });
});
