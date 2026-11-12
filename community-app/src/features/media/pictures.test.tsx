import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer, setEventPicture, setMemberPicture, setSpacePicture } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { getMemberById } from '@/core/api/mockApi';

const pic = { src: 'blob:test/pic', focusX: 30, focusY: 60, zoom: 1.5 };

describe('picture permissions', () => {
  it('members change only their own pictures; the super-admin can change anyone’s', async () => {
    const maya = buildViewer('m-maya');
    expect((await setMemberPicture(maya, 'm-maya', 'avatar', pic)).ok).toBe(true);
    expect(getMemberById('m-maya')!.avatar).toMatchObject({ src: 'blob:test/pic', focusX: 30, focusY: 60, zoom: 1.5 });
    expect((await setMemberPicture(maya, 'm-rosa', 'banner', pic)).ok).toBe(false);
    expect((await setMemberPicture(buildViewer('m-joseph'), 'm-rosa', 'banner', pic)).ok).toBe(true);
    expect((await setMemberPicture(maya, 'm-maya', 'avatar', null)).ok).toBe(true);
    expect(getMemberById('m-maya')!.avatar.src).toBeUndefined();
  });

  it('refuses pictures from other places and bad positions', async () => {
    const maya = buildViewer('m-maya');
    expect((await setMemberPicture(maya, 'm-maya', 'avatar', { ...pic, src: 'javascript:alert(1)' })).ok).toBe(false);
    expect((await setMemberPicture(maya, 'm-maya', 'avatar', { ...pic, zoom: 9 })).ok).toBe(false);
  });

  it('Spaces and events: moderators, creators and the super-admin only', async () => {
    expect((await setSpacePicture(buildViewer('m-nia'), 'space-collective', 'banner', pic)).ok).toBe(false);
    expect((await setSpacePicture(buildViewer('m-joseph'), 'space-collective', 'avatar', pic)).ok).toBe(true);
    expect((await setEventPicture(buildViewer('m-nia'), 'e1', 'banner', pic)).ok).toBe(false);
    expect((await setEventPicture(buildViewer('m-joseph'), 'e1', 'banner', pic)).ok).toBe(true);
  });
});

describe('changing a profile picture', () => {
  it('uploads, positions and saves the banner from the profile’s Admin tab', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    const router = createMemoryRouter(routes, { initialEntries: ['/members/maya-okafor'] });
    render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
    await screen.findByRole('heading', { level: 1, name: 'Maya Okafor' });
    expect(screen.queryByRole('button', { name: /^Change banner/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Admin' }));
    await user.click(screen.getByRole('button', { name: /^Change banner/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Change banner' });
    expect(within(dialog).getByLabelText(/^Zoom/)).toBeDisabled();
    await user.upload(within(dialog).getByLabelText('Choose a banner image'), new File([new Uint8Array(4096)], 'set.jpg', { type: 'image/jpeg' }));
    await waitFor(() => expect(within(dialog).getByLabelText(/^Zoom/)).toBeEnabled(), { timeout: 3000 });
    const vertical = within(dialog).getByLabelText(/^Top to bottom/);
    fireEvent.change(vertical, { target: { value: '52' } });
    expect(vertical).toHaveAttribute('aria-valuetext', '52%');
    await user.click(within(dialog).getByRole('button', { name: 'Save banner' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(getMemberById('m-maya')!.banner).toMatchObject({ focusY: 52 });
  });

  it('does not offer picture changes on someone else’s profile', async () => {
    useSession.setState({ accountId: 'member' });
    const router = createMemoryRouter(routes, { initialEntries: ['/members/rosa-delgado'] });
    render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
    await screen.findByRole('heading', { level: 1, name: 'Rosa Delgado' });
    expect(screen.queryByRole('tab', { name: 'Admin' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Change banner/ })).not.toBeInTheDocument();
  });
});
