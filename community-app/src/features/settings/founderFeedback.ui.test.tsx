/**
 * A founding member's feedback (FOUNDER-001): the online dot, the chat button setting, choosing a handle and old profile
 * links. Each new behaviour sits behind its own switch, off to start.
 */
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer, changeHandle, createDemoAccount, getHandleRules, getProfilePage, saveOnboardingStep } from '@/core/api/mockApi';
import { store } from '@/core/api/store';
import { useSession } from '@/core/auth/session';
import { onlineMemberIds } from '@/core/community/mockCommunity';
import { useLayoutStore } from '@/core/layout';
import { inMessages } from '@/core/settings/chatIcon';
import { settingsFor, useSettingsStore } from '@/core/settings/settingsStore';
import { currentAddress, useCurrentAddress } from '@/features/profiles/currentAddress';

const W = { timeout: 8000 };
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
async function joinAs(firstName: string, lastName: string) {
  const r = await createDemoAccount({ firstName, lastName, email: `${firstName}@example.com`.toLowerCase(), password: 'lights-camera-2026' });
  if (!r.ok) throw new Error(r.errors.join(' '));
  return r.value;
}
const showsOnline = (id: string) => settingsFor(useSettingsStore.getState().byMember, id).privacy.showOnline;
afterEach(() => { for (const id of ['quiet_online_dot', 'chat_icon_setting', 'handle_choice']) adminStore.setModule(id as never, false); });

describe('online dot (quiet_online_dot)', () => {
  it('starts off for people who join while the switch is on, and stays as it is for everyone else', async () => {
    const before = await joinAs('Ana', 'Ruiz');
    expect(showsOnline(before.id)).toBe(true);
    adminStore.setModule('quiet_online_dot', true);
    const later = await joinAs('Ben', 'Ortiz');
    expect(showsOnline(later.id)).toBe(false);
    expect(onlineMemberIds(later.id).has(later.id)).toBe(false);
    expect(showsOnline(before.id)).toBe(true);
    expect(showsOnline('m-maya')).toBe(true);
  });
});

describe('chat button (chat_icon_setting)', () => {
  it('knows which pages are Messages', () => {
    expect(['/messages', '/messages/c1'].every(inMessages)).toBe(true);
    expect(['/', '/messagesboard', '/members/messages'].some(inMessages)).toBe(false);
  });

  it('has no setting while the switch is off', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/settings');
    await screen.findByRole('switch', { name: "Show when I'm online" }, W);
    expect(screen.queryByRole('switch', { name: 'Show it only in Messages' })).not.toBeInTheDocument();
  }, 20000);

  it('a member keeps the button to Messages; an open window still closes the usual way', async () => {
    adminStore.setModule('chat_icon_setting', true);
    useSession.setState({ accountId: 'member' });
    const router = renderAt('/settings');
    const fab = () => screen.queryByRole('button', { name: /^Open chats/ });
    await waitFor(() => expect(fab()).toBeInTheDocument(), W);
    await userEvent.click(await screen.findByRole('switch', { name: 'Show it only in Messages' }, W));
    await waitFor(() => expect(fab()).not.toBeInTheDocument(), W);
    await router.navigate('/projects');
    await waitFor(() => expect(router.state.location.pathname).toBe('/projects'));
    expect(fab()).not.toBeInTheDocument();
    await router.navigate('/messages');
    await waitFor(() => expect(fab()).toBeInTheDocument(), W);
    // The switch off in Admin: the button is back everywhere, and the choice is kept.
    adminStore.setModule('chat_icon_setting', false);
    await router.navigate('/projects');
    await waitFor(() => expect(fab()).toBeInTheDocument(), W);
    expect(settingsFor(useSettingsStore.getState().byMember, 'm-maya').chat.iconOnlyInMessages).toBe(true);
  }, 30000);
});

