/**
 * Project details (Joey, 2026-11-28: image, banner and video link on Create a Project, then "Add all of them"). Behind
 * the project_details switch, which starts off: off, the form and pages are as before.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { projectStore } from '@/core/api/projectStore';
import { aboutLeftOver, projectBlurb, ProjectCardImage, startingDetails, withoutNewLogline } from './ProjectDetails';
import { emptyProjectDetails, projectDetailProblems, videoEmbedUrl } from '@/core/projectsDir';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 8000 };

describe('video links and checks', () => {
  it('embeds YouTube (privacy-enhanced) and Vimeo only', () => {
    expect(videoEmbedUrl('https://youtu.be/dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(videoEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(videoEmbedUrl('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(videoEmbedUrl('https://vimeo.com/123456789')).toBe('https://player.vimeo.com/video/123456789');
    expect(videoEmbedUrl('https://vimeo.com/123456789/abcdef1234')).toBe('https://player.vimeo.com/video/123456789?h=abcdef1234');
    expect(videoEmbedUrl('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(videoEmbedUrl('javascript:alert(1)')).toBeNull();
    expect(videoEmbedUrl('https://youtu.be/short')).toBeNull();
  });

  it('says what to fix before saving', () => {
    const d = { ...emptyProjectDetails(), videoUrl: 'https://example.com/a.mp4', websiteUrl: 'http://x.com', shootMonth: '2027-13', festivals: Array.from({ length: 9 }, (_, i) => `F${i}`) };
    expect(projectDetailProblems(d)).toEqual([
      'Paste a YouTube or Vimeo link for the video.', 'Choose a real month for the shoot.',
      'Use a full https:// address for the website or crowdfunding link.', 'List up to 8 target festivals.',
    ]);
    expect(projectDetailProblems(emptyProjectDetails())).toEqual([]);
  });
});

describe('Create a Project with details', () => {
  beforeEach(() => useLayoutStore.setState({ choice: 'studio', openGroups: {} }));
  afterEach(() => adminStore.setModule('project_details', false));

  it('starts off, and the form has no details section then', async () => {
    expect(MODULES_OFF_BY_DEFAULT.has('project_details')).toBe(true);
    adminStore.setModule('project_details', false);
    useSession.setState({ accountId: 'lab' });
    renderAt('/projects');
    const create = await screen.findByRole('button', { name: 'Create a Project' }, W);
    await waitFor(() => expect(create).toBeEnabled(), W);
    await userEvent.click(create);
    const dialog = await screen.findByRole('dialog', { name: 'Create a Project' }, W);
    expect(within(dialog).queryByText(/Image, banner, video and more/)).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Pay type' })).not.toBeInTheDocument();
  }, 20000);

  it('with the switch on: fills in the video, story, timeline, pay, budget and festivals, and the project page shows them', async () => {
    adminStore.setModule('project_details', true);
    useSession.setState({ accountId: 'lab' });
    const router = renderAt('/projects');
    expect(await screen.findByRole('combobox', { name: 'Pay type' }, W)).toBeInTheDocument();
    const create = await screen.findByRole('button', { name: 'Create a Project' }, W);
    await waitFor(() => expect(create).toBeEnabled(), W);
    await userEvent.click(create);
    const dialog = await screen.findByRole('dialog', { name: 'Create a Project' }, W);
    await userEvent.type(within(dialog).getByLabelText(/^Title/), 'Night Swim');
    // One line for the story (FOUNDER-001): the logline, where "What it's about" used to be. The details start open.
    expect(within(dialog).queryByLabelText(/^What it’s about/)).not.toBeInTheDocument();
    expect(within(dialog).getAllByLabelText(/^Logline/)).toHaveLength(1);
    await userEvent.type(within(dialog).getByLabelText(/^Logline/), 'She swims out past the buoys every night.');
    expect(dialog.querySelector('details')).toHaveAttribute('open');
    expect(within(dialog).getByText('Add Project image')).toBeInTheDocument();
    expect(within(dialog).getByText('Add Banner')).toBeInTheDocument();
    expect(within(dialog).getByText('Add lookbook')).toBeInTheDocument();
    const video = within(dialog).getByLabelText(/^Trailer or video link/);
    await userEvent.type(video, 'https://example.com/clip');
    expect(within(dialog).getByText('Paste a YouTube or Vimeo link for the video.')).toBeInTheDocument();
    await userEvent.clear(video);
    await userEvent.type(video, 'https://youtu.be/dQw4w9WgXcQ');
    await userEvent.type(within(dialog).getByLabelText(/^Synopsis/), 'After her brother vanishes, Mara keeps looking.');
    await userEvent.type(within(dialog).getByLabelText(/^Shoot dates or timeline/), 'Shoot March 3 to 8');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Pay type/), 'sweat_equity');
    expect(within(dialog).getByText(/links to the Collective’s Sweat Equity Agreement/)).toBeInTheDocument();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Budget range/), 'micro');
    await userEvent.type(within(dialog).getByLabelText(/^Production company/), 'First Frame Media');
    await userEvent.type(within(dialog).getByLabelText(/^Target festivals/), 'Tribeca, Slamdance');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/projects\/pr-new-/), W);
    const id = router.state.location.pathname.split('/').pop()!;
    expect(projectStore.byId(id)?.details).toMatchObject({ payType: 'sweat_equity', budgetRange: 'micro', festivals: ['Tribeca', 'Slamdance'], timeline: 'Shoot March 3 to 8' });
    expect(projectStore.byId(id)).toMatchObject({ summary: 'She swims out past the buoys every night.' });
    // Shown once on the page, not as a logline and an About.
    expect(await screen.findAllByText('She swims out past the buoys every night.', {}, W)).toHaveLength(1);
    expect(screen.getByTitle('Night Swim: video')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(screen.getByText('Sweat equity')).toBeInTheDocument();
    expect(screen.getByText('Micro budget')).toBeInTheDocument();
    expect(screen.getByText('Tribeca · Slamdance')).toBeInTheDocument();
    expect(screen.getByText('First Frame Media')).toBeInTheDocument();
    // Switched off, the page looks as before; the details are kept.
    adminStore.setModule('project_details', false);
    projectStore.upsert({ ...projectStore.byId(id)! });
  }, 30000);

  it('filters by pay type while the switch is on', async () => {
    adminStore.setModule('project_details', true);
    const base = projectStore.byId('pr3')!;
    projectStore.upsert({ ...base, details: { ...emptyProjectDetails(), payType: 'paid', shootMonth: '2027-04' } });
    useSession.setState({ accountId: 'member' });
    renderAt('/projects');
    const list = await screen.findByRole('region', { name: 'Browse Projects' }, W);
    expect(await within(list).findByRole('heading', { name: 'Graveyard Shift' }, W)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Pay type' }), 'paid');
    await waitFor(() => expect(within(list).queryByRole('heading', { name: 'Graveyard Shift' })).not.toBeInTheDocument(), W);
    expect(within(list).getByRole('heading', { name: 'Shore Shorts' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /April 2027/ })).toBeInTheDocument();
    const { details: _d, ...rest } = base;
    projectStore.upsert(rest);
  }, 20000);
});

describe('A founding member’s feedback (FOUNDER-001)', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  beforeEach(() => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    adminStore.setModule('project_details', true);
  });
  afterEach(() => adminStore.setModule('project_details', false));

  const openCreate = async () => {
    const create = await screen.findByRole('button', { name: 'Create a Project' }, W);
    await waitFor(() => expect(create).toBeEnabled(), W);
    await userEvent.click(create);
    return screen.findByRole('dialog', { name: 'Create a Project' }, W);
  };

  it('a second project keeps its details: the section is open again, and everything typed is saved', async () => {
    useSession.setState({ accountId: 'lab' });
    const router = renderAt('/projects');
    const ids: string[] = [];
    for (const [title, story] of [['First Reel', 'A projectionist finds a missing reel.'], ['Second Reel', 'The reel plays a day that never happened.']] as const) {
      const dialog = await openCreate();
      expect(dialog.querySelector('details')).toHaveAttribute('open');
      await userEvent.type(within(dialog).getByLabelText(/^Title/), title);
      await userEvent.type(within(dialog).getByLabelText(/^Logline/), story);
      await userEvent.type(within(dialog).getByLabelText(/^Synopsis/), `${title} synopsis.`);
      await userEvent.type(within(dialog).getByLabelText(/^Production company/), `${title} Pictures`);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Create project' }));
      await waitFor(() => { expect(router.state.location.pathname).toMatch(/^\/projects\/pr-new-/); expect(ids).not.toContain(router.state.location.pathname.split('/').pop()); }, W);
      ids.push(router.state.location.pathname.split('/').pop()!);
      await screen.findByRole('heading', { level: 1, name: title }, W);
      await router.navigate('/projects');
    }
    expect(projectStore.byId(ids[0]!)).toMatchObject({ summary: 'A projectionist finds a missing reel.', details: { synopsis: 'First Reel synopsis.', productionCompany: 'First Reel Pictures' } });
    expect(projectStore.byId(ids[1]!)).toMatchObject({ summary: 'The reel plays a day that never happened.', details: { logline: 'The reel plays a day that never happened.', synopsis: 'Second Reel synopsis.', productionCompany: 'Second Reel Pictures' } });
  }, 40000);

  it('what is typed while a picture uploads is kept, and so is the picture', async () => {
    useSession.setState({ accountId: 'lab' });
    const router = renderAt('/projects');
    const dialog = await openCreate();
    await userEvent.type(within(dialog).getByLabelText(/^Title/), 'Night Swim');
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'poster.png', { type: 'image/png' });
    await userEvent.upload(dialog.querySelector<HTMLInputElement>('input[type=file]')!, file);
    expect(await within(dialog).findByRole('status')).toHaveTextContent('Uploading');
    await userEvent.type(within(dialog).getByLabelText(/^Logline/), 'She swims out every night.');
    await userEvent.type(within(dialog).getByLabelText(/^Synopsis/), 'Mara keeps looking.');
    expect(within(dialog).getByRole('status')).toHaveTextContent('Uploading');
    await waitFor(() => expect(within(dialog).queryByRole('status')).not.toBeInTheDocument(), W);
    expect(within(dialog).getByLabelText(/^Logline/)).toHaveValue('She swims out every night.');
    expect(within(dialog).getByLabelText(/^Synopsis/)).toHaveValue('Mara keeps looking.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/projects\/pr-new-/), W);
    const saved = projectStore.byId(router.state.location.pathname.split('/').pop()!)!;
    expect(saved.details).toMatchObject({ logline: 'She swims out every night.', synopsis: 'Mara keeps looking.' });
    expect(saved.details?.image).toBeTruthy();
  }, 30000);

  it('clearing the last detail doesn’t fold the section away while you type', async () => {
    useSession.setState({ accountId: 'lab' });
    renderAt('/projects');
    const dialog = await openCreate();
    const company = within(dialog).getByLabelText(/^Production company/);
    await userEvent.type(company, 'A');
    await userEvent.clear(company);
    expect(dialog.querySelector('details')).toHaveAttribute('open');
  }, 20000);

  it('asks for a logline long enough to stand on a card', async () => {
    useSession.setState({ accountId: 'lab' });
    renderAt('/projects');
    const dialog = await openCreate();
    await userEvent.type(within(dialog).getByLabelText(/^Title/), 'Tiny');
    await userEvent.type(within(dialog).getByLabelText(/^Logline/), 'Too short');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create project' }));
    expect(await within(dialog).findByText('Write a logline of 10 to 200 characters.')).toBeInTheDocument();
    expect(within(dialog).queryByText(/about in 10/)).not.toBeInTheDocument();
  }, 20000);

  it('an older project’s About text is carried over, never lost', () => {
    const about = (summary: string, details?: Partial<ReturnType<typeof emptyProjectDetails>>) => ({ summary, details: details && { ...emptyProjectDetails(), ...details } });
    // Short: it becomes the logline.
    const short = about('A lifeguard looks for something lost.');
    expect(startingDetails(short).logline).toBe('A lifeguard looks for something lost.');
    expect(aboutLeftOver(short, startingDetails(short))).toBe(false);
    // Longer than a logline, or beside a logline already written: it goes on top of the synopsis.
    const long = about('x'.repeat(250), { synopsis: 'The story so far.' });
    expect(startingDetails(long)).toMatchObject({ logline: '', synopsis: `${'x'.repeat(250)}\n\nThe story so far.` });
    const both = about('The About text.', { logline: 'The logline.' });
    expect(startingDetails(both)).toMatchObject({ logline: 'The logline.', synopsis: 'The About text.' });
    expect(aboutLeftOver(both, startingDetails(both))).toBe(false);
    // No room anywhere: the form keeps its own box for it.
    const full = about('The About text.', { logline: 'The logline.', synopsis: 's'.repeat(1999) });
    expect(startingDetails(full).synopsis).toBe('s'.repeat(1999));
    expect(aboutLeftOver(full, startingDetails(full))).toBe(true);
    // Already one line, or already carried over: nothing is added twice.
    const same = about('The logline.', { logline: 'The logline.' });
    expect(startingDetails(same).synopsis).toBe('');
    // Line breaks in the older text become spaces, and it is still known as the same text.
    const lines = about('A lifeguard looks\nfor something lost.');
    expect(startingDetails(lines)).toMatchObject({ logline: 'A lifeguard looks for something lost.', synopsis: '' });
    expect(aboutLeftOver(lines, startingDetails(lines))).toBe(false);
    // Cards show the logline when there is one, and the older About text when there isn't.
    const base = projectStore.byId('pr3')!;
    expect(projectBlurb({ ...base, ...both })).toBe('The logline.');
    expect(projectBlurb({ ...base, ...short })).toBe('A lifeguard looks for something lost.');
  });

  it('the project’s own page has the poster and an Edit button for its owner, and saving keeps every field', async () => {
    const base = projectStore.byId('pr3')!;
    projectStore.upsert({ ...base, ownerId: 'm-rosa', summary: 'The older About text of this project.', details: { ...emptyProjectDetails(), logline: 'Six strangers, one night shift.', image: PNG, productionCompany: 'First Frame Media' } });
    useSession.setState({ accountId: 'lab' });
    renderAt('/projects/pr3');
    await screen.findByRole('heading', { level: 1, name: base.title }, W);
    expect(screen.getByRole('img', { name: `${base.title}: project image` })).toHaveAttribute('src', PNG);
    // Both texts show while they differ.
    expect(screen.getByText('The older About text of this project.')).toBeInTheDocument();
    expect(screen.getByText('Six strangers, one night shift.')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit project' }, W));
    const dialog = await screen.findByRole('dialog', { name: `Edit ${base.title}` }, W);
    expect(within(dialog).getByLabelText(/^Logline/)).toHaveValue('Six strangers, one night shift.');
    expect(within(dialog).getByLabelText(/^Synopsis/)).toHaveValue('The older About text of this project.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(projectStore.byId('pr3')).toMatchObject({ summary: 'Six strangers, one night shift.', details: { logline: 'Six strangers, one night shift.', synopsis: 'The older About text of this project.', image: PNG, productionCompany: 'First Frame Media' } }), W);
    await waitFor(() => expect(screen.getAllByText('Six strangers, one night shift.')).toHaveLength(1), W);
    projectStore.upsert(base);
  }, 30000);

  it('another change to an older project doesn’t wait for a logline, and its About text stays where it was', async () => {
    const about = 'An older About text, longer than a logline can be. '.repeat(5).trim();
    const older = { summary: about, details: { ...emptyProjectDetails(), synopsis: 'The story so far.' } };
    const start = startingDetails(older);
    expect(withoutNewLogline(older, start, { ...start, timeline: 'March' })).toMatchObject({ logline: '', synopsis: 'The story so far.', timeline: 'March' });
    expect(withoutNewLogline(older, start, { ...start, synopsis: `${start.synopsis} And more.` })).toMatchObject({ synopsis: 'The story so far. And more.' });
    // The About text itself reworded, or a logline begun: the form asks for the logline.
    expect(withoutNewLogline(older, start, { ...start, synopsis: 'All new.' })).toBeNull();
    expect(withoutNewLogline(older, start, { ...start, logline: 'Short' })).toBeNull();

    const base = projectStore.byId('pr3')!;
    projectStore.upsert({ ...base, ownerId: 'm-rosa', ...older });
    useSession.setState({ accountId: 'lab' });
    renderAt('/projects/pr3');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit project' }, W));
    const dialog = await screen.findByRole('dialog', { name: `Edit ${base.title}` }, W);
    const company = within(dialog).getByLabelText(/^Production company/);
    await userEvent.type(company, 'First Frame Media');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument(), W);
    expect(projectStore.byId('pr3')).toMatchObject({ summary: about, details: { logline: '', synopsis: 'The story so far.', productionCompany: 'First Frame Media' } });
    projectStore.upsert(base);
  }, 30000);

  it('a small thumbnail keeps its own width; a card’s picture fills the card', () => {
    const project = { ...projectStore.byId('pr3')!, details: { ...emptyProjectDetails(), image: PNG } };
    const { container, rerender } = render(<ProjectCardImage project={project} className="aspect-square w-12 shrink-0" decorative />);
    expect(container.querySelector('img')).toHaveClass('w-12');
    expect(container.querySelector('img')).not.toHaveClass('w-full');
    rerender(<ProjectCardImage project={project} className="aspect-[16/9]" decorative />);
    expect(container.querySelector('img')).toHaveClass('w-full');
  });

  it('Enter in the logline neither breaks the line nor sends the form', async () => {
    useSession.setState({ accountId: 'lab' });
    renderAt('/projects');
    const dialog = await openCreate();
    await userEvent.type(within(dialog).getByLabelText(/^Logline/), 'One line{Enter} only');
    expect(within(dialog).getByLabelText(/^Logline/)).toHaveValue('One line only');
    expect(dialog).toBeInTheDocument();
  }, 20000);

  it('Edit stays open with what was typed when the page’s data drops out for a moment', async () => {
    const base = projectStore.byId('pr3')!;
    projectStore.upsert({ ...base, ownerId: 'm-rosa' });
    useSession.setState({ accountId: 'lab' });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/projects/pr3'] })} /></QueryClientProvider>);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit project' }, W));
    const dialog = await screen.findByRole('dialog', { name: `Edit ${base.title}` }, W);
    const company = within(dialog).getByLabelText(/^Production company/);
    await userEvent.type(company, 'Half typed');
    act(() => {
      client.setQueriesData({ queryKey: ['projects'] }, []);
      client.setQueriesData({ queryKey: ['project-directory'] }, []);
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit project', hidden: true })).not.toBeInTheDocument(), W);
    expect(within(screen.getByRole('dialog', { name: `Edit ${base.title}` })).getByLabelText(/^Production company/)).toHaveValue('Half typed');
    projectStore.upsert(base);
  }, 30000);

  it('nobody else sees Edit there', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/projects/pr3');
    await screen.findByRole('heading', { level: 1 }, W);
    expect(screen.queryByRole('button', { name: 'Edit project' })).not.toBeInTheDocument();
  }, 20000);
});
