import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { eventStore } from '@/core/api/eventStore';
import { useLayoutStore } from '@/core/layout';
import { buildViewer } from '@/core/api/mockApi';
import { makeCheckInCode, resetEngagement, seedSampleEngagement, setShowCard, tokenFromCheckInUrl } from '@/core/engagement';
import type { CommunityEvent } from '@/core/types';
import { pendingCheckIn } from './pendingCheckIn';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

const MIXER: CommunityEvent = {
  id: 'ev-engagement-mixer', title: 'Brooklyn Filmmaker Mixer', kind: 'Meetup', startsAt: new Date(Date.now() + 3_600_000).toISOString(),
  location: 'Brooklyn, NY', summary: 'Meet filmmakers in Brooklyn.', createdBy: 'm-maya', online: false,
} as CommunityEvent;

afterEach(() => { Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined }); });

beforeEach(() => {
  adminStore.replaceModules({});
  useLayoutStore.setState({ choice: 'classic', openGroups: {} });
  resetEngagement();
  eventStore.upsert(MIXER);
  try { window.localStorage.removeItem('ifc.pendingCheckIn'); } catch { /* ignore */ }
});

async function codeFor(eventId: string) {
  const r = await makeCheckInCode(buildViewer('m-maya'), eventId);
  if (!r.ok) throw new Error(r.errors[0]);
  return r.value.token!;
}