describe('handles (handle_choice)', () => {
  it('chosen once in the setup steps, one early fix in Settings, then the 30 days', async () => {
    adminStore.setModule('handle_choice', true);
    const nia = await joinAs('Nia', 'Cole');
    const me = () => buildViewer(nia.id);
    expect(await getHandleRules(me())).toEqual({ choose: true, earlyFix: true });
    const save = (handle: string) => saveOnboardingStep(me(), 'basics', { displayName: 'Nia Cole', location: 'Newark, NJ', handle });
    expect(await save('theo-marsh')).toEqual({ ok: false, errors: ['That handle is taken.'] });
    expect((await save('niamakesfilms')).ok).toBe(true);
    expect(store.byId(nia.id)?.handle).toBe('niamakesfilms');
    expect((await save('niathird')).ok).toBe(false);
    expect(await getHandleRules(me())).toEqual({ choose: false, earlyFix: true });
    expect((await changeHandle(me(), nia.id, 'niacolefilms')).ok).toBe(true);
    expect(await getHandleRules(me())).toEqual({ choose: false, earlyFix: false });
    const third = await changeHandle(me(), nia.id, 'niafour');
    expect(!third.ok && third.errors[0]).toMatch(/You can change your handle again on/);
    // Old addresses still open the profile, and nobody else can take them.
    expect((await getProfilePage(me(), 'niacole'))?.member.handle).toBe('niacolefilms');
    expect(await changeHandle(buildViewer('m-maya'), 'm-maya', 'niacole')).toEqual({ ok: false, errors: ['That handle is taken.'] });
  });

  it('the setup form offers the handle, checks it, and shows the address it makes', async () => {
    adminStore.setModule('handle_choice', true);
    adminStore.setModule('member_location', false);
    const nia = await joinAs('Nia', 'Cole');
    useSession.getState().signInAsJoined(nia.id);
    renderAt('/welcome?step=basics');
    const field = await screen.findByRole('textbox', { name: 'Handle' }, W);
    expect(field).toHaveValue('niacole');
    await userEvent.clear(field);
    await userEvent.type(field, 'No');
    await userEvent.type(screen.getByRole('textbox', { name: 'Location' }), 'Newark, NJ');
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    expect(await screen.findByText(/at least 3 characters/)).toBeInTheDocument();
    await userEvent.type(field, 'raFilms');
    expect(screen.getByText(/\/members\/norafilms/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(store.byId(nia.id)?.handle).toBe('norafilms'), W);
    adminStore.setModule('member_location', true);
  }, 30000);

  it('no handle field in the setup steps while the switch is off', async () => {
    const nia = await joinAs('Nia', 'Cole');
    useSession.getState().signInAsJoined(nia.id);
    renderAt('/welcome?step=basics');
    await screen.findByRole('textbox', { name: 'Name' }, W);
    expect(screen.queryByRole('textbox', { name: 'Handle' })).not.toBeInTheDocument();
  }, 20000);

  it('Settings opens the field for the early fix, and says it is the last one', async () => {
    store.upsert({ ...store.byId('m-maya')!, handleChangedAt: new Date().toISOString() });
    useSession.setState({ accountId: 'member' });
    adminStore.setModule('handle_choice', true);
    renderAt('/settings');
    expect(await screen.findByText(/You can still change it one more time now/, {}, W)).toBeInTheDocument();
    const field = screen.getByRole('textbox', { name: 'Handle' });
    expect(field).toBeEnabled();
    await userEvent.clear(field);
    await userEvent.type(field, 'mayashoots');
    await userEvent.click(screen.getByRole('button', { name: 'Change handle' }));
    expect(await screen.findByText(/You changed your handle recently/, {}, W)).toBeInTheDocument();
    expect(store.byId('m-maya')?.handle).toBe('mayashoots');
  }, 30000);
});

describe('old profile links', () => {
  it('moves the address on to the current handle, and keeps the rest of it', () => {
    const at = { pathname: '/members/old-name/edit', search: '?tab=reel', hash: '#work' };
    expect(currentAddress('old-name', { handle: 'newname' }, at)).toBe('/members/newname/edit?tab=reel#work');
    expect(currentAddress('newname', { handle: 'newname' }, { ...at, pathname: '/members/newname' })).toBeNull();
  });

  it.each(['classic', 'studio'] as const)('opening an old link shows the profile at its new address (%s look)', async (choice) => {
    useLayoutStore.setState({ choice, openGroups: {} });
    const old = store.byId('m-theo')!.handle;
    expect((await changeHandle(buildViewer('m-theo'), 'm-theo', 'theoshoots')).ok).toBe(true);
    useSession.setState({ accountId: 'member' });
    const router = renderAt(`/members/${old}?from=card`);
    await waitFor(() => expect(router.state.location.pathname).toBe('/members/theoshoots'), W);
    expect(router.state.location.search).toBe('?from=card');
    expect(await screen.findByRole('heading', { level: 1, name: /Theo Marsh/ }, W)).toBeInTheDocument();
  }, 20000);
});

describe('old profile links (moving on once)', () => {
  const at = (state?: unknown) => renderHook(() => useCurrentAddress({ handle: 'new' }), {
    wrapper: ({ children }) => <MemoryRouter initialEntries={[{ pathname: '/members/old', state }]}><Routes><Route path="/members/:handle" element={children} /></Routes></MemoryRouter>,
  }).result.current;
  it('moves on from an old link, and never a second time in a row', () => {
    expect(at()).toBe('/members/new');
    expect(at({ moved: true })).toBeNull();
  });
});
