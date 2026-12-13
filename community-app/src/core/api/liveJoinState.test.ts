/**
 * On a live backend the signed-in viewer comes from the session, not the preview's demo stores.
 * A free member the demo stores have never heard of (as on Cloudflare) must still be able to join a
 * public Room; the Indie Film Lab stays apply-only, private Rooms stay invite-only, and only a
 * signed-out visitor is asked to join the Collective.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Space, Viewer } from '../types';

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

const tony = { member: { id: '7d1c0e3a-live-only', handle: 'tony', displayName: 'Tony', platformRole: 'member', roles: [] }, spaceIds: ['lounge-live'], labApplication: 'not_applied' } as never as Viewer;
const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };
const room = (over: Partial<Space>) => ({ id: 'room-live', slug: 'writers-room', name: 'Writers Room', visibility: 'public', kind: 'group', ...over }) as never as Space;

describe.each(['cloudflare', 'supabase'])('joinState on the %s backend', (backend) => {
  async function load() {
    vi.stubEnv('VITE_BACKEND', backend);
    vi.resetModules();
    return import('./mockApi');
  }

  it('lets a signed-in free member join a public Room', async () => {
    const { joinState } = await load();
    expect(joinState(tony, room({}))).toBe('can-join');
    expect(joinState(tony, room({ visibility: 'members' }))).toBe('can-join');
  });

  it('shows Joined for a Room the session says they are in', async () => {
    const { joinState } = await load();
    expect(joinState({ ...tony, spaceIds: ['room-live'] }, room({}))).toBe('joined');
  });

  it('keeps the Lab apply-only and private Rooms invite-only', async () => {
    const { joinState } = await load();
    expect(joinState(tony, room({ id: 'lab-live', slug: 'lab', visibility: 'application' }))).toBe('apply');
    expect(joinState(tony, room({ visibility: 'private' }))).toBe('invite-only');
  });

  it('offers no demo Rooms to post in and saves no demo projects', async () => {
    const { postableSpaces, createProject } = await load();
    expect(postableSpaces(tony)).toEqual([]);
    expect((await createProject(tony, { title: 'X', stage: 'development', summary: '', lookingFor: [], deadline: null } as never)).ok).toBe(false);
  });

  it('asks only a signed-out visitor to join the Collective', async () => {
    const { joinState } = await load();
    expect(joinState(visitor, room({}))).toBe('sign-in');
    expect(joinState(visitor, room({ id: 'lab-live', visibility: 'application' }))).toBe('apply');
  });
});
