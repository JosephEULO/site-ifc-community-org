/**
 * Rough Cuts Events (Joey, 2026-11-28): the Super Admin makes events on the Rough Cuts page, members send a Rough Cut
 * shared with feedback, the Super Admin approves, and approved films make the lineup. Switch rough_cut_events, off.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useLayoutStore } from '@/core/layout';
import { submitInsightFilm } from '@/core/collab';
import { decideEntry, getEvent, listEvents, resetRoughCutEvents, sendFilm, setEventCover, withdrawEntry, createEvent } from '@/core/roughCutEvents';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

const SAMPLE = 'rce-sample-winter';
const film = (title: string, runtimeMinutes = 12) => ({
  title, logline: 'Two sisters rebuild their late father’s cinema.', videoUrl: 'https://vimeo.com/76979871', runtimeMinutes, credits: '', audience: 'members' as const,
  consentRights: true, consentPeople: true, genre: 'Drama', format: 'Short', stage: 'Rough cut', director: 'Rosa', statement: '', versionLabel: 'V1',
  opensAt: null, closesAt: null, categories: [{ key: 'story', rating: true }, { key: 'pacing', rating: false }], questions: [{ categoryKey: null, text: 'Did the ending land?' }],
});
async function share(title: string, minutes?: number) {
  const r = await submitInsightFilm(buildViewer('m-rosa'), film(title, minutes));
  if (!r.ok) throw new Error(r.errors.join(' '));
  return r.value;
}

describe('Rough Cuts events', () => {
  beforeEach(() => { useLayoutStore.setState({ choice: 'studio', openGroups: {} }); resetRoughCutEvents(); });
  afterEach(() => adminStore.setModule('rough_cut_events', false));

  it('switch off: members see no events and cannot send; the Super Admin sees them with a note', async () => {
    const rosa = buildViewer('m-rosa');
    expect(await listEvents(rosa)).toEqual([]);
    expect(await sendFilm(rosa, SAMPLE, await share('Off Night'))).toEqual({ ok: false, errors: ['Rough Cuts events are switched off right now.'] });
    useSession.setState({ accountId: 'admin' });
    renderAt('/rough-cuts');
    expect(await screen.findByText(/Members don’t see events yet/, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create an event' })).toBeTruthy();
  });

  it('switch on: the event card shows on Rough Cuts and its page shows the lineup', async () => {
    adminStore.setModule('rough_cut_events', true);
    useSession.setState({ accountId: 'member' });
    renderAt('/rough-cuts');
    const card = await screen.findByRole('link', { name: /Winter Shorts/ }, { timeout: 5000 });
    expect(within(card).getByText(/films in the lineup/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create an event' })).toBeNull();
    renderAt(`/rough-cuts/events/${SAMPLE}`);
    expect(await screen.findByRole('heading', { name: 'The lineup' }, { timeout: 5000 })).toBeTruthy();
    const watch = screen.getAllByRole('link', { name: /^Watch and leave notes / });
    expect(watch[0]!.getAttribute('href')).toBe('/rough-cuts/film-tollbooth');
    expect(watch[0]!.textContent).toBe('Watch and leave notes Tollbooth (rough cut, sample)');
    // In the lineup the film card stays clickable but isn't a second link for keyboards and screen readers.
    const lineupCard = screen.getAllByText('Tollbooth (rough cut, sample)').map((el) => el.closest('a')).find((a) => a?.getAttribute('aria-hidden') === 'true');
    expect(lineupCard?.getAttribute('tabindex')).toBe('-1');
    expect(screen.queryByText('Asks for feedback on')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Review submissions' })).toBeNull();
  });

  it('a member sends a film, the Super Admin approves it into the lineup, and the member can withdraw', async () => {
    adminStore.setModule('rough_cut_events', true);
    const rosa = buildViewer('m-rosa');
    const admin = buildViewer('m-joseph');
    const id = await share('Paper Moon');
    const sent = await sendFilm(rosa, SAMPLE, id);
    expect(sent.ok).toBe(true);
    expect((await sendFilm(rosa, SAMPLE, await share('Second Try'))).ok).toBe(false);
    expect((await listEvents(rosa)).find((e) => e.id === SAMPLE)?.myEntry?.status).toBe('waiting');
    const entry = (await getEvent(admin, SAMPLE))!.entries!.find((n) => n.film?.id === id)!;
    expect(await decideEntry(rosa, entry.id, 'approved', '')).toEqual({ ok: false, errors: ['Only the Super Admin decides the lineup.'] });
    expect((await decideEntry(admin, entry.id, 'approved', 'Second slot.')).ok).toBe(true);
    expect((await getEvent(rosa, SAMPLE))!.lineup.map((n) => n.film?.title)).toContain('Paper Moon');
    expect((await withdrawEntry(rosa, entry.id)).ok).toBe(true);
    expect((await getEvent(rosa, SAMPLE))!.lineup.map((n) => n.film?.title)).not.toContain('Paper Moon');
  });

  it('too-long films and closed events are refused', async () => {
    adminStore.setModule('rough_cut_events', true);
    const rosa = buildViewer('m-rosa');
    expect(await sendFilm(rosa, SAMPLE, await share('Long Cut', 40))).toEqual({ ok: false, errors: ['This event takes films up to 15 minutes.'] });
    const noRuntime = await submitInsightFilm(rosa, { ...film('No Runtime'), runtimeMinutes: null as unknown as number });
    if (!noRuntime.ok) throw new Error(noRuntime.errors.join(' '));
    expect(await sendFilm(rosa, SAMPLE, noRuntime.value)).toEqual({ ok: false, errors: ["Add your film's runtime first. This event takes films up to 15 minutes."] });
    const closed = await createEvent(buildViewer('m-joseph'), { title: 'Closed Night', description: '', startsAt: new Date(Date.now() + 864e5).toISOString(), place: '',
      submissionsCloseAt: null, slots: 4, maxMinutes: null, status: 'closed' });
    if (!closed.ok) throw new Error(closed.errors.join(' '));
    expect(await sendFilm(rosa, closed.value, await share('Late Cut'))).toEqual({ ok: false, errors: ['Submissions for this event are closed.'] });
  });

  it('the Super Admin approves from the review queue on the event page', async () => {
    adminStore.setModule('rough_cut_events', true);
    await sendFilm(buildViewer('m-rosa'), SAMPLE, await share('Queue Film'));
    useSession.setState({ accountId: 'admin' });
    renderAt(`/rough-cuts/events/${SAMPLE}`);
    const queue = await screen.findByRole('region', { name: 'Review submissions' }, { timeout: 5000 });
    await within(queue).findByText('Queue Film');
    fireEvent.click(within(queue).getByRole('button', { name: 'Approve' }));
    await waitFor(async () => expect((await getEvent(buildViewer('m-joseph'), SAMPLE))!.lineup.map((n) => n.film?.title)).toContain('Queue Film'));
  });

  it('the Super Admin adds a cover picture right after creating an event; it shows on the card and the event page', async () => {
    adminStore.setModule('rough_cut_events', true);
    useSession.setState({ accountId: 'admin' });
    const router = renderAt('/rough-cuts');
    fireEvent.click(await screen.findByRole('button', { name: 'Create an event' }, { timeout: 5000 }));
    expect(screen.getByText('You can add a cover picture right after you create the event.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Event name'), { target: { value: 'Spring Docs Night' } });
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '2027-03-12T19:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    const step = await screen.findByRole('dialog', { name: 'Add a cover picture' });
    expect(within(step).getByRole('button', { name: /Upload a cover/ })).toBeTruthy();
    fireEvent.click(within(step).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/rough-cuts\/events\//));
    const id = router.state.location.pathname.split('/').at(-1)!;

    // Members can't set it; the Super Admin can.
    const cover = { src: 'https://example.com/spring.jpg', focusX: 50, focusY: 40, zoom: 1 };
    expect((await setEventCover(buildViewer('m-rosa'), id, cover)).ok).toBe(false);
    expect(await setEventCover(buildViewer('m-joseph'), id, cover)).toEqual({ ok: true, value: true });
    expect((await getEvent(buildViewer('m-joseph'), id))!.cover).toEqual(cover);

    renderAt(`/rough-cuts/events/${id}`);
    expect(await screen.findByRole('img', { name: 'Cover picture for Spring Docs Night' }, { timeout: 5000 })).toBeTruthy();
    renderAt('/rough-cuts');
    const card = await screen.findByRole('link', { name: /Spring Docs Night/ }, { timeout: 5000 });
    expect(card.querySelector('img')?.getAttribute('src')).toBe('https://example.com/spring.jpg');
    // An event without a cover keeps its card as it was.
    expect(screen.getByRole('link', { name: /Winter Shorts/ }).querySelector('img')).toBeNull();
  });

  it('stays in Rough Cuts: the Screening Room shows no events', async () => {
    adminStore.setModule('rough_cut_events', true);
    useSession.setState({ accountId: 'admin' });
    adminStore.setModule('screening', true);
    renderAt('/screening');
    await screen.findByText('Late Shift', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: 'Create an event' })).toBeNull();
    expect(screen.queryByText(/Winter Shorts/)).toBeNull();
  });
});
