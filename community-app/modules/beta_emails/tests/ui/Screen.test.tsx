/** Admin › Pilot emails: the list by group, an email's preview and words, approve and save, all through a stand-in api. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import Screen from '../../ui/Screen';
import type { EmailView, PilotEmailsApi, SendStatus } from '../../client/api';

vi.mock('@/core/public', async (orig) => ({ ...(await orig<typeof import('@/core/public')>()),
  useViewer: () => ({ viewer: { member: { platformRole: 'super_admin' } } }), isSuperAdmin: () => true }));

const words = { subject: 'Two quick steps', blocks: { heading: 'Your *door*', greeting: 'Hi {{first_name}},', body: 'Welcome in.', button: 'Finish', small: 'Thanks.' } };
const fields = (['subject', 'heading', 'greeting', 'body', 'button', 'small'] as const).map((key) => ({ key, max: 600, multiline: key === 'body' || key === 'small', allowed: ['first_name'], required: [] }));
function fakeApi(extra: Partial<EmailView> = {}, sendStatus: SendStatus | null = null) {
  const view: EmailView = { id: '2', group: 'founding', name: 'Your front door', when: 'Day 2', who: 'Founding Members', sentBy: 'community', button: '/welcome',
    status: 'proposed', sendable: false, fields, placeholders: {}, proposed: words, approved: null, draft: null, missingLinks: [], versions: [], ...extra };
  const api: PilotEmailsApi = {
    list: vi.fn(async () => ({ groups: [{ id: 'founding' as const, label: 'Founding Members' }], emails: [{ ...view, approvedVersion: null, draftVersion: null }] })),
    email: vi.fn(async () => view),
    preview: vi.fn(async () => ({ subject: 'Two quick steps', html: '<p>Hi Alex</p>', text: 'Hi Alex', wording: { id: null, version: 0, status: 'proposed' }, missingLinks: [] })),
    save: vi.fn(async () => ({ ok: true as const, value: { id: 'v1', version: 1, ...words } })),
    approve: vi.fn(async () => ({ ok: true as const, value: null })),
    restore: vi.fn(async () => ({ ok: true as const, value: { id: 'v2', version: 2, ...words } })),
    sendStatus: vi.fn(async () => sendStatus),
    send: vi.fn(async () => ({ ok: true as const, queued: sendStatus?.people ?? 0, passedBy: 0 })),
  };
  return api;
}
const renderIt = (api: PilotEmailsApi) => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><Screen api={api} /></QueryClientProvider></MemoryRouter>);

describe('Pilot emails screen', () => {
  it('lists the emails by group, says saving and approving send nothing, and opens one with its preview', async () => {
    const api = fakeApi();
    const user = userEvent.setup();
    renderIt(api);
    expect(screen.getByTestId('nothing-sends')).toHaveTextContent('Saving and approving words send nothing. Only email 7 can be sent');
    expect(await screen.findByText('2 · Your front door')).toBeInTheDocument();
    expect(screen.getByTestId('status-2')).toHaveTextContent('Proposed words, not approved yet');
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const panel = await screen.findByTestId('panel-2');
    expect(await within(panel).findByTitle('Preview of Your front door')).toBeInTheDocument();
    expect(api.preview).toHaveBeenCalledWith('2', 'proposed');
    // No send control anywhere on the page.
    expect(screen.queryByRole('button', { name: /send/i })).toBeNull();
  });

  it('approves the proposed words, and saves changed words as a draft', async () => {
    const api = fakeApi();
    const user = userEvent.setup();
    renderIt(api);
    await user.click(await screen.findByRole('button', { name: 'Open' }));
    const panel = await screen.findByTestId('panel-2');
    await user.click(await within(panel).findByRole('button', { name: 'Approve these words' }));
    await waitFor(() => expect(api.approve).toHaveBeenCalledWith('2', 'proposed'));
    const subject = within(panel).getByLabelText('Subject');
    await user.clear(subject);
    await user.type(subject, 'Two steps, five minutes');
    await user.click(within(panel).getByRole('button', { name: 'Save as draft' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith('2', expect.objectContaining({ subject: 'Two steps, five minutes' })));
  });

  it('shows readable dates in the history and no Restore on the draft that is already current', async () => {
    const at = '2026-12-30T15:04:00.000Z';
    const row = (id: string, version: number, status: 'draft' | 'approved') => ({ id, version, status, approved: status === 'approved', restoredFrom: null,
      createdBy: 'Tony', createdAt: at, approvedBy: status === 'approved' ? 'Tony' : null, approvedAt: status === 'approved' ? at : null });
    const api = fakeApi({ status: 'draft', draft: { id: 'v3', version: 3, ...words }, approved: { id: 'v2', version: 2, ...words },
      versions: [row('v3', 3, 'draft'), row('v2', 2, 'approved'), row('v1', 1, 'draft')] });
    const user = userEvent.setup();
    renderIt(api);
    await user.click(await screen.findByRole('button', { name: 'Open' }));
    const panel = await screen.findByTestId('panel-2');
    const items = await within(panel).findAllByText(/^Version \d/);
    expect(items).toHaveLength(3);
    // No raw ISO time anywhere in the history.
    expect(panel.textContent).not.toContain(at);
    const rowOf = (n: number) => within(panel).getByText(new RegExp(`^Version ${n}`)).closest('li') as HTMLElement;
    expect(within(rowOf(3)).queryByRole('button', { name: 'Restore' })).toBeNull();
    expect(within(rowOf(2)).queryByRole('button', { name: 'Restore' })).toBeNull();
    expect(within(rowOf(1)).getByRole('button', { name: 'Restore' })).toBeInTheDocument();
  });

  it('email 7: no Send panel while sending is switched off', async () => {
    const api = fakeApi({ id: '7', name: 'The pilot begins' });
    const user = userEvent.setup();
    renderIt(api);
    await user.click(await screen.findByRole('button', { name: 'Open' }));
    await screen.findByTestId('panel-7');
    await waitFor(() => expect(api.sendStatus).toHaveBeenCalledWith('7'));
    expect(screen.queryByTestId('send-panel')).toBeNull();
    expect(screen.queryByRole('button', { name: /send/i })).toBeNull();
  });

  it('email 7: Send asks once more, then queues the approved version for the number shown', async () => {
    const ready: SendStatus = { id: '7', approved: { id: 'v9', version: 9, approvedAt: '2026-12-31T15:00:00.000Z' }, foundingMembers: 6, people: 4, optedOut: 1, otherLeftOut: 1, unsubscribeReady: true,
      counts: { queued: 0, sent: 0, failed: 0, cancelled: 0, people: 0 }, problems: [], missingLinks: [], ready: true };
    const api = fakeApi({ id: '7', name: 'The pilot begins', status: 'approved', approved: { id: 'v9', version: 9, ...words } }, ready);
    const user = userEvent.setup();
    renderIt(api);
    await user.click(await screen.findByRole('button', { name: 'Open' }));
    const panel = await screen.findByTestId('send-panel');
    expect(panel).toHaveTextContent('Founding Members right now: 6.');
    expect(within(panel).getByTestId('send-left-out')).toHaveTextContent('Left out: 1 who unsubscribed');
    await user.click(within(panel).getByRole('button', { name: 'Send to 4 Founding Members' }));
    expect(api.send).not.toHaveBeenCalled();
    expect(panel).toHaveTextContent('Send version 9 to 4 Founding Members now?');
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));
    expect(api.send).not.toHaveBeenCalled();
    await user.click(within(panel).getByRole('button', { name: 'Send to 4 Founding Members' }));
    await user.click(within(panel).getByRole('button', { name: 'Yes, send now' }));
    await waitFor(() => expect(api.send).toHaveBeenCalledWith('7', 'v9', 4));
    expect(await within(panel).findByRole('status')).toHaveTextContent('4 emails are on their way');
  });
});
