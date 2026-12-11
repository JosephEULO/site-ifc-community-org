/**
 * Every ended Live goes into the library (Joey, 2026-11-15): one "Live replays" entry per session, in its Space (so it
 * follows the Space's visibility), opening the session's page with the replay, chat and questions, whether the host
 * pressed End or the session went stale.
 */
import { describe, expect, it } from 'vitest';
import { makeSpace, person, withDb } from './db';

const SITE = 'https://community.theindiefilmcollective.org';

describe('Live replays in the library', () => {
  it('a session with no recording is still saved, with its chat and question counts, once', () => withDb(async (db) => {
    const space = await makeSpace(db, `lib-${Math.random().toString(36).slice(2, 8)}`, 'private');
    const host = await person(db, 'Hana Host');
    const member = await person(db, 'Mia Member');
    const outsider = await person(db, 'Otto Outside');
    await db.asOwner();
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3)', [space, host.id, member.id]);
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, host.id]);
    const s = (await db.one<{ id: string }>("insert into public.live_sessions (space_id, host_id, kind, provider, title, description) values ($1, $2, 'join', 'zoom', 'Budget clinic', 'Bring your budget top sheet.') returning id", [space, host.id])).id;
    await db.query("insert into public.live_session_links (session_id, url) values ($1, 'https://zoom.us/j/123456789')", [s]);
    await db.query("insert into public.live_messages (session_id, author_id, kind, body) values ($1, $2, 'chat', 'Hi all'), ($1, $2, 'chat', 'Thanks!'), ($1, $2, 'question', 'Contingency percent?')", [s, member.id]);

    await db.as(host.id);
    const res = (await db.one<{ r: string }>('select public.end_live_session($1) r', [s])).r;
    expect(res).toBeTruthy();
    // Ending again returns the same entry rather than a second one.
    expect((await db.one<{ r: string }>('select public.end_live_session($1) r', [s])).r).toBe(res);
    await db.asOwner();
    const r = await db.one<{ title: string; category_id: string; space_id: string; description: string }>('select title, category_id, space_id, description from public.resources where id = $1', [res]);
    expect(r).toMatchObject({ title: 'Replay: Budget clinic', category_id: 'live-replays', space_id: space });
    expect(r.description).toMatch(/^Bring your budget top sheet\.\n\nLive on .+, 1 min\. 2 chat messages and 1 question, kept with the replay\.$/);
    expect(await db.one('select link_url from public.resource_versions where resource_id = $1', [res])).toEqual({ link_url: `${SITE}/live/${s}` });
    expect((await db.one<{ n: number }>("select count(*)::int n from public.resources where category_id = 'live-replays' and space_id = $1", [space])).n).toBe(1);
    // A private Space's replay stays private.
    await db.as(member.id);
    expect(await db.rows('select id from public.resources where id = $1', [res])).toHaveLength(1);
    await db.as(outsider.id);
    expect(await db.rows('select id from public.resources where id = $1', [res])).toHaveLength(0);
  }));

  it('a session that went stale is saved too, and its camera minutes are counted', () => withDb(async (db) => {
    const space = await makeSpace(db, `lib-${Math.random().toString(36).slice(2, 8)}`, 'members');
    const host = await person(db, 'Hana Host');
    await db.asOwner();
    const yt = (await db.one<{ id: string }>("insert into public.live_sessions (space_id, host_id, kind, provider, title, started_at, last_seen_at) values ($1, $2, 'embed', 'youtube', 'Lighting Q&A', now() - interval '6 hours', now() - interval '5 hours') returning id", [space, host.id])).id;
    await db.query("insert into public.live_session_links (session_id, url) values ($1, 'https://www.youtube.com/watch?v=aqz-KE-bpKQ')", [yt]);
    const cam = (await db.one<{ id: string }>("insert into public.live_sessions (space_id, host_id, kind, provider, title, started_at, last_seen_at) values ($1, $2, 'camera', 'cloudflare_stream', 'From my camera', now() - interval '12 minutes', now() - interval '2 minutes') returning id", [space, host.id])).id;
    const before = (await db.one<{ m: number }>('select coalesce(sum(minutes), 0)::int m from public.camera_minutes')).m;
    expect((await db.one<{ n: number }>('select private.end_stale_live_sessions() n')).n).toBe(2);
    const rows = await db.rows<{ id: string; resource_id: string | null; status: string }>('select id, resource_id, status from public.live_sessions where id = any($1) order by title', [[yt, cam]]);
    expect(rows.every((x) => x.status === 'ended' && x.resource_id)).toBe(true);
    // YouTube keeps the recording at the stream's address; the camera session had none, but its page keeps the chat.
    expect(await db.one('select replay_url from public.live_session_links where session_id = $1', [yt])).toEqual({ replay_url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' });
    expect((await db.one<{ m: number }>('select coalesce(sum(minutes), 0)::int m from public.camera_minutes')).m).toBe(before + 12); // 10 minutes live, plus the 90 seconds it waited for a heartbeat, rounded up
  }));
});
