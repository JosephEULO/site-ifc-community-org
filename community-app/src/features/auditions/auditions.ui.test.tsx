// ifc auditions (Joey, Dec 13, 2026: "Community module"): five features under Casting calls, all starting off.
// Switch off: nothing shows and nothing changes. Switch on: the poster's details show, the apply rules hold, and the
// review room is the poster's own.
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { AUDITION_SWITCH_IDS } from '@/core/auditions';
import * as au from '@/core/auditions/mockAuditions';
import * as c from '@/core/collab/mockCollab';
import { AuditionPanel } from './Auditions';

const as = (id: string) => buildViewer(id);
const TAPE = 'https://youtu.be/dQw4w9WgXcQ';
const setAll = (on: boolean) => AUDITION_SWITCH_IDS.forEach((id) => adminStore.setModule(id, on));
const day = (n: number) => { const d = new Date(Date.now() + n * 86400e3); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
async function newCall(audition: 'self_tape' | 'in_person' = 'self_tape') {
  const r = await c.saveCastingCall(as('m-rosa'), null, {
    title: 'Salt and static', roleName: 'June', description: 'A radio host on the night shift.', paid: true, pay: '$250 a day', shootDates: 'March',
    location: 'Testcity', remote: false, applyBy: null, audition, roles: [{ id: 'r1', name: 'June', kind: 'lead', ageRange: '30-45', gender: 'Any', description: '' }],
  });
  if (!r.ok) throw new Error(r.errors.join(' '));
  return r.value;
}

afterEach(() => { setAll(false); au.resetDemoAuditions(); });

describe('ifc auditions', () => {
  it('all five switches start off and sit under Casting calls', () => {
    for (const id of AUDITION_SWITCH_IDS) {
      expect(MODULES_OFF_BY_DEFAULT.has(id)).toBe(true);
      expect(adminStore.isModuleOn(id)).toBe(false);
    }
    adminStore.setModule('casting_fair_play', true);
    adminStore.setModule('casting', false);
    expect(adminStore.isModuleOn('casting_fair_play')).toBe(false);
    adminStore.setModule('casting', true);
    expect(adminStore.isModuleOn('casting_fair_play')).toBe(true);
  });

  it('off: no details, and applying works as before', async () => {
    const id = await newCall();
    const a = await au.getAudition(as('m-maya'), id);
    expect(a?.takesTapes).toBe(false);
    expect(a && 'rules' in a).toBe(false);
    expect((await c.apply(as('m-maya'), { castingCallId: id, message: 'I would love to read for June.', link: '' })).ok).toBe(true);
  });

  it('on: the poster saves details; a self-tape needs the link, a slate, 18+ and the rules; a later open date takes nothing yet', async () => {
    setAll(true);
    const id = await newCall();
    expect((await au.saveAudition(as('m-maya'), id, { rules: 'Mine.' })).ok).toBe(false);
    expect((await au.saveAudition(as('m-rosa'), id, { opensOn: day(3), rules: 'One tape per role.', roles: { r1: { tapeSeconds: 45, sides: 'JUNE: Call in.' } } })).ok).toBe(true);
    const msg = 'I would love to read for June.';
    const base = { castingCallId: id, message: msg, link: TAPE, slated: true, adult: true, agreedRules: true };
    expect(await c.apply(as('m-maya'), base)).toEqual({ ok: false, errors: [`This open call opens on ${day(3)}.`] });
    await au.saveAudition(as('m-rosa'), id, { opensOn: null });
    expect(await c.apply(as('m-maya'), { ...base, link: '' })).toEqual({ ok: false, errors: ['Add a link to your self-tape on YouTube, Vimeo, Google Drive or Dropbox.'] });
    expect(await c.apply(as('m-maya'), { ...base, slated: false })).toEqual({ ok: false, errors: ['Slate your name and the role at the start of your tape.'] });
    expect(await c.apply(as('m-maya'), { ...base, adult: false })).toEqual({ ok: false, errors: ['Auditions are for members 18 and over.'] });
    expect(await c.apply(as('m-maya'), { ...base, agreedRules: false })).toEqual({ ok: false, errors: ['Agree to this call’s rules to send your tape.'] });
    const sent = await c.apply(as('m-maya'), base);
    expect(sent.ok).toBe(true);
    const appId = sent.ok ? sent.value : '';
    // The review room is the poster's own; the actor sees only the callback.
    expect((await au.saveReview(as('m-theo'), appId, { stars: 5 })).ok).toBe(false);
    expect((await au.saveReview(as('m-rosa'), appId, { stars: 4, note: 'Lovely stillness.', callbackAt: `${day(4)}T19:00` })).ok).toBe(true);
    expect((await au.listReviews(as('m-rosa'), id))[0]).toMatchObject({ applicationId: appId, stars: 4, note: 'Lovely stillness.', slated: true, adult: true, agreedRules: true });
    expect(await au.listReviews(as('m-maya'), id)).toEqual([]);
    expect(await au.myCallbacks(as('m-maya'))).toEqual([{ applicationId: appId, callbackAt: `${day(4)}T19:00` }]);
    // An in-person call asks for no tape.
    const live = await newCall('in_person');
    await au.saveAudition(as('m-rosa'), live, { rules: '' });
    expect((await c.apply(as('m-maya'), { castingCallId: live, message: msg, link: '' })).ok).toBe(true);
  });

  it('the call page shows the fair-play card, rules and sides only while their switches are on', async () => {
    useSession.setState({ accountId: 'member' });
    const id = await newCall();
    setAll(true);
    await au.saveAudition(as('m-rosa'), id, {
      rules: 'One tape per role.', roles: { r1: { tapeSeconds: 45, sides: 'JUNE: Call in.' } },
      fairPlay: { comp: ['day_rate', 'credit'], rate: '$250 a day', workCopy: '45 days after release', credit: 'On screen and IMDb', abor: true },
    });
    const roles = [{ id: 'r1', name: 'June', kind: 'lead' as const, ageRange: '', gender: '', description: '' }];
    const { unmount } = render(<QueryClientProvider client={new QueryClient()}><AuditionPanel callId={id} roles={roles} canEdit={false} /></QueryClientProvider>);
    expect(await screen.findByText('Fair-play card')).toBeInTheDocument();
    expect(screen.getByText('The poster agreed to the Actor’s Bill of Rights for anyone cast from this call.')).toBeInTheDocument();
    expect(screen.getByText('One tape per role.')).toBeInTheDocument();
    expect(screen.getByText(/Self-tape up to 45 seconds/)).toBeInTheDocument();
    unmount();
    setAll(false);
    const { container } = render(<QueryClientProvider client={new QueryClient()}><AuditionPanel callId={id} roles={roles} canEdit={false} /></QueryClientProvider>);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
