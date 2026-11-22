// The data move reads member emails one Auth record at a time, so one broken record (for example a missing created_at,
// which makes Supabase's paged user list fail) can't stop the read. Fake Supabase Auth; nothing leaves the machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAuthEmails, emailGaps } from '../tools/move-data/lib.mjs';

const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c', D = '00000000-0000-4000-8000-00000000000d';
const E = '00000000-0000-4000-8000-00000000000e', AI = '00000000-0000-4000-8000-0000000000a1';

test('each member is read on their own; broken, dateless and email-less records are named by id; demo and AI skipped', async () => {
  const asked = [];
  const fakeAuth = async (u, init) => {
    assert.equal(init.headers.Authorization, 'Bearer service-key');
    const id = decodeURIComponent(u.split('/admin/users/')[1]);
    asked.push(id);
    if (id === C) return new Response('{"msg":"Database error finding user"}', { status: 500 });
    if (id === D) return Response.json({ id, email: 'dee@example.test', created_at: null });
    if (id === E) return Response.json({ id, phone: '+15550100', created_at: '2026-11-01T00:00:00Z' });
    return Response.json({ id, email: id === A ? 'Ana@Example.test' : 'ben@example.test', created_at: '2026-11-01T00:00:00Z' });
  };
  const profiles = [{ id: A }, { id: B }, { id: C }, { id: D }, { id: E }, { id: AI, is_ai: true }, { id: 'demo-1', is_demo: true }];
  const { emails, report } = await readAuthEmails({ url: 'https://x.supabase.co', key: 'service-key', profiles, fetchImpl: fakeAuth, concurrency: 3 });
  assert.deepEqual(asked.sort(), [A, B, C, D, E].sort(), 'demo and AI profiles are not read');
  assert.deepEqual(emails, { [A]: 'Ana@Example.test', [B]: 'ben@example.test', [D]: 'dee@example.test' });
  assert.deepEqual(report, { asked: 5, read: 3, failed: [{ id: C, status: 500 }], missingDates: [D], noEmail: [E], skippedDemoOrAi: 2 });
  // Who would arrive with no way to sign in: the unreadable one and the one with no email, never demo or AI.
  assert.deepEqual(emailGaps(profiles, new Map(Object.entries(emails))), [C, E].sort());
});

test('a network error on one record is named and the rest still read', async () => {
  const fakeAuth = async (u) => { if (u.endsWith(A)) throw new Error('reset'); return Response.json({ id: B, email: 'b@example.test', created_at: 'x' }); };
  const { emails, report } = await readAuthEmails({ url: 'https://x', key: 'k', profiles: [{ id: A }, { id: B }], fetchImpl: fakeAuth });
  assert.deepEqual(emails, { [B]: 'b@example.test' });
  assert.deepEqual(report.failed, [{ id: A, status: 'network' }]);
});
