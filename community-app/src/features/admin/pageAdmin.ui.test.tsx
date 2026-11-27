/** The Admin tab and Admin sections on the real pages (Joey, 2026-11-12): who sees them, and what they do. */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { eventStore } from '@/core/api/eventStore';
import { addHeroSlide, buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { richEditor } from '@/test/richText';

function open(path: string, account: string) {
  useSession.setState({ accountId: account });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}

const spaceHeading = () => screen.findByRole('heading', { level: 1, name: 'Crew Call' });
/** The square picture over the banner (decorative, so marked for tests rather than named). */
const pagePicture = (within: ParentNode = document) => within.querySelector('[data-page-picture]');

/** Replace the About text the way a person would, through the real editor. */
async function writeAbout(name: string, text: string) {
  const { editor } = await richEditor(name);
  act(() => { editor.commands.focus(); editor.commands.selectAll(); editor.commands.insertContent(text); });
}

describe('a Room’s Admin tab', () => {
  it('members see no Admin tab and no edit controls, on the banner or in About', async () => {
    const user = userEvent.setup();
    open('/spaces/crew-call', 'member');
    await spaceHeading();
    expect(screen.queryByRole('tab', { name: 'Admin' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Change banner|Change picture|Edit slides/ })).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'About' }));
    expect(await screen.findByRole('heading', { name: 'About this Room' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit About/ })).toBeNull();
  });

  it('a Room’s own moderator (not a community moderator) sees it, with every control; the banner itself stays clean', async () => {
    adminStore.setSpaceSettings('space-crew', { moderatorIds: ['m-maya'] });
    const user = userEvent.setup();
    open('/spaces/crew-call', 'member');
    await spaceHeading();
    expect(screen.queryByRole('button', { name: /Change banner|Change picture|Edit slides/ })).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Admin' }));
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByRole('button', { name: /^Change banner/ })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: /^Change picture/ })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: /^Edit slides/ })).toBeInTheDocument();
    expect(within(panel).getByRole('switch', { name: 'Show the Room picture over the banner' })).toHaveAttribute('aria-checked', 'true');
  });

  it('community moderators and Super Admins see it too', async () => {
    for (const account of ['moderator', 'admin']) {
      open('/spaces/crew-call', account);
      await spaceHeading();
      expect(screen.getByRole('tab', { name: 'Admin' })).toBeInTheDocument();
      cleanup();
    }
  });

  it('the switch hides the Room picture over the banner, and is logged', async () => {
    const user = userEvent.setup();
    open('/spaces/crew-call?tab=admin', 'moderator');
    await spaceHeading();
    expect(pagePicture()).toBeInTheDocument();
    await user.click(await screen.findByRole('switch', { name: 'Show the Room picture over the banner' }));
    await waitFor(() => expect(pagePicture()).toBeNull());
    expect(screen.getByRole('switch', { name: 'Show the Room picture over the banner' })).toHaveAttribute('aria-checked', 'false');
    expect(adminStore.audit().at(-1)).toMatchObject({ actorId: 'm-sam', summary: 'Turned off the Room picture on the banner of Crew Call' });
  });

  it('Edit About in the Admin tab opens the About editor; saving shows the new text and logs it', async () => {
    const user = userEvent.setup();
    open('/spaces/crew-call?tab=admin', 'moderator');
    await spaceHeading();
    await user.click(await screen.findByRole('button', { name: 'Edit About' }));
    expect(screen.getByRole('tab', { name: 'About' })).toHaveAttribute('aria-selected', 'true');
    await writeAbout('About Crew Call', 'Gaffers, grips and sound people for this weekend.');
    await user.click(screen.getByRole('button', { name: 'Save About' }));
    // The editor closes once saved; then the page shows the new text.
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'About Crew Call' })).toBeNull());
    expect(screen.getByText('Gaffers, grips and sound people for this weekend.')).toBeInTheDocument();
    expect(adminStore.audit().at(-1)).toMatchObject({ area: 'space', summary: 'Edited About for Crew Call' });
  });

  it('the editor refuses a too-short About and keeps the old text', async () => {
    const user = userEvent.setup();
    open('/spaces/crew-call', 'moderator');
    await spaceHeading();
    await user.click(screen.getByRole('tab', { name: 'About' }));
    await user.click(await screen.findByRole('button', { name: /Edit About/ }));
    await writeAbout('About Crew Call', 'Short');
    await user.click(screen.getByRole('button', { name: 'Save About' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Descriptions need 10 to 600 characters.');
    expect(adminStore.audit().some((a) => a.summary === 'Edited About for Crew Call')).toBe(false);
  });
});

describe('Home and Indie Film Lab page Admin sections', () => {
  it('only Super Admins have them; the Lab page has no picture switch (it draws no picture over its banner)', async () => {
    const user = userEvent.setup();
    for (const account of ['member', 'moderator']) {
      for (const path of ['/', '/lab']) {
        open(path, account);
        await screen.findAllByRole('heading', { level: 1 });
        expect(screen.queryByRole('button', { name: /^Admin:/ })).toBeNull();
        cleanup();
      }
    }
    open('/lab', 'admin');
    await user.click(await screen.findByRole('button', { name: /^Admin: the Indie Film Lab page/ }));
    expect(screen.getByRole('button', { name: /^Change banner/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Edit slides/ })).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Change picture/ })).toBeNull();
  });
});

