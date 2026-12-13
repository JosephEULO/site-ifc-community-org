/** The Super Admin site's four views over the catalog: Menu group, Level, Status, Recently changed with Undo. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { DATA_URL } from './api';

const mod = (id: string, label: string, extra: Record<string, unknown>) => ({
  id, label, description: `${label} description.`, group: 'everyday', defaultOn: true, optIn: false, level: 'module', code: 'M-' + id.toUpperCase(),
  parent: null, gate: null, on: true, set: false, effective: true, needsSetup: false, ...extra,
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
        mod('chat_photos', 'Send photos in messages', { level: 'feature', parent: 'messages', gate: 'messages', code: 'F-CHAT-PHOTOS', on: state.chat_photos, effective: state.chat_photos && state.messages, defaultOn: false, optIn: true }),
        ...('read_receipts' in state ? [mod('read_receipts', 'Read receipts', { level: 'feature', parent: 'messages', gate: 'messages', code: 'F-READ-RECEIPTS', on: state.read_receipts })] : []),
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
    expect(within(screen.getByRole('list', { name: 'Features of Messages' })).getByText(/^Messages is off, so these are off too\./)).toBeInTheDocument();
    expect(screen.getByText('K-SIGNIN')).toBeInTheDocument();
    first.unmount();
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Level' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('Status: On / Off / Needs setup with counts; a feature held by its module counts as off', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Status' }));
    // Send photos is switched on, but Messages is off: it is listed under Off, folded under Messages.
    expect(screen.getByRole('heading', { name: 'On · 0' })).toBeInTheDocument();
    const off = screen.getByRole('heading', { name: 'Off · 3' }).closest('section')!;
    expect(within(within(off).getByRole('list', { name: 'Features of Messages' })).getByRole('switch', { name: 'Send photos in messages' })).toBeChecked();
    const needs = screen.getByRole('heading', { name: 'Needs setup · 1' }).closest('section')!;
    expect(within(needs).getByRole('switch', { name: 'Cloudflare Turnstile' })).toBeInTheDocument();
  });

  it('nested switches: features fold under their module with "X of Y on"; module off holds them as set; back on restores', async () => {
    const user = userEvent.setup();
    render(<App />);
    const toggle = await screen.findByRole('button', { name: 'Messages features: 1 of 1 on' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const photos = () => within(screen.getByRole('list', { name: 'Features of Messages' })).getByRole('switch', { name: 'Send photos in messages' });
    expect(photos()).toBeDisabled();
    expect(photos()).toBeChecked();
    await user.click(screen.getByRole('switch', { name: 'Messages' }));
    expect(posts).toEqual([{ path: '/admin/modules/messages', body: { on: true } }]);
    await screen.findByRole('switch', { name: 'Messages', checked: true });
    expect(photos()).toBeEnabled();
    expect(photos()).toBeChecked();
    expect(screen.queryByText(/so these are off too/)).not.toBeInTheDocument();
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list', { name: 'Features of Messages' })).not.toBeInTheDocument();
  });

  it('Not on: every switch not in effect, with why, level, group and who turned it off; sorted; Turn on', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Not on (4)' }));
    const list = await screen.findByRole('list', { name: 'Not on' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('.label')!.textContent)).toEqual([
      'Cloudflare Turnstile C-TURNSTILE', 'Messages M-MESSAGES', 'Grouped menu L-GROUPED-MENU', 'Send photos in messages F-CHAT-PHOTOS',
    ]);
    expect(rows[0]).toHaveTextContent('Needs setup (keys missing)');
    expect(within(rows[0]!).queryByRole('button')).not.toBeInTheDocument();
    expect(rows[1]).toHaveTextContent('Switched off');
    expect(rows[1]).toHaveTextContent('Module · Everyday');
    expect(rows[1]).toHaveTextContent('Turned off by Test Admin');
    expect(rows[3]).toHaveTextContent('Off because Messages is off');

    await user.click(within(rows[2]!).getByRole('button', { name: 'Turn on Grouped menu' }));
    expect(posts).toEqual([{ path: '/admin/modules/grouped_menu', body: { on: true } }]);
    expect(await screen.findByRole('button', { name: 'Not on (3)' })).toBeInTheDocument();
  });

  it('Not on: a held feature turns its module on, after naming the others that come back', async () => {
    state.read_receipts = true;
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /^Not on \(\d+\)$/ }));
    const row = within(await screen.findByRole('list', { name: 'Not on' })).getByText('Send photos in messages', { exact: false }).closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Turn on Messages' }));
    const confirm = within(row).getByRole('group', { name: 'Turn on Messages?' });
    expect(confirm).toHaveTextContent('Turning on Messages also brings back: Read receipts.');
    expect(posts).toEqual([]);
    await user.click(within(confirm).getByRole('button', { name: 'Turn on Messages' }));
    expect(posts).toEqual([{ path: '/admin/modules/messages', body: { on: true } }]);
    await waitFor(() => expect(screen.queryByText('Off because Messages is off')).not.toBeInTheDocument());
  });

  it('Not on: "Everything is on." when nothing is off', async () => {
    state = { messages: true, chat_photos: true, turnstile: true, grouped_menu: true };
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Not on (0)' }));
    expect(screen.getByText('Everything is on.')).toBeInTheDocument();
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
