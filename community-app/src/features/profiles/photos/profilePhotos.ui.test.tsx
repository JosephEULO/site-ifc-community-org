/**
 * Photos on profiles (kit feature profile_photos, PHOTOS-001): nothing while it is off; on, who sees which photo, adding,
 * editing, ordering, removing for good, reporting and the moderators' queue. Made-up demo people only.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer, saveMySettings } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { setBlocked } from '@/core/collab';
import { useLayoutStore, type LayoutChoice } from '@/core/layout';
import { addPhoto, getPhotoReports, getProfilePhotos, removePhoto, reportPhoto, resetDemoPhotos, reviewPhoto } from '@/core/profilePhotos';
import { DEFAULT_SETTINGS } from '@/core/settings/settingsStore';
import { cleanPhoto } from './cleanPhoto';

vi.mock('./cleanPhoto', async (original) => ({ ...(await original<typeof import('./cleanPhoto')>()), cleanPhoto: vi.fn() }));
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const W = { timeout: 5000 };
const T = { timeout: 25000 };
const as = (id: string | null) => buildViewer(id);
const maya = () => as('m-maya'), rosa = () => as('m-rosa'), sam = () => as('m-sam'), joseph = () => as('m-joseph');
const ids = async (who: string | null, of = 'm-maya') => (await getProfilePhotos(as(who), of)).photos.map((p) => p.id.replace(/^photo-m-\w+-/, ''));
const jpg = (name = 'set.jpg', type = 'image/jpeg', size = 10) => { const f = new File(['x'], name, { type }); Object.defineProperty(f, 'size', { value: size }); return f; };

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} /></QueryClientProvider>);
  return userEvent.setup();
}
const section = () => screen.findByRole('region', { name: /^Photos/ }, W);
const tiles = (el: HTMLElement) => within(el).getAllByRole('button', { name: /^Open photo/ });
const viewer = () => screen.findByRole('dialog', { name: 'Photos by Maya Okafor' }, W);

beforeEach(() => {
  resetDemoPhotos();
  adminStore.setModule('profile_photos', true);
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
  URL.createObjectURL = vi.fn(() => 'blob:photo');
  URL.revokeObjectURL = vi.fn();
  vi.mocked(cleanPhoto).mockReset().mockResolvedValue(new File(['clean'], 'photo.webp', { type: 'image/webp' }));
});
afterEach(() => { adminStore.setModule('profile_photos', false); useLayoutStore.setState({ choice: 'studio', openGroups: {} }); });

describe.each<LayoutChoice>(['studio', 'classic'])('the switch, on the %s profile', (choice) => {
  beforeEach(() => useLayoutStore.setState({ choice, openGroups: {} }));

  it('off: no Photos section for anyone, its member included', T, async () => {
    adminStore.setModule('profile_photos', false);
    renderAt('/members/maya-okafor', 'member');
    await screen.findByRole('heading', { level: 1, name: /Maya Okafor/ }, W);
    expect(document.querySelector('[data-profile-photos]')).toBeNull();
    expect(await ids('m-maya')).toEqual([]);
  });

  it('on: a member’s photos show, and a member with none shows no empty section to others', T, async () => {
    renderAt('/members/maya-okafor', 'lab');
    expect(tiles(await section()).length).toBeGreaterThanOrEqual(5);
    expect(within(await section()).queryByRole('button', { name: 'Add a photo' })).toBeNull();
  });
});

describe('who sees which photo', () => {
  it('everyone’s, members’ and “Only me” photos each reach the right people', async () => {
    expect(await ids('m-maya')).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(await ids('m-rosa')).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(await ids('m-sam')).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(await ids('m-joseph')).toHaveLength(7);
    expect(await ids(null)).toEqual([]);
    await saveMySettings(maya(), { ...DEFAULT_SETTINGS, privacy: { ...DEFAULT_SETTINGS.privacy, profileVisibleTo: 'everyone' } });
    expect(await ids(null)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('nothing crosses a block, in either direction', async () => {
    await setBlocked(maya(), 'm-rosa', true);
    expect(await ids('m-rosa')).toEqual([]);
    expect(await ids('m-maya', 'm-rosa')).toEqual([]);
    await setBlocked(maya(), 'm-rosa', false);
  });
});

describe('the member’s own photos', () => {
  it('the Overview shows four and a way to add; See all opens every photo by collection', T, async () => {
    const user = renderAt('/members/maya-okafor', 'member');
    const card = await section();
    expect(tiles(card)).toHaveLength(4);
    expect(within(card).getByRole('button', { name: 'Add a photo' })).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'See all Photos' }));
    const all = await waitFor(() => { const el = document.querySelector<HTMLElement>('[data-profile-photos=all]'); expect(el).not.toBeNull(); return el!; });
    expect(tiles(all)).toHaveLength(7);
    expect(within(all).getByRole('button', { name: /A frame I haven’t shared yet.*Only you/ })).toBeInTheDocument();
    await user.click(within(all).getByRole('button', { name: 'Headshots 1' }));
    expect(tiles(all)).toHaveLength(1);
  });

  it('adds a photo: only the cleaned copy is sent, with its description, collection and who sees it', T, async () => {
    const user = renderAt('/members/maya-okafor', 'member');
    await user.click(within(await section()).getByRole('button', { name: 'Add a photo' }));
    const d = await screen.findByRole('dialog', { name: 'Add a photo' }, W);
    expect(d).toHaveTextContent('Where it was taken and your camera\'s details are removed before it leaves your device.');
    await user.click(within(d).getByRole('button', { name: 'Add photo' }));
    expect(await within(d).findByRole('alert')).toHaveTextContent('Choose a photo first.');
    const file = jpg();
    await user.upload(within(d).getByLabelText('Choose a photo'), file);
    expect(cleanPhoto).not.toHaveBeenCalled();
    await user.type(within(d).getByLabelText('Description'), 'New lens, first test');
    await user.selectOptions(within(d).getByLabelText('Collection'), 'stills');
    expect(within(d).getByRole('radio', { name: 'Signed-in members' })).toBeChecked();
    await user.click(within(d).getByRole('radio', { name: 'Everyone who can see my profile' }));
    await user.click(within(d).getByRole('button', { name: 'Add photo' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add a photo' })).toBeNull(), { timeout: 8000 });
    expect(cleanPhoto).toHaveBeenCalledWith(file);
    expect((await getProfilePhotos(rosa(), 'm-maya')).photos.at(-1)).toMatchObject({ description: 'New lens, first test', collection: 'stills' });
  });

  it('refuses other files and big ones, and sends nothing when the photo can’t be cleaned', T, async () => {
    vi.mocked(cleanPhoto).mockResolvedValue(null);
    renderAt('/members/maya-okafor', 'member');
    const user = userEvent.setup({ applyAccept: false });
    await user.click(within(await section()).getByRole('button', { name: 'Add a photo' }));
    const d = await screen.findByRole('dialog', { name: 'Add a photo' }, W);
    await user.upload(within(d).getByLabelText('Choose a photo'), jpg('a.gif', 'image/gif'));
    expect(await within(d).findByRole('alert')).toHaveTextContent('Choose a JPG, PNG or WebP photo.');
    await user.upload(within(d).getByLabelText('Choose a photo'), jpg('big.jpg', 'image/jpeg', 11 * 1024 * 1024));
    expect(within(d).getByRole('alert')).toHaveTextContent('over 10 MB');
    await user.upload(within(d).getByLabelText('Choose a photo'), jpg());
    await user.click(within(d).getByRole('button', { name: 'Add photo' }));
    expect(await within(d).findByRole('alert')).toHaveTextContent('nothing was sent');
    expect(await ids('m-maya')).toHaveLength(7);
  });

  it('stops at 40 photos', async () => {
    const one = { path: 'x', src: 'x', collection: 'stills', description: '', visibleTo: 'everyone' } as const;
    for (let i = 7; i < 40; i++) expect((await addPhoto(maya(), one)).ok).toBe(true);
    expect(await addPhoto(maya(), one)).toEqual({ ok: false, errors: ['Your profile holds up to 40 photos. Remove one to add another.'] });
  });

  it('puts them in order with the buttons, saved only by Save order', T, async () => {
    const user = renderAt('/members/maya-okafor', 'member');
    await user.click(within(await section()).getByRole('button', { name: 'See all Photos' }));
    await user.click(await screen.findByRole('button', { name: 'Arrange' }, W));
    await user.click(screen.getByRole('button', { name: 'Move Headshot, 2026. earlier' }));
    expect((await ids('m-maya'))[0]).toBe('1');
    await user.click(screen.getByRole('button', { name: 'Save order' }));
    await screen.findByRole('button', { name: 'Arrange' }, W);
    expect((await ids('m-rosa')).slice(0, 2)).toEqual(['2', '1']);
  });
});

describe('the viewer', () => {
  it('moves with the arrows and the keys, and by collection', T, async () => {
    const user = renderAt('/members/maya-okafor', 'lab');
    await user.click(tiles(await section())[0]!);
    const v = await viewer();
    expect(v).toHaveTextContent('1 of 6');
    await user.click(within(v).getByRole('button', { name: 'Next photo' }));
    expect(v).toHaveTextContent('2 of 6');
    await user.keyboard('{ArrowRight}');
    expect(v).toHaveTextContent('3 of 6');
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(v).toHaveTextContent('1 of 6');
    expect(within(v).getByRole('button', { name: 'Previous photo' })).toBeDisabled();
    await user.selectOptions(within(v).getByLabelText('Collection to look through'), 'stills');
    expect(v).toHaveTextContent('1 of 2');
    // Someone else's photo: no editing, and who sees it is not said.
    expect(within(v).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(within(v).queryByRole('button', { name: 'Remove' })).toBeNull();
    expect(v).not.toHaveTextContent('Who can see it');
  });

  it('its member edits it, moves it later, and removes it for good after being asked', T, async () => {
    const user = renderAt('/members/maya-okafor', 'member');
    await user.click(tiles(await section())[0]!);
    const v = await viewer();
    await user.click(within(v).getByRole('button', { name: 'Edit' }));
    const text = within(v).getByLabelText('Description');
    await user.clear(text);
    await user.type(text, 'Golden hour');
    await user.click(within(v).getByRole('radio', { name: 'Only me' }));
    await user.click(within(v).getByRole('button', { name: 'Save' }));
    expect(await within(v).findByText('Golden hour', undefined, W)).toBeInTheDocument();
    expect(await ids('m-rosa')).not.toContain('1');
    await user.click(within(v).getByRole('button', { name: 'Later' }));
    await waitFor(() => expect(v).toHaveTextContent('2 of 7'), W);
    await user.click(within(v).getByRole('button', { name: 'Remove' }));
    expect(v).toHaveTextContent('This can\'t be undone.');
    expect(v).toHaveTextContent('A private backup may still hold a copy');
    expect(await ids('m-maya')).toHaveLength(7);
    await user.click(within(v).getByRole('button', { name: 'Remove photo' }));
    await waitFor(() => expect(v).toHaveTextContent('2 of 6'), W);
    expect(await ids('m-maya')).not.toContain('1');
  });
});

describe('reporting and the moderators’ queue', () => {
  it('a reported photo leaves the reporter’s view after they read what happens next, and nobody else’s', T, async () => {
    const user = renderAt('/members/maya-okafor', 'lab');
    await user.click(tiles(await section())[0]!);
    await user.click(within(await viewer()).getByRole('button', { name: 'Report' }));
    const d = await screen.findByRole('dialog', { name: 'Report this photo' }, W);
    await user.click(within(d).getByRole('radio', { name: /Private information/ }));
    await user.click(within(d).getByRole('button', { name: 'Send report' }));
    const thanks = await screen.findByRole('dialog', { name: 'Thanks for telling us' }, W);
    expect(thanks).toHaveTextContent('You won\'t see this photo any more');
    await user.click(within(thanks).getByRole('button', { name: 'Done' }));
    await waitFor(async () => expect(await viewer()).toHaveTextContent('1 of 5'), W);
    expect(await ids('m-theo')).toContain('1');
    expect(await reportPhoto(rosa(), 'photo-m-maya-1', 'spam', '')).toMatchObject({ ok: false });
  });

  it('a moderator hides it: its member still sees it, marked, and other members don’t', T, async () => {
    await reportPhoto(rosa(), 'photo-m-maya-1', 'other', 'That is my face.');
    const user = renderAt('/moderation', 'moderator');
    const queue = await screen.findByRole('region', { name: 'Reported photos' }, W);
    expect(await within(queue).findByText('“That is my face.”', undefined, W)).toBeInTheDocument();
    expect(queue).not.toHaveTextContent('Rosa');
    await user.click(within(queue).getByRole('button', { name: 'Hide photo' }));
    // The page draws itself again after a decision, so the queue is looked up anew.
    expect(await screen.findByText('No reported photos right now.', undefined, W)).toBeInTheDocument();
    expect(await ids('m-theo')).not.toContain('1');
    expect((await getProfilePhotos(maya(), 'm-maya')).photos[0]).toMatchObject({ hidden: true });
  });

  it('only the team opens the queue, only a reported photo can be hidden, and only its member or the Super Admin removes one', async () => {
    expect(await getPhotoReports(rosa())).toBeNull();
    expect((await reviewPhoto(rosa(), 'photo-m-maya-2', 'hide')).ok).toBe(false);
    expect((await reviewPhoto(sam(), 'photo-m-maya-2', 'hide')).ok).toBe(false);
    expect((await removePhoto(rosa(), 'photo-m-maya-2')).ok).toBe(false);
    expect((await removePhoto(sam(), 'photo-m-maya-2')).ok).toBe(false);
    expect((await removePhoto(joseph(), 'photo-m-maya-2')).ok).toBe(true);
  });

  it('off: the Moderation page has no photo queue', T, async () => {
    adminStore.setModule('profile_photos', false);
    renderAt('/moderation', 'moderator');
    await screen.findByRole('heading', { name: 'Reported projects' }, W);
    expect(screen.queryByRole('heading', { name: 'Reported photos' })).toBeNull();
  });
});
