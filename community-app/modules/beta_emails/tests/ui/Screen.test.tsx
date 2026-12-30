/** Admin › Pilot emails: the list by group, an email's preview and words, approve and save, all through a stand-in api. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import Screen from '../../ui/Screen';
import type { EmailView, PilotEmailsApi } from '../../client/api';

vi.mock('@/core/public', async (orig) => ({ ...(await orig<typeof import('@/core/public')>()),
  useViewer: () => ({ viewer: { member: { platformRole: 'super_admin' } } }), isSuperAdmin: () => true }));

const words = { subject: 'Two quick steps', blocks: { heading: 'Your *door*', greeting: 'Hi {{first_name}},', body: 'Welcome in.', button: 'Finish', small: 'Thanks.' } };
const fields = (['subject', 'heading', 'greeting', 'body', 'button', 'small'] as const).map((key) => ({ key, max: 600, multiline: key === 'body' || key === 'small', allowed: ['first_name'], required: [] }));
function fakeApi() {
  const view: EmailView = { id: '2', group: 'founding', name: 'Your front door', when: 'Day 2', who: 'Founding Members', sentBy: 'community', button: '/welcome',
    status: 'proposed', sendable: false, fields, placeholders: {}, proposed: words, approved: null, draft: null, missingLinks: [], versions: [] };
  const api: PilotEmailsApi = {
    list: vi.fn(async () => ({ groups: [{ id: 'founding' as const, label: 'Founding Members' }], emails: [{ ...view, approvedVersion: null, draftVersion: null }] })),
    email: vi.fn(async () => view),
    preview: vi.fn(async () => ({ subject: 'Two quick steps', html: '<p>Hi Alex</p>', text: 'Hi Alex', wording: { id: null, version: 0, status: 'proposed' }, missingLinks: [] })),
    save: vi.fn(async () => ({ ok: true as const, value: { id: 'v1', version: 1, ...words } })),
    approve: vi.fn(async () => ({ ok: true as const, value: null })),
    restore: vi.fn(async () => ({ ok: true as const, value: { id: 'v2', version: 2, ...words } })),
  };
  return api;
}
const renderIt = (api: PilotEmailsApi) => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><Screen api={api} /></QueryClientProvider></MemoryRouter>);

describe('Pilot emails screen', () => {
  it('lists the emails by group, says nothing sends, and opens one with its preview', async () => {
    const api = fakeApi();
    const user = userEvent.setup();
    renderIt(api);
    expect(screen.getByTestId('nothing-sends')).toHaveTextContent('Nothing on this page sends an email');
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
});
