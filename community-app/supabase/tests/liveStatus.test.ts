/**
 * LIVE avatars (Joey, 2026-11-15): live_sessions is the one source; the host's heartbeat keeps a session live; a
 * session with no heartbeat ends on its own (camera after 90 seconds, links after 4 hours) and drops out of live_status().
 */
import { describe, expect, it } from 'vitest';
import { makeSpace, person, withDb } from './db';

describe('live status', () => {
  it('lists live sessions, keeps them alive by heartbeat, and ends stale ones', () => withDb(async (db) => {
    const space = await makeSpace(db, `live-${Math.random().toString(36).slice(2, 8)}`, 'members');
    const host = await person(db, 'Hana Host');
    const viewer = await person(db, 'Vic Viewer');
    await db.asOwner();
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3)', [space, host.id, viewer.id]);
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, host.id]);
    const link = (await db.one<{ id: string }>("insert into public.live_sessions (space_id, host_id, kind, provider, title) values ($1, $2, 'embed', 'youtube', 'Lighting Q&A') returning id", [space, host.id])).id;
    const cam = (await db.one<{ id: string }>("insert into public.live_sessions (space_id, host_id, kind, provider, title, last_seen_at) values ($1, $2, 'camera', 'cloudflare_stream', 'Camera test', now() - interval '2 minutes') returning id", [space, host.id])).id;

    await db.as(viewer.id);
    const live = (await db.one<{ s: { id: string; hostId: string; spaceId: string }[] }>('select public.live_status() s')).s;
    // The camera session went quiet two minutes ago, so it ended; the link session is still live.
    expect(live.map((s) => s.id)).toEqual([link]);
    expect(live[0]).toMatchObject({ hostId: host.id, spaceId: space });
    await db.asOwner();
    expect(await db.one('select status from public.live_sessions where id = $1', [cam])).toEqual({ status: 'ended' });

    // Only the host (or someone who may run the Space's Live) can keep it alive.
    await db.as(viewer.id);
    expect((await db.one<{ ok: boolean }>('select public.live_heartbeat($1) ok', [link])).ok).toBe(false);
    await db.as(host.id);
    await db.asOwner();
    await db.query("update public.live_sessions set last_seen_at = now() - interval '5 hours' where id = $1", [link]);
    await db.as(host.id);
    expect((await db.one<{ ok: boolean }>('select public.live_heartbeat($1) ok', [link])).ok).toBe(true);
    expect((await db.one<{ s: unknown[] }>('select public.live_status() s')).s).toHaveLength(1);
    await db.asOwner();
    await db.query("update public.live_sessions set last_seen_at = now() - interval '5 hours' where id = $1", [link]);
    await db.as(viewer.id);
    expect((await db.one<{ s: unknown[] }>('select public.live_status() s')).s).toHaveLength(0);
  }));
});
