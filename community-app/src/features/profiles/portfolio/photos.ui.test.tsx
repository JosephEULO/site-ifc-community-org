/** Real photos in Headshots and Gallery (headshot_uploads, PROFILE-PHOTOS-001), in the real editor and profile view. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { adminStore } from '@/core/api/adminStore';
import { portfolioSections } from '@/core/taxonomy';
import type { PortfolioEntry } from '@/core/types';
import { PortfolioSectionEditor } from './PortfolioEditor';
import { sectionRenderers } from './renderers';

const uploaded = vi.hoisted(() => vi.fn());
vi.mock('@/core/api', async (original) => {
  const real = await original<typeof import('@/core/api')>();
  return { ...real, uploadAdapterFor: (target: unknown) => ({ upload: async (file: File) => { uploaded(target, file); return { url: 'blob:shown', path: '0123abcd-0123-4567-89ab-0123456789ab/abcdefgh12.webp', kind: 'image', name: file.name, size: file.size }; } }) };
});
vi.mock('@/features/media/imageOptimizer', () => ({ IMAGE_LIMITS: { post: 2560 }, optimizeImage: async (file: File) => ({ file, optimized: false, before: file.size, after: file.size }) }));

const headshots = portfolioSections.find((s) => s.id === 'headshots')!;
const gallery = portfolioSections.find((s) => s.id === 'gallery')!;
const PATH = '0123abcd-0123-4567-89ab-0123456789ab/abcdefgh12.webp';
let latest: PortfolioEntry[] = [];

function Form({ section = headshots, values = {}, own = true }: { section?: typeof headshots; values?: Record<string, string>; own?: boolean }) {
  const [entries, setEntries] = useState<PortfolioEntry[]>([{ id: 'h1', values }]);
  latest = entries;
  return <PortfolioSectionEditor section={section} entries={entries} ownProfile={own} onChange={(e) => { latest = e; setEntries(e); }} />;
}
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
const jpg = (name = 'me.jpg', type = 'image/jpeg', size = 1000) => new File([new Uint8Array(size)], name, { type });

describe('photo uploads on profiles', () => {
  beforeEach(() => { adminStore.setModule('headshot_uploads', true); uploaded.mockReset(); });
  afterEach(() => adminStore.setModule('headshot_uploads', false));

  it('switch off: the placeholder frame and the mock badge stay, with no upload and no photographer field', () => {
    adminStore.setModule('headshot_uploads', false);
    wrap(<Form />);
    expect(screen.getByText(/Uploads arrive in milestone 3/)).toBeInTheDocument();
    expect(screen.getByText('Mock media')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Upload a photo/)).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /^Photographer\s*for/ })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Photographer or caption/ })).toBeInTheDocument();
  });

  it('switch on: the member uploads a headshot and credits the photographer', async () => {
    wrap(<Form />);
    expect(screen.queryByText(/milestone 3/)).not.toBeInTheDocument();
    expect(screen.queryByText('Mock media')).not.toBeInTheDocument();
    await userEvent.upload(screen.getByLabelText(/^Upload a photo/), jpg());
    await waitFor(() => expect(latest[0]!.values.media).toBe(PATH));
    expect(uploaded).toHaveBeenCalledWith({ purpose: 'portfolio' }, expect.any(File));
    await userEvent.type(screen.getByLabelText(/^Photographer\s*for/), 'Jane Doe');
    expect(latest[0]!.values.photographer).toBe('Jane Doe');
    expect(screen.getByRole('textbox', { name: /^Caption\s*for/ })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Replace photo/)).toBeInTheDocument();
  });

  it('refuses other kinds of file and files over 10 MB before uploading', async () => {
    wrap(<Form />);
    const input = screen.getByLabelText<HTMLInputElement>(/^Upload a photo/);
    await userEvent.upload(input, jpg('anim.gif', 'image/gif'), { applyAccept: false });
    expect(await screen.findByRole('alert')).toHaveTextContent('anim.gif can’t be used: choose a JPG, PNG or WebP photo.');
    await userEvent.upload(input, jpg('huge.png', 'image/png', 10 * 1024 * 1024 + 1));
    expect(await screen.findByRole('alert')).toHaveTextContent('huge.png is over 10 MB');
    expect(uploaded).not.toHaveBeenCalled();
  });

  it('removes a photo', async () => {
    wrap(<Form values={{ media: PATH }} />);
    await userEvent.click(screen.getByRole('button', { name: /^Remove photo/ }));
    expect(latest[0]!.values.media).toBe('');
    expect(screen.getByLabelText(/^Upload a photo/)).toBeInTheDocument();
  });

  it('staff editing someone else’s profile can remove a photo but not upload one', () => {
    wrap(<Form values={{ media: PATH }} own={false} />);
    expect(screen.getByText('Only the member can upload their photos.')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Replace photo/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Remove photo/ })).toBeInTheDocument();
  });

  it('the gallery uploads the same way, without a photographer field', async () => {
    wrap(<Form section={gallery} />);
    expect(screen.getByLabelText(/^Upload a photo/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /^Photographer/ })).not.toBeInTheDocument();
  });

  it('the profile shows the photo with its credit and caption', async () => {
    const Grid = sectionRenderers['media-grid'];
    wrap(<Grid section={headshots} entries={[{ id: 'h1', values: { media: PATH, photographer: 'Jane Doe', caption: 'Theatrical, 2026' } }]} />);
    const figure = screen.getByRole('figure');
    expect(within(figure).getByText('Photo: Jane Doe')).toBeInTheDocument();
    expect(within(figure).getByText('Theatrical, 2026')).toBeInTheDocument();
    await waitFor(() => expect(within(figure).getByRole('img')).toHaveAttribute('src', PATH));
    expect(within(figure).getByRole('img')).toHaveAccessibleName('Theatrical, 2026');
  });

  it('switch off: the profile shows the sample frame and no credit', () => {
    adminStore.setModule('headshot_uploads', false);
    const Grid = sectionRenderers['media-grid'];
    wrap(<Grid section={headshots} entries={[{ id: 'h1', values: { media: PATH, photographer: 'Jane Doe', caption: 'Theatrical, 2026' } }]} />);
    expect(screen.queryByText('Photo: Jane Doe')).not.toBeInTheDocument();
    expect(screen.getByText('Theatrical, 2026')).toBeInTheDocument();
  });
});
