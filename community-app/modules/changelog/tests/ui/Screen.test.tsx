/** The /changelog: items with credits for guests and members, the credit setting, 👏 / ✓ / comments, Report as bug, and the Super Admin's editor. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { parseLinks, type Changelog, type ChangelogApi, type Comment, type Item } from '../../client/api';

const env = vi.hoisted(() => ({ signedIn: true }));
vi.mock('@/core/public', async (orig) => ({
  ...(await orig<typeof import('@/core/public')>()),
  isSignedIn: () => env.signedIn,
}));
import Screen from '../../ui/Screen';

const fix: Item = {
  id: 'cl-fix00001', kind: 'fix', title: 'Sign-in codes arrive faster', body: 'Codes now come in seconds.', shipped_on: '2027-01-10',
  published: true, retired: false, credits: [{ name: 'Ann Lee' }, { name: 'Ben Ode' }],
  counts: { comments: 2, claps: 5, works: 3 }, mine: { clapped: false, works: false },
};
const page = (over: Partial<Changelog> = {}, items: Item[] = [fix]): Changelog => ({ can_edit: false, comments_on: true, signed_in: true, items, ...over });
const comments: Comment[] = [
  { id: 'c1', body: 'Still slow on my phone.', created_at: '2027-01-11T10:00:00Z', name: 'Cara', handle: 'cara', team: false, mine: true, reported: false, can_delete: true, can_report: true },
  { id: 'c2', body: 'Looking at it.', created_at: '2027-01-11T11:00:00Z', name: 'Boss', handle: 'boss', team: true, mine: false, reported: false, can_delete: false, can_report: false },
];
const ok = async () => ({ ok: true as const });
const api = (p: Changelog | null = page(), hide = false): ChangelogApi => ({
  list: vi.fn(async () => p), myCredit: vi.fn(async () => hide), setCredit: vi.fn(ok),
  add: vi.fn(ok), edit: vi.fn(ok), publish: vi.fn(ok), retire: vi.fn(ok),
  comments: vi.fn(async () => comments), comment: vi.fn(ok), deleteComment: vi.fn(ok), reportBug: vi.fn(ok), clap: vi.fn(ok), works: vi.fn(ok),
});
const show = (a: ChangelogApi) => render(<MemoryRouter><Screen api={a} /></MemoryRouter>);

beforeEach(() => { env.signedIn = true; });

describe('Changelog', () => {
  it('guests see items, who they thank and the counts, with a sign-in link and no buttons', async () => {
    env.signedIn = false;
    const a = api(page({ signed_in: false }, [{ ...fix, mine: undefined }]));
    show(a);
    expect(await screen.findByRole('heading', { name: 'Sign-in codes arrive faster' })).toBeInTheDocument();
    expect(screen.getByTestId('credits')).toHaveTextContent('Thanks to Ann Lee, Ben Ode');
    expect(screen.getByTestId('counts')).toHaveTextContent('5 claps · 3 say it works · 2 comments');
    expect(screen.getByRole('link', { name: 'Sign in to join in' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /claps/ })).not.toBeInTheDocument();
    expect(a.myCredit).not.toHaveBeenCalled();
  });

  it('members: 👏, ✓ Works for me and comments, with team replies marked and Report as bug on their own', async () => {
    const a = api();
    show(a);
    fireEvent.click(await screen.findByRole('button', { name: /5 claps/ }));
    await waitFor(() => expect(a.clap).toHaveBeenCalledWith('cl-fix00001', true));
    fireEvent.click(screen.getByRole('button', { name: /3 say it works/ }));
    await waitFor(() => expect(a.works).toHaveBeenCalledWith('cl-fix00001', true));
    fireEvent.click(screen.getByRole('button', { name: /2 comments/ }));
    expect(await screen.findByText('Still slow on my phone.')).toBeInTheDocument();
    expect(screen.getByText('Team')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Report as bug' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Report as bug' }));
    await waitFor(() => expect(a.reportBug).toHaveBeenCalledWith('c1'));
    fireEvent.change(screen.getByLabelText('Add a comment'), { target: { value: 'Works on Android now' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(a.comment).toHaveBeenCalledWith('cl-fix00001', 'Works on Android now'));
  });

  it('features get no ✓ Works for me', async () => {
    show(api(page({}, [{ ...fix, kind: 'feature', title: 'Dark mode' }])));
    await screen.findByRole('heading', { name: 'Dark mode' });
    expect(screen.queryByRole('button', { name: /say it works/ })).not.toBeInTheDocument();
  });

  it('the credit setting: on by default, turned off with one tap', async () => {
    const a = api();
    show(a);
    fireEvent.click(await screen.findByRole('button', { name: 'Don\'t show my name' }));
    await waitFor(() => expect(a.setCredit).toHaveBeenCalledWith(true));
  });

  it('the Super Admin adds a draft with links, and publishes or retires items', async () => {
    const a = api(page({ can_edit: true }, [{ ...fix, published: false, links: [], credits_hidden: 1 }]));
    show(a);
    expect(await screen.findByText('1 more person asked not to be named.')).toBeInTheDocument();
    expect(screen.getByText('Draft')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Uploads resume' } });
    fireEvent.change(screen.getByLabelText('Bug reports and ideas it came from'), { target: { value: 'not a link' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add as a draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Each line needs bug or idea');
    const id = '0f8c2a4e-1111-4222-8333-944445555666';
    fireEvent.change(screen.getByLabelText('Bug reports and ideas it came from'), { target: { value: `bug ${id}` } });
    fireEvent.click(screen.getByRole('button', { name: 'Add as a draft' }));
    await waitFor(() => expect(a.add).toHaveBeenCalledWith(expect.objectContaining({ kind: 'fix', title: 'Uploads resume', links: [{ kind: 'bug', id }] })));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(a.publish).toHaveBeenCalledWith('cl-fix00001', true));
    fireEvent.click(screen.getByRole('button', { name: 'Retire' }));
    await waitFor(() => expect(a.retire).toHaveBeenCalledWith('cl-fix00001', true));
  });

  it('an empty changelog and a failed load', async () => {
    const { unmount } = show(api(page({}, [])));
    expect(await screen.findByText('Nothing here yet')).toBeInTheDocument();
    unmount();
    show(api(null));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('reads links typed one per line', () => {
    const id = '0f8c2a4e-1111-4222-8333-944445555666';
    expect(parseLinks(`bug ${id}\nIDEA: ${id.toUpperCase()}\n\n`)).toEqual([{ kind: 'bug', id }, { kind: 'idea', id }]);
    expect(parseLinks('post 123')).toBeNull();
    expect(parseLinks('')).toEqual([]);
  });
});
