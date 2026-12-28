import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { GROUP_OF_MODULE } from '@/core/modules/groups';
import { buildViewer } from '@/core/api/mockApi';
import { forgetGuideMemory, GUIDE_PROFILE_ID, guideMemory, guideProblems, listGuides, rememberDemoGuideNote, resetDemoGuide, saveGuide } from '@/core/guide';
import { GuideMemoryNotes } from '@/features/collab/GuideMemoryNotes';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const W = { timeout: 5000 };
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
function renderAt(path: string, accountId = 'admin') {
  useSession.setState({ accountId });
  render(<QueryClientProvider client={client()}><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></QueryClientProvider>);
}
function renderNotes(accountId: string) {
  useSession.setState({ accountId });
  render(<QueryClientProvider client={client()}><GuideMemoryNotes guideProfileId={GUIDE_PROFILE_ID} guideName="Community guide" /></QueryClientProvider>);
}

beforeEach(() => resetDemoGuide());
afterEach(() => { adminStore.setModule('guide_skills', false); adminStore.setModule('guide_memory', false); });

describe('Guide skills', () => {
  it('both switches start off and sit with the staff switches', () => {
    for (const id of ['guide_skills', 'guide_memory'] as const) {
      expect(MODULES_OFF_BY_DEFAULT.has(id)).toBe(true);
      expect(adminStore.isModuleOn(id)).toBe(false);
      expect(GROUP_OF_MODULE.get(id)).toBe('staff');
    }
  });

  it('adds and removes skills in the guide form and saves them, with a note while the switch is off', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=guides');
    await user.click(await screen.findByRole('button', { name: 'Edit Community guide' }, W));
    const form = screen.getByRole('region', { name: /Community guide/ });
    expect(within(form).getByText('Guide skills is off, so these are saved but not sent yet.')).toBeInTheDocument();
    const list = within(form).getByRole('list', { name: 'Skills' });
    expect(within(list).getAllByRole('listitem').map((li) => li.firstChild?.textContent)).toEqual(['Finding crew', 'Festival tips', 'Script feedback', 'Gear on a budget']);
    await user.type(within(form).getByLabelText('Add a skill'), '  Color   grading {Enter}');
    await user.type(within(form).getByLabelText('Add a skill'), 'festival tips{Enter}');
    await user.click(within(form).getByRole('button', { name: 'Remove Gear on a budget' }));
    await user.click(within(form).getByRole('button', { name: 'Save guide' }));
    await waitFor(async () => expect((await listGuides(buildViewer('m-joseph')))!.find((g) => g.isDefault)!.skills)
      .toEqual(['Finding crew', 'Festival tips', 'Script feedback', 'Color grading']), W);
  });

  it('checks skills the same way the data service does', async () => {
    expect(guideProblems({ skills: ['x'] })).toEqual(['Give each skill 2 to 40 characters.']);
    expect(guideProblems({ skills: Array.from({ length: 13 }, (_, i) => `Skill ${i}`) })).toEqual(['A guide can have up to 12 skills.']);
    expect(guideProblems({ skills: ['see www.example.test'] })).toEqual(['A skill is a short name, without links.']);
    expect(guideProblems({ skills: ['I am a real person'] })).toEqual(['A guide is always an AI. Its skills can’t say it’s a person.']);
    expect((await saveGuide(buildViewer('m-sam'), 'guide-default', { skills: ['Hacking'] })).ok).toBe(false);
  });
});

describe('Guide memory, on the member’s chat with the guide', () => {
  it('shows nothing while the switch is off and nothing was kept', async () => {
    renderNotes('member');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('region', { name: 'What Community guide remembers' })).toBeNull();
  });

  it('says it keeps notes while on, even before there are any', async () => {
    adminStore.setModule('guide_memory', true);
    renderNotes('member');
    expect(await screen.findByText('Community guide keeps a few short notes from your chats here, like your project. None yet.', undefined, W)).toBeInTheDocument();
  });

  it('lists only your notes, and clears one or all (also while the switch is off)', { timeout: 20000 }, async () => {
    rememberDemoGuideNote('m-maya', GUIDE_PROFILE_ID, 'Writing a short horror script, second draft.');
    rememberDemoGuideNote('m-maya', GUIDE_PROFILE_ID, 'Looking for a sound designer, remote is fine.');
    rememberDemoGuideNote('m-maya', GUIDE_PROFILE_ID, 'Asked about festivals that take shorts.');
    rememberDemoGuideNote('m-joseph', GUIDE_PROFILE_ID, 'Someone else’s note.');
    const user = userEvent.setup();
    renderNotes('member');
    const box = await screen.findByRole('region', { name: 'What Community guide remembers' }, W);
    await user.click(within(box).getByRole('button', { name: 'Show 3 notes' }));
    expect(within(box).getAllByRole('listitem')).toHaveLength(3);
    expect(within(box).queryByText('Someone else’s note.')).toBeNull();
    await user.click(within(box).getByRole('button', { name: 'Clear Looking for a sound designer, remote is fine.' }));
    await waitFor(() => expect(within(box).getAllByRole('listitem')).toHaveLength(2), W);
    await user.click(within(box).getByRole('button', { name: 'Clear all notes' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'What Community guide remembers' })).toBeNull(), W);
    expect((await guideMemory(buildViewer('m-maya'), GUIDE_PROFILE_ID)).notes).toEqual([]);
    expect((await guideMemory(buildViewer('m-joseph'), GUIDE_PROFILE_ID)).notes).toHaveLength(1);
    expect((await forgetGuideMemory(buildViewer(null), { guideProfileId: GUIDE_PROFILE_ID })).ok).toBe(false);
  });
});
