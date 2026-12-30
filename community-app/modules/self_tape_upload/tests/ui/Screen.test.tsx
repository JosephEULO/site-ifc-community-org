/** Self-tapes: the member's tape calls, uploading with the browser's own checks first, replacing and taking down, watching through a play link, and the poster's list. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
const who = vi.hoisted(() => ({ signedIn: true }));
vi.mock('@/core/public', async (orig) => ({
  ...(await orig<typeof import('@/core/public')>()),
  isSignedIn: () => who.signedIn,
}));
import Screen from '../../ui/Screen';
import CallTapes from '../../ui/CallTapes';
import { fileProblem, type Limits, type MyTapeCall, type TapeApi } from '../../client/api';

const limits: Limits = { max_bytes: 95 * 1024 * 1024, kinds: ['mp4', 'mov', 'webm'], keep_days: 90, ready: true };
const rows: MyTapeCall[] = [
  { application_id: 'a1', call_id: 'c1', title: 'Night Shift', role_name: 'Mara', status: 'submitted', applied_at: '2026-12-28T10:00:00Z', closes_on: '2027-01-15', open: true, tape: null },
  { application_id: 'a2', call_id: 'c2', title: 'Harbor Lights', role_name: null, status: 'submitted', applied_at: '2026-12-20T10:00:00Z', closes_on: '2026-12-25', open: false,
    tape: { content_type: 'video/mp4', size_bytes: 52_428_800, uploaded_at: '2026-12-21T10:00:00Z' } },
];
function fakeApi(over: Partial<TapeApi> = {}) {
  return {
    limits: vi.fn(async () => limits), mine: vi.fn(async () => rows), forCall: vi.fn(async () => []),
    upload: vi.fn(async () => ({ ok: true as const, value: { content_type: 'video/mp4', size_bytes: 10, uploaded_at: '2026-12-30T10:00:00Z' } })),
    remove: vi.fn(async () => ({ ok: true as const, value: true as const })), playUrl: vi.fn(async () => 'https://data.example/m/self-tape-upload/play/abc'),
    ...over,
  } as unknown as TapeApi & Record<string, ReturnType<typeof vi.fn>>;
}
const video = (name = 'tape.mp4', type = 'video/mp4', size = 10) => new File([new Uint8Array(size)], name, { type });

describe('self-tapes', () => {
  it('the browser checks the kind and size first', () => {
    expect(fileProblem(video(), limits)).toBeNull();
    expect(fileProblem(video('tape.mov', ''), limits)).toBeNull();
    expect(fileProblem(video('notes.pdf', 'application/pdf'), limits)).toBe('kind');
    expect(fileProblem(video('tape.mp4', 'video/mp4', 11), { ...limits, max_bytes: 10 })).toBe('size');
  });

  it('lists the calls, uploads a tape to an open one and refuses the wrong kind of file', async () => {
    const api = fakeApi();
    render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Night Shift' })).toBeInTheDocument();
    expect(screen.getByText('No tape uploaded yet.')).toBeInTheDocument();
    expect(screen.getByText('Uploaded Dec 21 · 50 MB')).toBeInTheDocument();
    expect(screen.queryByText(/Replace it/)).not.toBeInTheDocument();
    const input = screen.getByLabelText(/Upload your tape/);
    await userEvent.upload(input, video('notes.pdf', 'application/pdf'), { applyAccept: false });
    expect(await screen.findByRole('alert')).toHaveTextContent('Upload an MP4, MOV or WebM video.');
    expect(api.upload).not.toHaveBeenCalled();
    await userEvent.upload(input, video());
    expect(api.upload).toHaveBeenCalledWith('a1', expect.any(File), expect.any(Function));
    expect(api.mine).toHaveBeenCalledTimes(2);
  });

  it('shows the data service’s refusal, and plays a tape through its link', async () => {
    const api = fakeApi({ upload: vi.fn(async () => ({ ok: false as const, error: { status: 409, error: 'refused', errors: ['This casting call is closed, so its tapes can’t change.'] } })) });
    render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
    await userEvent.upload(await screen.findByLabelText(/Upload your tape/), video());
    expect(await screen.findByRole('alert')).toHaveTextContent('This casting call is closed');
    await userEvent.click(screen.getByRole('button', { name: 'Watch: Harbor Lights' }));
    const player = await screen.findByLabelText('Harbor Lights');
    expect(player.tagName).toBe('VIDEO');
    expect(player).toHaveAttribute('src', 'https://data.example/m/self-tape-upload/play/abc');
  });

  it('takes a tape down on an open call', async () => {
    const open = [{ ...rows[0]!, tape: { content_type: 'video/webm', size_bytes: 1_000_000, uploaded_at: '2026-12-29T10:00:00Z' } }];
    const api = fakeApi({ mine: vi.fn(async () => open) });
    render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: /Take it down/ }));
    expect(api.remove).toHaveBeenCalledWith('a1');
  });

  it('says so when there are no tape calls yet', async () => {
    render(<MemoryRouter><Screen api={fakeApi({ mine: vi.fn(async () => []) })} /></MemoryRouter>);
    expect(await screen.findByText('No self-tape calls yet')).toBeInTheDocument();
  });

  it('the poster’s list for a call', async () => {
    const api = fakeApi({ forCall: vi.fn(async () => [{ application_id: 'a9', applicant: { id: 'p1', name: 'Ana Ruiz' }, content_type: 'video/mp4', size_bytes: 2_000_000, uploaded_at: '2026-12-29T10:00:00Z' }]) });
    render(<MemoryRouter initialEntries={['/self-tapes/call/c1']}><Routes><Route path="/self-tapes/call/:id" element={<CallTapes api={api} />} /></Routes></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Ana Ruiz' })).toBeInTheDocument();
    expect(api.forCall).toHaveBeenCalledWith('c1');
    expect(screen.getByRole('button', { name: 'Watch: Self-tape by Ana Ruiz' })).toBeInTheDocument();
  });

  it('the poster’s page says what failed in the poster’s words', async () => {
    const api = fakeApi({ forCall: vi.fn(async () => null) });
    render(<MemoryRouter initialEntries={['/self-tapes/call/c1']}><Routes><Route path="/self-tapes/call/:id" element={<CallTapes api={api} />} /></Routes></MemoryRouter>);
    expect(await screen.findByText("The uploaded self-tapes on this call couldn't be loaded.")).toBeInTheDocument();
  });

  it('a signed-out visitor gets the guest page on both pages, and no member data is asked for', async () => {
    who.signedIn = false;
    try {
      const api = fakeApi();
      const first = render(<MemoryRouter><Screen api={api} /></MemoryRouter>);
      expect(screen.getByRole('link', { name: 'Request an invite' })).toHaveAttribute('href', '/join');
      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
      first.unmount();
      render(<MemoryRouter initialEntries={['/self-tapes/call/c1']}><Routes><Route path="/self-tapes/call/:id" element={<CallTapes api={api} />} /></Routes></MemoryRouter>);
      expect(screen.getByRole('link', { name: 'Request an invite' })).toBeInTheDocument();
      expect(api.mine).not.toHaveBeenCalled();
      expect(api.limits).not.toHaveBeenCalled();
      expect(api.forCall).not.toHaveBeenCalled();
    } finally { who.signedIn = true; }
  });
});
