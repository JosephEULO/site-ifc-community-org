/** "I'd like to help" goes through the site's own join path: check here, send there, then record here. */
import { describe, expect, it, vi, beforeEach } from 'vitest';

const call = vi.fn();
vi.mock('@/core/public', () => ({ call: (...a: unknown[]) => call(...a) }));
const { offerHelp } = await import('../../client/api');

describe('offerHelp', () => {
  beforeEach(() => call.mockReset());

  it('checks, sends the join request with the checked role name, then records it', async () => {
    call
      .mockResolvedValueOnce({ ok: true, value: { role: 'Sound Mixer' } })
      .mockResolvedValueOnce({ ok: true, value: 'req-1' })
      .mockResolvedValueOnce({ ok: true, value: { requestId: 'req-1' } });
    const r = await offerHelp('p1', { roleId: 'sound', role: 'Sound', message: 'I would love to learn.' });
    expect(r).toEqual({ ok: true, value: { requestId: 'req-1' } });
    expect(call.mock.calls).toEqual([
      ['/m/collab-matching/projects/p1/help', { body: { roleId: 'sound', role: 'Sound' } }],
      ['/projects/p1/join-requests', { body: { role: 'Sound Mixer', message: 'I would love to learn.' } }],
      ['/m/collab-matching/projects/p1/help/sent', { body: { requestId: 'req-1', roleId: 'sound' } }],
    ]);
  });

  it('stops at a refused check without sending anything', async () => {
    const refusal = { ok: false, error: { status: 429, error: 'refused', errors: ['Try again tomorrow.'] } };
    call.mockResolvedValueOnce(refusal);
    expect(await offerHelp('p1', { role: 'Any role', message: 'I would love to learn.' })).toEqual(refusal);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('returns the site’s refusal when the join path says no, and records nothing', async () => {
    const refusal = { ok: false, error: { status: 400, error: 'refused', errors: ['Joining projects starts at Collective+ Emerging.'] } };
    call.mockResolvedValueOnce({ ok: true, value: { role: 'Gaffer' } }).mockResolvedValueOnce(refusal);
    expect(await offerHelp('p1', { role: 'Gaffer', message: 'I would love to learn.' })).toEqual(refusal);
    expect(call).toHaveBeenCalledTimes(2);
  });
});
