/**
 * Project details (Joey, 2026-11-28: image, banner and video link on Create a Project, then "Add all of them"). Behind
 * the project_details switch, which starts off: off, the form and pages are as before.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { projectStore } from '@/core/api/projectStore';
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
    await userEvent.type(within(dialog).getByLabelText(/^What it’s about/), 'A lifeguard looks for something lost.');
    await userEvent.click(within(dialog).getByText(/Image, banner, video and more/));
    expect(within(dialog).getByText('Add Project image')).toBeInTheDocument();
    expect(within(dialog).getByText('Add Banner')).toBeInTheDocument();
    expect(within(dialog).getByText('Add lookbook')).toBeInTheDocument();
    const video = within(dialog).getByLabelText(/^Trailer or video link/);
    await userEvent.type(video, 'https://example.com/clip');
    expect(within(dialog).getByText('Paste a YouTube or Vimeo link for the video.')).toBeInTheDocument();
    await userEvent.clear(video);
    await userEvent.type(video, 'https://youtu.be/dQw4w9WgXcQ');
    await userEvent.type(within(dialog).getByLabelText(/^Logline/), 'She swims out past the buoys every night.');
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
    expect(await screen.findByText('She swims out past the buoys every night.', {}, W)).toBeInTheDocument();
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
