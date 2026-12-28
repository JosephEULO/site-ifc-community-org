// AUD-001 (Dec 18, 2026): links first, uploads later; the actor's own "My auditions" page behind audition_tracker (off by
// default). Made-up people and calls only.
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { AUDITION_SWITCH_IDS, isTapeLink, TAPE_LINK_PROBLEM } from '@/core/auditions';
import * as au from '@/core/auditions/mockAuditions';
import * as c from '@/core/collab/mockCollab';
import { buildModuleCatalog } from '@/core/modules/catalog';
import { ModuleGate } from '../misc/ModuleGate';
import { MyAuditionsLink, MyAuditionsPage } from './MyAuditions';
import { ApplicationsPanel } from '../collab/Applications';
import { CastingCallPage } from '../collab/CastingPage';
import { StudioCastingCall } from '../studio/opportunities/StudioCastingCall';

const as = (id: string) => buildViewer(id);
const ALL = [...AUDITION_SWITCH_IDS, 'audition_tracker'] as const;
const setAll = (on: boolean) => ALL.forEach((id) => adminStore.setModule(id, on));
const msg = 'I would love to read for June.';
async function newCall(title = 'Salt and static', audition: 'self_tape' | 'in_person' | null = 'self_tape', id: string | null = null) {
  const r = await c.saveCastingCall(as('m-rosa'), id, {
    title, roleName: 'June', description: 'A radio host on the night shift.', paid: true, pay: '$250 a day', shootDates: 'March',
    location: 'Testcity', remote: false, applyBy: null, audition, roles: [{ id: 'r1', name: 'June', kind: 'lead', ageRange: '30-45', gender: 'Any', description: '' }],
  });
  if (!r.ok) throw new Error(r.errors.join(' '));
  return r.value;
}
function renderAt(path: string) {
  const routes = [
    { path: '/casting/auditions', element: <ModuleGate id="casting"><ModuleGate id="audition_tracker"><MyAuditionsPage /></ModuleGate></ModuleGate> },
    { path: '/casting', element: <MyAuditionsLink /> },
  ];
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
}

afterEach(() => { setAll(false); au.resetDemoAuditions(); });