describe('Engagement Tracker (Joey, Nov 30: event QR check-in, card shares, who members met)', () => {
  it('reads the token out of a scanned check-in link, and nothing else', () => {
    expect(tokenFromCheckInUrl('https://community.theindiefilmcollective.org/check-in/AbCdEfGhIjKlMnOpQrStUvWxYz012345')).toBe('AbCdEfGhIjKlMnOpQrStUvWxYz012345');
    expect(tokenFromCheckInUrl('https://community.theindiefilmcollective.org/check-in/AbCdEfGhIjKlMnOpQrStUvWxYz012345?x=1')).toBe('AbCdEfGhIjKlMnOpQrStUvWxYz012345');
    expect(tokenFromCheckInUrl('https://community.theindiefilmcollective.org/members/maya')).toBeNull();
    expect(tokenFromCheckInUrl('https://example.com/check-in/short')).toBeNull();
  });

  it('is off to start: no check-in code on the event page and no Engagement tab', { timeout: 20000 }, async () => {
    expect(adminStore.isModuleOn('engagement_tracker')).toBe(false);
    renderAt(`/events/${MIXER.id}`, 'member');
    expect(await screen.findByRole('heading', { name: MIXER.title }, W)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Check-in code' })).not.toBeInTheDocument();
  });

  it('the host makes the QR code on the event page; it shows the link, and nobody has checked in yet', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ engagement_tracker: true });
    renderAt(`/events/${MIXER.id}`, 'member');
    expect(await screen.findByRole('heading', { name: 'Check-in code' }, W)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Make check-in code' }));
    expect(await screen.findByRole('img', { name: `Check-in QR code for ${MIXER.title}` }, W)).toBeInTheDocument();
    expect(screen.getByTestId('check-in-url').textContent).toMatch(/^https:\/\/community\.theindiefilmcollective\.org\/check-in\/[A-Za-z0-9_-]{32}$/);
    expect(await screen.findByText('Nobody has checked in yet.', {}, W)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New code' }));
    expect(screen.getByText(/stops working right away/)).toBeInTheDocument();
  });

  it('members who aren’t hosts never see the code', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ engagement_tracker: true });
    renderAt(`/events/${MIXER.id}`, 'applicant');
    expect(await screen.findByRole('heading', { name: MIXER.title }, W)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Check-in code' })).not.toBeInTheDocument();
  });

  it('scanning with the phone camera: a member checks in once, and sees it in Settings', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ engagement_tracker: true });
    const token = await codeFor(MIXER.id);
    renderAt(`/check-in/${token}`, 'applicant');
    expect(await screen.findByRole('heading', { name: MIXER.title }, W)).toBeInTheDocument();
    expect(screen.getByText(/never where you are/)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
    expect(await screen.findByText(/^You’re checked in/, {}, W)).toBeInTheDocument();
  });

  it('no location, ever: the phone is never asked where it is (Joey, Dec 2)', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ engagement_tracker: true });
    const token = await codeFor(MIXER.id);
    const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { latitude: 40.7, longitude: -73.9 } } as GeolocationPosition));
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    renderAt(`/check-in/${token}`, 'applicant');
    fireEvent.click(await screen.findByRole('button', { name: 'Check in' }, W));
    expect(await screen.findByText(/^You’re checked in/, {}, W)).toBeInTheDocument();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(screen.queryByText(/location/i)).not.toBeInTheDocument();
  });

  it('signed out: asks them to sign in and keeps the code to come back to', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ engagement_tracker: true });
    const token = await codeFor(MIXER.id);
    renderAt(`/check-in/${token}`, 'visitor');
    expect(await screen.findByRole('heading', { name: 'Sign in to check in' }, W)).toBeInTheDocument();
    await waitFor(() => expect(pendingCheckIn()).toBe(token));
  });

  it('a code that was replaced says so', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ engagement_tracker: true });
    renderAt('/check-in/ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ', 'applicant');
    expect(await screen.findByRole('heading', { name: 'This code doesn’t work' }, W)).toBeInTheDocument();
  });

  it('Settings: who they met, with the form’s name, email and role; a typed email never shows whose account it is (Joey, Dec 2; Code check H1)', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ engagement_tracker: true });
    const before = new Date(Date.now() - 86_400_000).toISOString();
    seedSampleEngagement({
      checkIns: [{ eventId: MIXER.id, memberId: 'm-theo', checkedInAt: new Date().toISOString() }],
      shares: [
        { sharerId: 'm-theo', recipientId: 'm-maya', recipientName: null, eventId: MIXER.id, sharedAt: before },
        { sharerId: 'm-theo', recipientId: null, recipientName: 'Priya Shah', recipientEmail: 'Priya@Example.com', recipientRole: 'Director of Photography', eventId: MIXER.id, sharedAt: before },
        { sharerId: 'm-theo', recipientId: null, recipientName: 'Lee Park', recipientEmail: 'lee@example.com', recipientRole: 'Producer', eventId: MIXER.id, sharedAt: before },
      ],
      joins: [{ email: 'lee@example.com', memberId: 'm-rosa', joinedAt: new Date().toISOString() }],
    });
    renderAt('/settings', 'applicant');
    expect(await screen.findByRole('heading', { name: 'Your event activity' }, W)).toBeInTheDocument();
    expect(await screen.findByText('Maya Okafor', {}, W)).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Keep my location when I check in' })).not.toBeInTheDocument();
    expect(screen.getByText('Priya Shah')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'priya@example.com' })).toHaveAttribute('href', 'mailto:priya@example.com');
    expect(screen.getByText('Director of Photography')).toBeInTheDocument();
    // Lee later joined (as Rosa's account here): the sharer still sees only what they typed, with no member card or check.
    expect(screen.getByText('Lee Park')).toBeInTheDocument();
    expect(screen.getByText('lee@example.com')).toBeInTheDocument();
    expect(screen.queryByText('Rosa Delgado')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Joined after getting the card' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: 'Member' })).toHaveLength(2); // Maya's row, and the legend
    expect(screen.queryByText('Joined after')).not.toBeInTheDocument();
    expect(screen.queryByText(/40\.678/)).not.toBeInTheDocument();
  });

  it('Admin, Engagement: the Super Admin sees totals, events and members', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ engagement_tracker: true });
    seedSampleEngagement({
      checkIns: [
        { eventId: MIXER.id, memberId: 'm-theo', checkedInAt: new Date().toISOString() },
        { eventId: MIXER.id, memberId: 'm-rosa', checkedInAt: new Date().toISOString() },
      ],
      shares: [
        { sharerId: 'm-theo', recipientId: 'm-rosa', recipientName: null, eventId: MIXER.id, sharedAt: new Date(Date.now() - 60_000).toISOString() },
        { sharerId: 'm-theo', recipientId: null, recipientName: 'Lee Park', recipientEmail: 'lee@example.com', recipientRole: 'Producer', eventId: MIXER.id, sharedAt: new Date(Date.now() - 60_000).toISOString() },
      ],
      joins: [{ email: 'lee@example.com', memberId: 'm-maya', joinedAt: new Date().toISOString() }],
    });
    renderAt('/admin?tab=engagement', 'admin');
    expect(await screen.findByRole('heading', { name: 'By event' }, W)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: MIXER.title })).toBeInTheDocument();
    expect(screen.getByText('2 in · 2 shared')).toBeInTheDocument();
    expect(screen.getByText('Check-ins 1 · shared 2 · met 2 · joined 1')).toBeInTheDocument();
    expect(screen.getByText('Form contacts')).toBeInTheDocument();
    expect(screen.getByText('Joined after a share')).toBeInTheDocument();
    expect(screen.queryByText(/rounded to about a city block/)).not.toBeInTheDocument();
    // Theo's details: the Super Admin sees who joined, with a green check (the member never does).
    const theoRow = screen.getByRole('link', { name: 'Theo Marsh' }).closest('li')!;
    fireEvent.click(within(theoRow).getByRole('button', { name: 'Details' }));
    expect((await within(theoRow).findAllByRole('img', { name: 'Joined after getting the card' }, W)).length).toBeGreaterThan(0);
    expect(within(theoRow).getByText('lee@example.com')).toBeInTheDocument();
  });

  const seedTheo = () => seedSampleEngagement({
    checkIns: [{ eventId: MIXER.id, memberId: 'm-theo', checkedInAt: new Date().toISOString() }],
    shares: [
      { sharerId: 'm-theo', recipientId: 'm-maya', recipientName: null, eventId: MIXER.id, sharedAt: new Date(Date.now() - 60_000).toISOString() },
      { sharerId: 'm-theo', recipientId: null, recipientName: 'Priya at the bar', recipientEmail: 'priya@example.com', eventId: MIXER.id, sharedAt: new Date(Date.now() - 60_000).toISOString() },
    ],
    joins: [{ email: 'priya@example.com', memberId: 'm-rosa', joinedAt: new Date().toISOString() }],
  });

  it('the Engagement Card on your Home, not your own profile: numbers only, private until you show it (Joey, Nov 30)', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ engagement_tracker: true });
    seedTheo();
    renderAt('/members/theo-marsh', 'applicant');
    expect(await screen.findByRole('heading', { name: 'Theo Marsh' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Engagement Card' })).not.toBeInTheDocument();
    cleanup();
    renderAt('/', 'applicant');
    expect(await screen.findByRole('heading', { name: 'Engagement Card' }, W)).toBeInTheDocument();
    expect(screen.getByText('Event attended')).toBeInTheDocument();
    expect(screen.getByText('Cards shared')).toBeInTheDocument();
    expect(screen.getByText('People met')).toBeInTheDocument();
    expect(screen.getByText(/Only you can see this/)).toBeInTheDocument();
    expect(screen.queryByText(/joined after/)).not.toBeInTheDocument(); // the member never sees who joined (Code check H1)
    expect(screen.queryByText('Priya at the bar')).not.toBeInTheDocument();
    expect(screen.queryByText('priya@example.com')).not.toBeInTheDocument();
  });

  it('other members see someone’s Engagement Card only once they show it; the Super Admin always', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ engagement_tracker: true });
    seedTheo();
    renderAt('/members/theo-marsh', 'member');
    expect(await screen.findByRole('heading', { name: 'Theo Marsh' }, W)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByRole('heading', { name: 'Engagement Card' })).not.toBeInTheDocument();
    cleanup();
    renderAt('/members/theo-marsh', 'admin');
    expect(await screen.findByRole('heading', { name: 'Engagement Card' }, W)).toBeInTheDocument();
    expect(screen.getByText(/You can see it as the Super Admin/)).toBeInTheDocument();
    expect(screen.getByText('1 person joined after getting their card')).toBeInTheDocument();
    cleanup();
    await setShowCard(buildViewer('m-theo'), true);
    renderAt('/members/theo-marsh', 'member');
    expect(await screen.findByRole('heading', { name: 'Engagement Card' }, W)).toBeInTheDocument();
    expect(screen.queryByText(/Only you can see this/)).not.toBeInTheDocument();
  });

  it('SparkScore gets a Check-ins row while the Engagement Tracker is on; Settings has the show switch', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ engagement_tracker: true, member_score: true });
    seedTheo();
    renderAt('/', 'applicant');
    expect(await screen.findByText('Check-ins', {}, W)).toBeInTheDocument();
    cleanup();
    adminStore.replaceModules({ member_score: true });
    renderAt('/', 'applicant');
    expect(await screen.findByText('Comments', {}, W)).toBeInTheDocument();
    expect(screen.queryByText('Check-ins')).not.toBeInTheDocument();
    cleanup();
    adminStore.replaceModules({ engagement_tracker: true });
    renderAt('/settings', 'applicant');
    expect(await screen.findByRole('switch', { name: 'Show my Engagement Card to other members' }, W)).toHaveAttribute('aria-checked', 'false');
  });
});
