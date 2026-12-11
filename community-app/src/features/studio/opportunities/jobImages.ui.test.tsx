/** Images on jobs (Joey, Nov 28: "Allow Jobs to have images attached", then "have it on"): up to five, the first on the card. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { useLayoutStore } from '@/core/layout';
import { getJob, saveJob } from '@/core/collab';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

let n = 0;
const input = () => ({ title: `Camera assistant for a music video ${++n}`, kind: 'gig' as const, department: 'Camera', rate: '$250/day', dates: 'May 9', location: 'Jersey City',
  remote: false, description: 'One day on a music video, we bring the camera package.', applyBy: null });
const IMAGES = ['m-joseph/one.webp', 'm-joseph/two.webp', 'm-joseph/three.webp'];

async function postJob(images?: string[]) {
  const job = input();
  const r = await saveJob(buildViewer('m-joseph'), null, images ? { ...job, images } : job);
  if (!r.ok) throw new Error(r.errors.join(' '));
  return { id: r.value, title: job.title };
}

const png = (name: string) => new File([new Uint8Array([137, 80, 78, 71])], name, { type: 'image/png' });

describe('Images on jobs', () => {
  beforeEach(() => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    useSession.setState({ accountId: 'admin' });
  });
  afterEach(() => adminStore.setModule('job_images', true));

  it('starts on', () => {
    expect(MODULES_OFF_BY_DEFAULT.has('job_images')).toBe(false);
    expect(adminStore.isModuleOn('job_images')).toBe(true);
  });

  it('switch on: the first image is on the card, and the job page shows them all', async () => {
    const { id, title } = await postJob(IMAGES);
    renderAt('/jobs');
    const cover = await screen.findByAltText(`Image 1 of 3 for ${title}`, {}, { timeout: 5000 });
    expect(cover).toHaveAttribute('src', IMAGES[0]);
    expect(screen.queryByAltText(`Image 2 of 3 for ${title}`)).toBeNull();
    // The title is never cut short.
    for (const link of screen.getAllByRole('link', { name: title })) expect(link).toHaveTextContent(title);
    cleanupAndRender(`/jobs/${id}`);
    await screen.findByRole('heading', { name: title }, { timeout: 5000 });
    for (const [i, path] of IMAGES.entries()) expect(await screen.findByAltText(`Image ${i + 1} of 3 for ${title}`)).toHaveAttribute('src', path);
  });

  it('switch on, classic layout: the card shows the first image and the page shows the gallery', async () => {
    useLayoutStore.setState({ choice: 'classic', openGroups: {} });
    const { id, title } = await postJob(IMAGES.slice(0, 2));
    renderAt('/jobs');
    expect(await screen.findByAltText(`Image 1 of 2 for ${title}`, {}, { timeout: 5000 })).toHaveAttribute('src', IMAGES[0]);
    expect(screen.queryByAltText(`Image 2 of 2 for ${title}`)).toBeNull();
    cleanupAndRender(`/jobs/${id}`);
    await screen.findByRole('heading', { name: title }, { timeout: 5000 });
    expect(await screen.findByAltText(`Image 2 of 2 for ${title}`)).toHaveAttribute('src', IMAGES[1]);
  });

  it('switch on: the poster adds, reorders and removes images in the job form, and the save keeps the order', async () => {
    const { id, title } = await postJob(IMAGES.slice(0, 2));
    renderAt(`/jobs/${id}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit, fill or close' }, { timeout: 5000 }));
    const dialog = await screen.findByRole('dialog');
    const form = within(dialog);
    expect(await form.findByAltText(`Image 1 of 2 for ${title}`)).toHaveAttribute('src', IMAGES[0]);

    // Only PNG, JPG and WebP.
    fireEvent.change(form.getByLabelText('Add images'), { target: { files: [new File(['GIF89a'], 'spin.gif', { type: 'image/gif' })] } });
    expect(form.getByRole('alert')).toHaveTextContent('spin.gif isn’t a PNG, JPG or WebP image.');

    fireEvent.change(form.getByLabelText('Add images'), { target: { files: [png('still.png')] } });
    expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
    await waitFor(() => expect(form.queryByText('Uploading…')).toBeNull(), { timeout: 5000 });
    expect(form.getByText('3 of 5 images')).toBeInTheDocument();

    // Move the first image right, then take the new last one (the upload) off again.
    expect(form.getByRole('button', { name: 'Move image 1 left' })).toBeDisabled();
    expect(form.getByRole('button', { name: 'Move image 3 right' })).toBeDisabled();
    fireEvent.click(form.getByRole('button', { name: 'Move image 1 right' }));
    fireEvent.click(form.getByRole('button', { name: 'Remove image 3' }));
    expect(form.getByText('2 of 5 images')).toBeInTheDocument();
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 5000 });
    expect((await getJob(buildViewer('m-joseph'), id))!.images).toEqual([IMAGES[1], IMAGES[0]]);
  }, 15000);

  it('switch on: a new job can post with an image; more than five are refused', async () => {
    renderAt('/jobs');
    fireEvent.click(await screen.findByRole('button', { name: 'Post a Job' }, { timeout: 5000 }));
    const form = within(await screen.findByRole('dialog'));
    fireEvent.change(form.getByLabelText('Add images'), { target: { files: [1, 2, 3, 4, 5, 6].map((k) => png(`still-${k}.png`)) } });
    expect(form.getByRole('alert')).toHaveTextContent('Add up to 5 images.');
    await waitFor(() => expect(form.queryByText('Uploading…')).toBeNull(), { timeout: 8000 });
    // Five in: the add control steps aside.
    expect(form.queryByLabelText('Add images')).toBeNull();
    await waitFor(() => expect(form.getAllByAltText(/^Image \d of 5 for this job$/)).toHaveLength(5), { timeout: 8000 });
    expect(await saveJob(buildViewer('m-joseph'), null, { ...input(), images: [...IMAGES, 'm-joseph/4.webp', 'm-joseph/5.webp', 'm-joseph/6.webp'] })).toEqual({ ok: false, errors: ['Add up to 5 images.'] });
    expect(await saveJob(buildViewer('m-joseph'), null, { ...input(), images: ['m-sam/theirs.webp'] })).toEqual({ ok: false, errors: ['That image isn’t yours.'] });
  }, 15000);

  it('switch off: no add-image control, no image on the card or the page, and saving images is refused', async () => {
    const { id, title } = await postJob(IMAGES);
    adminStore.setModule('job_images', false);
    renderAt('/jobs');
    await screen.findAllByRole('link', { name: title }, { timeout: 5000 });
    expect(screen.queryByAltText(/^Image \d of \d for /)).toBeNull();
    cleanupAndRender(`/jobs/${id}`);
    await screen.findByRole('heading', { name: title }, { timeout: 5000 });
    expect(screen.queryByAltText(/^Image \d of \d for /)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit, fill or close' }));
    const form = within(await screen.findByRole('dialog'));
    expect(form.queryByLabelText('Add images')).toBeNull();
    expect((await getJob(buildViewer('m-joseph'), id))!.images).toEqual([]);
    expect(await saveJob(buildViewer('m-joseph'), id, { ...input(), images: [IMAGES[0]!] })).toEqual({ ok: false, errors: ['Job images are switched off right now.'] });
    // The images are kept for when it's back on.
    adminStore.setModule('job_images', true);
    expect((await getJob(buildViewer('m-joseph'), id))!.images).toEqual(IMAGES);
  });
});

/** Leave the page and open another, as a member following a link would. */
function cleanupAndRender(path: string) {
  cleanup();
  renderAt(path);
}
