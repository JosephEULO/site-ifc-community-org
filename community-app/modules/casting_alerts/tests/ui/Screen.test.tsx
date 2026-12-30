/** Casting alerts: starting an alert from the empty one, a refusal shown as it came, pausing and stopping, and the recent list. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
const who = vi.hoisted(() => ({ signedIn: true }));
vi.mock('@/core/public', async (orig) => ({
  ...(await orig<typeof import('@/core/public')>()),
  isSignedIn: () => who.signedIn,
}));
import Screen from '../../ui/Screen';
import type { Alert, AlertPage, AlertsApi } from '../../client/api';

const empty: Alert = { role_kinds: [], production_types: [], place: '', include_remote: true, union_status: 'any', paid_only: false, push: true, paused: false };
const page = (alert: Alert | null = null): AlertPage => ({
  alert, empty,
  choices: { role_kinds: ['lead', 'voice'], production_types: ['short', 'feature'], union_status: ['any', 'non_union', 'union'], place_max: 80, daily_cap: 10 },
});
function fakeApi(p: AlertPage = page(), over: Partial<AlertsApi> = {}) {
  return {
    load: vi.fn(async () => p), recent: vi.fn(async () => []),
    save: vi.fn(async (a: Alert) => ({ ok: true as const, value: { alert: a } })), stop: vi.fn(async () => ({ ok: true as const, value: true as const })),
    ...over,
  } as unknown as AlertsApi & Record<string, ReturnType<typeof vi.fn>>;
}
const show = (api: AlertsApi) => render(<MemoryRouter><Screen api={api} /></MemoryRouter>);

describe('casting alerts', () => {
  it('starts an alert with the member’s choices', async () => {
    const api = fakeApi();
    show(api);
    expect(await screen.findByText('You have no alert yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Lead' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Short' }));
    await userEvent.type(screen.getByLabelText('Where'), 'Brooklyn');
    await userEvent.click(screen.getByRole('radio', { name: 'Non-union' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Paid calls only' }));
    await userEvent.click(screen.getByRole('button', { name: 'Start my alert' }));
    expect(api.save).toHaveBeenCalledWith({ ...empty, role_kinds: ['lead'], production_types: ['short'], place: 'Brooklyn', union_status: 'non_union', paid_only: true });
    expect(await screen.findByRole('status')).toHaveTextContent('Saved.');
    expect(screen.getByRole('button', { name: 'Stop alerts' })).toBeInTheDocument();
  });

  it('shows a refusal as the data service wrote it', async () => {
    const api = fakeApi(page(), { save: vi.fn(async () => ({ ok: false as const, error: { status: 400, error: 'refused', errors: ['Keep the place to 80 characters.'] } })) });
    show(api);
    await userEvent.click(await screen.findByRole('button', { name: 'Start my alert' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Keep the place to 80 characters.');
  });

  it('pauses and stops an existing alert, and lists recent alerts', async () => {
    const api = fakeApi(page({ ...empty, role_kinds: ['voice'] }), {
      recent: vi.fn(async () => [{ call_id: 'c1', title: 'Voice for an animated short', location: '', remote: true, paid: true, closes_on: null, open: true, alerted_at: '2026-12-29T10:00:00Z' }]),
    });
    show(api);
    expect(await screen.findByText('Your alert is on.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Voice' })).toBeChecked();
    expect(screen.getByRole('link', { name: 'Voice for an animated short' })).toHaveAttribute('href', '/casting/c1');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Pause my alert' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ paused: true }));
    await userEvent.click(screen.getByRole('button', { name: 'Stop alerts' }));
    expect(api.stop).toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent('Alerts stopped.');
  });

  it('a signed-out visitor gets the guest page, and no member data is asked for', () => {
    who.signedIn = false;
    try {
      const api = fakeApi();
      show(api);
      expect(screen.getByRole('link', { name: 'Request an invite' })).toHaveAttribute('href', '/join');
      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
      expect(api.load).not.toHaveBeenCalled();
      expect(api.recent).not.toHaveBeenCalled();
    } finally { who.signedIn = true; }
  });
});
