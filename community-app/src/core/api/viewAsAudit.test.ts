/** Audit M4: each start and end of View as is reported to the data service's audit log, without the X-View-As header. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSessionToken } from './cloudflareClient';
import { installViewAsAudit, logViewAsEnd, viewAsAuditSettled } from './viewAsAudit';
import { useViewAsStore, viewAsLevelForCall } from '../viewAs';

type Sent = { path: string; body: unknown; viewAs: string | null };
let sent: Sent[];
let nextId: number;
let uninstall: () => void;

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  setSessionToken('tok'.padEnd(40, 'z'));
  window.sessionStorage.clear();
  useViewAsStore.setState({ tier: null, memberId: null });
  sent = []; nextId = 41;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    const headers = (init.headers ?? {}) as Record<string, string>;
    sent.push({ path, body: init.body ? JSON.parse(String(init.body)) : null, viewAs: headers['X-View-As'] ?? null });
    const answer = path === '/admin/view-as/start' ? { id: ++nextId, startedAt: '2026-12-12T10:00:00.000Z' } : { ok: true };
    return new Response(JSON.stringify(answer), { status: 200 });
  }));
  uninstall = installViewAsAudit();
});
afterEach(() => { uninstall(); useViewAsStore.setState({ tier: null, memberId: null }); setSessionToken(null); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('View as in the audit log (audit M4)', () => {
  it('reports the start, a change of level (end, then start), and the exit, in order', async () => {
    useViewAsStore.getState().start('admin-1', 'talent');
    await viewAsAuditSettled();
    useViewAsStore.getState().start('admin-1', 'visitor');
    await viewAsAuditSettled();
    useViewAsStore.getState().stop();
    await viewAsAuditSettled();
    expect(sent.map((s) => [s.path, s.body])).toEqual([
      ['/admin/view-as/start', { level: 'talent' }],
      ['/admin/view-as/end', { id: 42 }],
      ['/admin/view-as/start', { level: 'visitor' }],
      ['/admin/view-as/end', { id: 43 }],
    ]);
    expect(sent.every((s) => s.viewAs === null)).toBe(true);
  });

  it('the audit calls never carry X-View-As, other calls still do', () => {
    useViewAsStore.setState({ tier: 'studio', memberId: 'admin-1' });
    expect(viewAsLevelForCall('/admin/view-as/start')).toBeNull();
    expect(viewAsLevelForCall('/admin/view-as/end')).toBeNull();
    expect(viewAsLevelForCall('/feed')).toBe('studio');
  });

  it('ending with nothing open sends nothing; the open id survives in this tab', async () => {
    await logViewAsEnd();
    expect(sent).toEqual([]);
    useViewAsStore.getState().start('admin-1', 'community');
    await viewAsAuditSettled();
    expect(window.sessionStorage.getItem('ifc-view-as-audit-v1')).toBe('42');
    await logViewAsEnd();
    expect(window.sessionStorage.getItem('ifc-view-as-audit-v1')).toBeNull();
  });
});