describe('AUD-001 auditions update', () => {
  it('six switches start off, sit under Casting calls and are listed for both Super Admin areas', () => {
    const catalog = buildModuleCatalog().modules; // the Worker's copy is kept identical by catalog.sync.test
    for (const id of ALL) {
      expect(MODULES_OFF_BY_DEFAULT.has(id)).toBe(true);
      expect(adminStore.isModuleOn(id)).toBe(false);
      expect(COMMUNITY_MODULES.some((m) => m.id === id)).toBe(true);
      expect(catalog.find((m) => m.id === id)).toMatchObject({ defaultOn: false, parent: 'casting', gate: 'casting' });
    }
    adminStore.setModule('audition_tracker', true);
    adminStore.setModule('casting', false);
    expect(adminStore.isModuleOn('audition_tracker')).toBe(false);
    adminStore.setModule('casting', true);
    expect(adminStore.isModuleOn('audition_tracker')).toBe(true);
  });

  it('tape links: http(s) on YouTube, Vimeo, Google Drive or Dropbox only', () => {
    for (const ok of ['https://youtu.be/dQw4w9WgXcQ', 'https://vimeo.com/123456789', 'https://drive.google.com/file/d/1AbC/view', 'https://www.dropbox.com/s/abc/tape.mp4?dl=0', 'http://vimeo.com/123456789'])
      expect(isTapeLink(ok), ok).toBe(true);
    for (const bad of ['', 'javascript:alert(1)', 'data:text/html,hi', 'https://evil.example/tape.mp4', 'https://vimeo.com.evil.example/1', 'https://u:p@vimeo.com/1', 'https://vimeo.com:8443/1', 'https://vimeo.com/', 'vimeo.com/123'])
      expect(isTapeLink(bad), bad).toBe(false);
  });

  it('a self-tape call takes a Drive link while Self-tapes is on, and refuses an unknown host', async () => {
    setAll(true);
    const id = await newCall();
    const base = { castingCallId: id, message: msg, slated: true, adult: true };
    expect(await c.apply(as('m-maya'), { ...base, link: 'https://evil.example/tape.mp4' })).toEqual({ ok: false, errors: [TAPE_LINK_PROBLEM] });
    expect((await c.apply(as('m-maya'), { ...base, link: 'https://drive.google.com/file/d/1AbC/view' })).ok).toBe(true);
  });

  it('My auditions: off lists nothing; on lists my own with stage and callback, never the poster\'s stars or notes', async () => {
    setAll(true);
    adminStore.setModule('audition_tracker', false);
    const id = await newCall('Night bus');
    const sent = await c.apply(as('m-maya'), { castingCallId: id, message: msg, link: 'https://youtu.be/dQw4w9WgXcQ', slated: true, adult: true });
    const appId = sent.ok ? sent.value : '';
    await au.saveReview(as('m-rosa'), appId, { stars: 2, note: 'Secret note.', callbackAt: '2027-01-12T10:30' });
    expect(await au.myAuditions(as('m-maya'))).toEqual([]);
    adminStore.setModule('audition_tracker', true);
    const list = await au.myAuditions(as('m-maya'));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: appId, callId: id, title: 'Night bus', roleName: 'June', tapeLink: 'https://youtu.be/dQw4w9WgXcQ', stage: 'callback', callbackAt: '2027-01-12T10:30' });
    expect(JSON.stringify(list)).not.toContain('Secret note.');
    expect(await au.myAuditions(as('m-theo'))).toEqual([]);
    adminStore.setModule('casting_review_room', false);
    expect((await au.myAuditions(as('m-maya')))[0]).toMatchObject({ stage: 'sent', callbackAt: null });
  });

  it('the page lists the tape as a plain new-tab link (never embedded); off shows the switched-off notice and hides the link', async () => {
    useSession.setState({ accountId: 'member' }); // Maya (m-maya)
    setAll(true);
    const id = await newCall('Harbour lights');
    await c.apply(as('m-maya'), { castingCallId: id, message: msg, link: 'https://www.dropbox.com/s/abc/tape.mp4?dl=0', slated: true, adult: true });
    const { container, unmount } = renderAt('/casting/auditions');
    expect(await screen.findByRole('heading', { name: 'My auditions' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Harbour lights' })).toHaveAttribute('href', `/casting/${id}`);
    const tape = screen.getByRole('link', { name: /Watch my tape/ });
    expect(tape).toHaveAttribute('href', 'https://www.dropbox.com/s/abc/tape.mp4?dl=0');
    expect(tape).toHaveAttribute('target', '_blank');
    expect(tape.getAttribute('rel')).toContain('noopener');
    expect(container.querySelector('iframe, video, embed, object')).toBeNull();
    unmount();
    adminStore.setModule('audition_tracker', false);
    renderAt('/casting/auditions');
    expect(await screen.findByText(/is switched off|turned off|switched off/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Watch my tape' })).toBeNull();
  });

  it('the My auditions link shows only while the switch is on', async () => {
    useSession.setState({ accountId: 'member' });
    adminStore.setModule('audition_tracker', true);
    const { unmount } = renderAt('/casting');
    expect(await screen.findByRole('link', { name: 'My auditions' })).toHaveAttribute('href', '/casting/auditions');
    unmount();
    adminStore.setModule('audition_tracker', false);
    const { container } = renderAt('/casting');
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it('the poster sees "Watch self-tape" on a self-tape call while Self-tapes is on, "Watch their reel" otherwise', async () => {
    useSession.setState({ accountId: 'lab' }); // Rosa posts the call
    setAll(true);
    const id = await newCall('Tide tables');
    await c.apply(as('m-maya'), { castingCallId: id, message: msg, link: 'https://vimeo.com/123456789', slated: true, adult: true });
    const routes = [{ path: '/', element: <ApplicationsPanel target={{ castingCallId: id }} isPoster /> }];
    const show = () => render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter(routes)} /></QueryClientProvider>);
    const { unmount } = show();
    expect(await screen.findByRole('link', { name: /Watch self-tape/ })).toHaveAttribute('href', 'https://vimeo.com/123456789');
    unmount();
    adminStore.setModule('casting_self_tapes', false);
    show();
    expect(await screen.findByRole('link', { name: /Watch their reel/ })).toBeInTheDocument();
  });

  it('reel_popup: nothing sent with a casting application plays on the page, on either casting page, even when the call is edited after the tape came in', async () => {
    useSession.setState({ accountId: 'lab' }); // Rosa posts the call
    adminStore.setModule('reel_popup', true);
    // The real pages, as the poster sees them: the page is what knows how the call auditions.
    const plainOnBothPages = async (id: string) => {
      for (const element of [<CastingCallPage />, <StudioCastingCall />]) {
        const router = createMemoryRouter([{ path: '/casting/:id', element }], { initialEntries: [`/casting/${id}`] });
        const { unmount } = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
        const link = await screen.findByRole('link', { name: /Watch (self-tape|their reel)/ });
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('href', 'https://vimeo.com/123456789');
        expect(screen.queryByRole('button', { name: /Watch (self-tape|their reel)|Play the reel/ })).toBeNull();
        expect(document.querySelector('iframe, video')).toBeNull();
        unmount();
      }
    };
    try {
      setAll(true);
      const id = await newCall('Low tide', 'self_tape');
      expect((await c.apply(as('m-maya'), { castingCallId: id, message: msg, link: 'https://vimeo.com/123456789', slated: true, adult: true })).ok).toBe(true);
      await plainOnBothPages(id);
      for (const audition of ['in_person', null] as const) { // what the reviews found: the type can change, or be cleared, afterwards
        await newCall('Low tide', audition, id);
        expect((await c.getCastingCall(as('m-rosa'), id))!.audition ?? null).toBe(audition);
        await plainOnBothPages(id);
      }
    } finally { adminStore.setModule('reel_popup', false); }
  });
});
