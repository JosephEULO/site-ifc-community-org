/** Each page loads its data once when it uses its own calls (no api prop): an inline default once reloaded in a loop. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import MentorsScreen from '../../ui/MentorsScreen';
import MyMentoringScreen from '../../ui/MyMentoringScreen';
import PairScreen from '../../ui/PairScreen';

const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
afterEach(() => vi.restoreAllMocks());

async function callsTo(part: string, ui: React.ReactNode, body: unknown) {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer(body));
  render(<MemoryRouter>{ui}</MemoryRouter>);
  const count = () => fetch.mock.calls.filter(([u]) => String(u).includes(part)).length;
  await waitFor(() => expect(count()).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 300));
  return count();
}

describe('mentorship pages load once', () => {
  it('Mentors', async () => {
    expect(await callsTo('/m/mentorship/mentors', <MentorsScreen />, { mentors: [] })).toBe(1);
  });
  it('My mentoring', async () => {
    expect(await callsTo('/m/mentorship/me', <MyMentoringScreen />, { mentor: null, sent: [], received: [], pairs: [] })).toBe(1);
  });
  it('a pairing', async () => {
    const pair = { id: 'p1', status: 'active', startedAt: '2026-12-01T10:00:00Z', endedAt: null, endReason: '', checkinEveryDays: 14, lastCheckinAt: null, nextCheckinAt: null, mentor: null, mentee: null };
    expect(await callsTo('/m/mentorship/pairs/p1', <PairScreen id="p1" />, { pair, you: 'mentee', canWrite: false, messages: [] })).toBe(1);
  });
});