describe('event and project Admin sections', () => {
  it('an event’s creator gets one on their event only; members get none; the switch hides the event picture', async () => {
    eventStore.upsert({ ...eventStore.byId('e4')!, createdBy: 'm-maya' });
    const user = userEvent.setup();
    open('/events', 'member');
    const card = (await screen.findByRole('heading', { name: 'Community Shorts Screening' })).closest('div.overflow-hidden') as HTMLElement;
    expect(screen.getAllByRole('button', { name: /^Admin:/ })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Change banner|Change picture|Edit slides/ })).toBeNull();
    expect(pagePicture(card)).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Admin: Community Shorts Screening' }));
    expect(within(card).getByRole('button', { name: /^Change banner/ })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /^Change picture/ })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /^Edit slides/ })).toBeInTheDocument();
    await user.click(within(card).getByRole('switch', { name: 'Show the event picture over the banner' }));
    await waitFor(() => expect(pagePicture(card)).toBeNull());
    expect(adminStore.audit().at(-1)).toMatchObject({ actorId: 'm-maya', area: 'event', summary: 'Turned off the picture on the banner of Community Shorts Screening' });
  });

  it('an event’s picture is its red date tile (Joey, 2026-11-15)', async () => {
    open('/events', 'member');
    const card = (await screen.findByRole('heading', { name: 'Community Shorts Screening' })).closest('div.overflow-hidden') as HTMLElement;
    const pic = pagePicture(card) as HTMLElement;
    expect(pic.querySelector('.event-date-tile')).not.toBeNull();
    expect(pic.querySelector('img')).toBeNull();
    // It sits on top of the banner, not behind it, and an event with no banner shows a film photo, not a plain blur.
    expect(pic.querySelector('.event-date-tile')!.className).toMatch(/\brelative\b.*\bz-10\b|\bz-10\b.*\brelative\b/);
    expect(card.querySelector('img')).not.toBeNull();
  });

  it('an event’s About is edited from its card and logged', async () => {
    const user = userEvent.setup();
    open('/events', 'moderator');
    await screen.findByRole('heading', { name: 'Self-Tape Clinic' });
    await user.click(screen.getByRole('button', { name: 'Edit About for Self-Tape Clinic' }));
    await writeAbout('About Self-Tape Clinic', 'Bring one take, under two minutes.');
    await user.click(screen.getByRole('button', { name: 'Save About' }));
    // The editor closes once saved; then the page shows the new text.
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'About Self-Tape Clinic' })).toBeNull());
    expect(screen.getByText('Bring one take, under two minutes.')).toBeInTheDocument();
    expect(adminStore.audit().at(-1)).toMatchObject({ area: 'event', summary: 'Edited About for Self-Tape Clinic' });
  });

  it('projects: moderators get an Admin section and About editing; members (even a project’s lead) get neither', async () => {
    const user = userEvent.setup();
    open('/projects', 'member');
    await screen.findByRole('heading', { name: 'Graveyard Shift' });
    expect(screen.queryByRole('button', { name: /^Admin:|Edit About|Change banner/ })).toBeNull();
    cleanup();

    open('/projects', 'moderator');
    await user.click(await screen.findByRole('button', { name: 'Admin: Graveyard Shift' }));
    expect(screen.getByRole('button', { name: /^Change banner\s*for Graveyard Shift/ })).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Edit About' }));
    await writeAbout('About Graveyard Shift', 'Two nights in January, paid meals.');
    await user.click(screen.getByRole('button', { name: 'Save About' }));
    // The editor closes once saved; then the page shows the new text.
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'About Graveyard Shift' })).toBeNull());
    expect(screen.getByText('Two nights in January, paid meals.')).toBeInTheDocument();
    expect(adminStore.audit().at(-1)).toMatchObject({ area: 'project', summary: 'Edited About for Graveyard Shift' });
  });
});

