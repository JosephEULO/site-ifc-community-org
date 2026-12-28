import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ member: { id: 'a' } as { id: string } | null, readFails: false, listener: null as null | (() => void) }));

vi.mock('@/core/api', () => ({
  BACKEND: 'supabase',
  IS_LIVE: true,
  getSessionViewer: async () => ({ member: state.member, role: state.member ? 'member' : 'guest' }),
  getMySettings: async () => {
    const { DEFAULT_SETTINGS } = await import('@/core/settings/settingsStore');
    if (state.readFails) return DEFAULT_SETTINGS; // what a failed read answers
    return { ...DEFAULT_SETTINGS, privacy: { ...DEFAULT_SETTINGS.privacy, showOnline: false }, chat: { iconOnlyInMessages: true } };
  },
  onAccountSessionChange: (fn: () => void) => { state.listener = fn; return () => { state.listener = null; }; },
  signOut: async () => {},
}));

const { SessionSync } = await import('./SessionSync');

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('SessionSync (code check: cached data between people)', () => {
  it('keeps the cache on first load and on a token refresh, and drops it when the person changes', async () => {
    const client = new QueryClient();
    client.setQueryData(['inbox'], ['a’s private message']);
    render(<QueryClientProvider client={client}><SessionSync /></QueryClientProvider>);
    await tick();
    expect(client.getQueryData(['inbox'])).toBeDefined();

    state.listener?.();
    await tick();
    expect(client.getQueryData(['inbox'])).toBeDefined();

    state.member = null; // signed out
    state.listener?.();
    await tick();
    expect(client.getQueryData(['inbox'])).toBeUndefined();

    client.setQueryData(['inbox'], ['cached while signed out']);
    state.member = { id: 'b' }; // someone else signs in
    state.listener?.();
    await tick();
    expect(client.getQueryData(['inbox'])).toBeUndefined();
  });

  it('the saved online dot and chat button choices reach this browser (FOUNDER-001: a dot turned off stays off on every device)', async () => {
    const { settingsFor, useSettingsStore } = await import('@/core/settings/settingsStore');
    state.member = { id: 'c' };
    render(<QueryClientProvider client={new QueryClient()}><SessionSync /></QueryClientProvider>);
    await tick();
    const mine = settingsFor(useSettingsStore.getState().byMember, 'c');
    expect(mine.privacy.showOnline).toBe(false);
    expect(mine.chat.iconOnlyInMessages).toBe(true);
    // A read that fails later leaves them alone.
    state.readFails = true;
    state.listener?.();
    await tick();
    expect(settingsFor(useSettingsStore.getState().byMember, 'c').privacy.showOnline).toBe(false);
    state.readFails = false;
  });
});
