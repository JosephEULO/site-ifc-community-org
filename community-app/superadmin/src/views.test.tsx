/** The Super Admin site's four views over the catalog: Menu group, Level, Status, Recently changed with Undo. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { DATA_URL } from './api';

const mod = (id: string, label: string, extra: Record<string, unknown>) => ({
  id, label, description: `${label} description.`, group: 'everyday', defaultOn: true, optIn: false, level: 'module', code: 'M-' + id.toUpperCase(),
  parent: null, on: true, set: false, effective: true, needsSetup: false, ...extra,
});
let state: Record<string, boolean>;
let changes: { id: string; at: string; module: string; on: boolean; actor: { id: string; name: string } | null }[];
const posts: { path: string; body: unknown }[] = [];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('ifc.superadmin.session', 'tok');
  window.history.replaceState(null, '', '/');
  posts.length = 0;
  state = { messages: false, chat_photos: true, turnstile: false, grouped_menu: false };
  changes = [{ id: '1', at: '2026-12-13T01:00:00.000Z', module: 'messages', on: false, actor: { id: 'a', name: 'Test Admin' } }];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace(DATA_URL, '');
    const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (path === '/viewer') return reply({ profile: { display_name: 'Test Admin', platform_role: 'super_admin' } });
    if (path === '/admin/modules/catalog') return reply({
      levels: ['core', 'module', 'feature', 'connector', 'app', 'lab'], groups: [{ id: 'everyday', label: 'Everyday' }],
      core: [{ id: 'core_signin', label: 'Sign-in', description: 'Codes.', level: 'core', code: 'K-SIGNIN' }],
      modules: [
        mod('messages', 'Messages', { on: state.messages }),
        mod('chat_photos', 'Send photos in messages', { level: 'feature', parent: 'messages', code: 'F-CHAT-PHOTOS', on: state.chat_photos, defaultOn: false, optIn: true }),
        mod('turnstile', 'Cloudflare Turnstile', { level: 'connector', parent: 'core_signin', code: 'C-TURNSTILE', on: state.turnstile, needsSetup: true, group: 'signin' }),
        mod('grouped_menu', 'Grouped menu', { level: 'lab', code: 'L-GROUPED-MENU', on: state.grouped_menu, group: 'menu' }),
      ],
    });
    if (path === '/admin/modules/changes') return reply(changes);
    if (path.startsWith('/admin/modules/') && init.method === 'POST') {
      const id = path.split('/').pop()!; const on = JSON.parse(String(init.body)).on as boolean;
      posts.push({ path, body: { on } }); state[id] = on;
      changes = [{ id: String(changes.length + 1), at: new Date().toISOString(), module: id, on, actor: { id: 'a', name: 'Test Admin' } }, ...changes];
      return reply(true);
    }
    return new Response('{}', { status: 404 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe('Super Admin site views', () => {
  it('Level: core areas, modules with their features nested, connectors and lab, with codes; remembered', async () => {
    const user = userEvent.setup();
    const first = render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Level' }));
    expect(screen.getByRole('heading', { name: 'Core · 1' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Connectors · 1' })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Features of Messages' })).getByRole('switch', { name: 'Send photos in messages' })).toBeInTheDocument();
    expect(screen.getByText(/has no effect while Messages is off/)).toBeInTheDocument();
    expect(screen.getByText('K-SIGNIN')).toBeInTheDocument();
    first.unmount();
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Level' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('Status: On / Off / Needs setup with counts', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Status' }));
    expect(screen.getByRole('heading', { name: 'On · 1' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Off · 2' })).toBeInTheDocument();
    const needs = screen.getByRole('heading', { name: 'Needs setup · 1' }).closest('section')!;
    expect(within(needs).getByRole('switch', { name: 'Cloudflare Turnstile' })).toBeInTheDocument();
  });

  it('Recently changed: who, what and when, and Undo uses the same switch route', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Recently changed' }));
    const list = await screen.findByRole('list', { name: 'Recently changed' });
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Test Admin turned off Messages');
    await user.click(within(list).getByRole('button', { name: 'Undo the change to Messages' }));
    expect(posts).toEqual([{ path: '/admin/modules/messages', body: { on: true } }]);
    expect(await screen.findByText('Test Admin turned on Messages')).toBeInTheDocument();
  });
});