describe('a profile’s banner and picture, in Edit Profile (Joey, Nov 27)', () => {
  it('the profile page has no Admin tab; the owner and staff find the controls in Edit Profile', async () => {
    for (const account of ['member', 'moderator', 'admin']) {
      open('/members/maya-okafor', account);
      await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' });
      expect(screen.queryByRole('tab', { name: 'Admin' })).toBeNull();
      expect(screen.queryByRole('button', { name: /Change banner|Change picture|Edit slides/ })).toBeNull();
      cleanup();
    }
    for (const [account, path] of [['member', '/me/edit'], ['moderator', '/members/maya-okafor/edit'], ['admin', '/members/maya-okafor/edit']] as const) {
      open(path, account);
      const section = (await screen.findByRole('heading', { name: 'Banner and picture' })).closest('section')!;
      expect(within(section).getByRole('button', { name: /^Change banner/ })).toBeInTheDocument();
      expect(within(section).getByRole('button', { name: /^Change picture/ })).toBeInTheDocument();
      cleanup();
    }
    open('/members/rosa-delgado/edit', 'member');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('heading', { name: 'Banner and picture' })).toBeNull();
    cleanup();
  });

  it('staff never get another member of staff’s banner and picture: the Super Admin on a Moderator’s profile', async () => {
    open('/members/sam-whitlock', 'admin');
    await screen.findByRole('heading', { level: 1, name: 'Sam Whitlock' });
    expect(screen.queryByRole('link', { name: /Edit profile/i })).toBeNull();
    cleanup();
    open('/members/sam-whitlock/edit', 'admin');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('heading', { name: 'Banner and picture' })).toBeNull();
  });

  it('holds Change banner, Change picture, Edit slides and the switch, which hides the profile picture (logged)', async () => {
    const user = userEvent.setup();
    open('/members/maya-okafor/edit', 'moderator');
    const section = (await screen.findByRole('heading', { name: 'Banner and picture' })).closest('section')!;
    expect(within(section).getByRole('button', { name: /^Edit slides/ })).toBeInTheDocument();
    await user.click(within(section).getByRole('switch', { name: 'Show the profile picture over the banner' }));
    await waitFor(() => expect(adminStore.audit().at(-1)).toMatchObject({ actorId: 'm-sam', area: 'member', summary: 'Turned off the profile picture on the banner of Maya Okafor' }));
    cleanup();
    open('/members/maya-okafor', 'member');
    await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' });
    expect(pagePicture()).toBeNull();
  });

  it('an old link to the Admin tab opens Edit Profile’s banner and picture', async () => {
    open('/members/maya-okafor?tab=admin', 'member');
    expect(await screen.findByRole('heading', { name: 'Banner and picture' })).toBeInTheDocument();
  });
});

describe('project and challenge banner slides (Joey, 2026-11-12)', () => {
  it('moderators get Edit slides in a project’s Admin section; members see none', async () => {
    const user = userEvent.setup();
    open('/projects', 'member');
    await screen.findByRole('heading', { name: 'Graveyard Shift' });
    expect(screen.queryByRole('button', { name: /Edit slides/ })).toBeNull();
    cleanup();
    // Challenges have their own module and page now (Builder 3, 2026-11-16); projects keep the Admin section.
    open('/projects', 'moderator');
    expect(screen.queryByRole('button', { name: /Edit slides/ })).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Admin: Graveyard Shift' }));
    await user.click(screen.getByRole('button', { name: /^Edit slides/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Banner slides' });
    expect(within(dialog).queryByText(/Slider Revolution Anywhere/)).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Use the banner picture as the first slide' }));
    await within(dialog).findByText('Slide 1: Picture');
    expect(adminStore.audit().at(-1)).toMatchObject({ area: 'project', summary: 'Added a slide to the banner of Graveyard Shift' });
  });

  it('the project banner shows its slides, and stays the plain picture without them', async () => {
    const sam = buildViewer('m-sam');
    await addHeroSlide(sam, { kind: 'project', id: 'pr2' }, { kind: 'picture', picture: { from: '#1b3b4a', to: '#05080a', alt: 'Night corridor', src: 'blob:test/9' } });
    await addHeroSlide(sam, { kind: 'project', id: 'pr2' }, { kind: 'video', videoUrl: 'https://vimeo.com/123456789' });
    open('/projects', 'member');
    expect(await screen.findByRole('region', { name: 'Graveyard Shift banner' })).toHaveAttribute('aria-roledescription', 'carousel');
    expect(screen.queryByRole('region', { name: 'Shore Shorts banner' })).toBeNull();
    expect(screen.getByRole('img', { name: 'Empty boardwalk in winter' })).toBeInTheDocument();
  });
});
