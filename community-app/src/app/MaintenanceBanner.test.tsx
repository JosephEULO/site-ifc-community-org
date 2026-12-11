/**
 * The maintenance write-pause (DEV-PROD-001 Phase 0 step 4): while the data service answers 503 read_only_maintenance,
 * the app shows "Back soon" at the top of every page. It learns it from GET /maintenance or from any refused change.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, plainError, setSessionToken } from '@/core/api/cloudflareClient';
import { checkMaintenance, useMaintenance } from '@/core/api/maintenance';
import { MaintenanceBanner } from './MaintenanceBanner';

const PAUSED = { error: 'read_only_maintenance', errors: ['The Collective is read-only for a short while for maintenance.'] };

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  useMaintenance.setState({ readOnly: false });
  setSessionToken(null);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('maintenance write-pause', () => {
  it('a refused change with read_only_maintenance turns read-only on, and keeps the service’s words', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(PAUSED), { status: 503 })));
    const r = await call('/posts/save', { body: { text: 'hi' } });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.status).toBe(503);
      expect(r.error.error).toBe('read_only_maintenance');
      expect(r.error.errors[0]).toMatch(/read-only/);
    }
    expect(useMaintenance.getState().readOnly).toBe(true);
  });

  it('other refusals leave it off', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 })));
    await call('/posts/save', { body: {} });
    expect(useMaintenance.getState().readOnly).toBe(false);
  });

  it('the public status turns it on and off; an unreachable or old service changes nothing', async () => {
    const answers = [{ read_only: true }, { read_only: false }];
    const f = vi.fn(async () => new Response(JSON.stringify(answers.shift())));
    await checkMaintenance('https://api.test', f as unknown as typeof fetch);
    expect(f).toHaveBeenCalledWith('https://api.test/maintenance');
    expect(useMaintenance.getState().readOnly).toBe(true);
    await checkMaintenance('https://api.test', f as unknown as typeof fetch);
    expect(useMaintenance.getState().readOnly).toBe(false);
    useMaintenance.setState({ readOnly: true });
    await checkMaintenance('https://api.test', (async () => { throw new Error('offline'); }) as unknown as typeof fetch);
    await checkMaintenance('https://api.test', (async () => new Response('not found', { status: 404 })) as unknown as typeof fetch);
    expect(useMaintenance.getState().readOnly).toBe(true);
  });

  it('the banner says "Back soon" only while read-only', () => {
    render(<MaintenanceBanner />);
    expect(screen.queryByRole('region', { name: 'Maintenance' })).toBeNull();
    act(() => useMaintenance.getState().setReadOnly(true));
    const bar = screen.getByRole('region', { name: 'Maintenance' });
    expect(bar.textContent).toMatch(/Back soon/);
    expect(bar.textContent).toMatch(/read-only/);
  });

  it('the code has its own plain words', () => {
    expect(plainError('read_only_maintenance')).toMatch(/read-only/);
  });
});
