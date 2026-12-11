/**
 * More Live providers (Joey, 2026-11-14): Zoom (Video SDK) and "other" (a pasted https link) beside Cloudflare Stream
 * Live and Agora. Only the Super Admin picks; Zoom passes go only to the host (role 1) and people who can watch (role 0);
 * Zoom meeting links played in the page give attendee passes only; "other" links are https only, never javascript: or
 * data:, and are read only by people who can see the Space. Zoom keys follow the API keys rules.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, type Db, makeSpace, type Person, person, withDb } from './db';

afterAll(closePool);

async function setup(db: Db): Promise<{ space: string; host: Person; member: Person; outsider: Person }> {
  const space = await makeSpace(db, `live-${Math.random().toString(36).slice(2, 8)}`, 'private');
  const host = await person(db, 'Hana Host');
  const member = await person(db, 'Mia Member', { tier: 'storyteller' });
  const outsider = await person(db, 'Otto Outside', { tier: 'storyteller' });
  await db.asOwner();
  await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3)', [space, host.id, member.id]);
  await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, host.id]);
  return { space, host, member, outsider };
}

describe('the camera provider choice', () => {
  it('lists Cloudflare Stream (default), Agora, Zoom and Other; only the Super Admin picks', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.asOwner();
    expect((await db.one<{ p: string }>('select camera_provider p from public.live_settings')).p).toBe('cloudflare_stream');
    await db.as(mod.id);
    expect(await db.fails('select public.save_live_settings($1)', [{ cameraProvider: 'zoom' }])).toMatch(/Only the Super Admin/);
    await db.as(admin.id);
    for (const p of ['zoom', 'other', 'agora', 'cloudflare_stream']) await db.query('select public.save_live_settings($1)', [{ cameraProvider: p }]);
    expect(await db.fails('select public.save_live_settings($1)', [{ cameraProvider: 'iframe' }])).toMatch(/camera_provider/);
  }));
});

describe('Zoom (Video SDK)', () => {
  it('a camera session on Zoom: the host gets the host role, members who can see the Space watch, nobody else', () => withDb(async (db) => {
    const { space, host, member, outsider } = await setup(db);
    await db.asOwner();
    await db.query("update public.live_settings set camera_on = true, camera_provider = 'zoom'");
    await db.as(host.id);
    const s = (await db.one<{ s: string }>("select public.start_live_session($1, 'camera', null, 'Zoom camera') s", [space])).s;
    await db.asOwner();
    expect(await db.one('select kind, provider from public.live_sessions where id = $1', [s])).toEqual({ kind: 'camera', provider: 'zoom' });
    const role = async (who: string) => { await db.as(who); return (await db.one<{ r: string | null }>('select public.live_pass_role($1) r', [s])).r; };
    expect([await role(host.id), await role(member.id), await role(outsider.id)]).toEqual(['host', 'viewer', null]);
    await db.as(null);
    expect(await db.fails('select public.live_pass_role($1)', [s])).toMatch(/permission denied/);
  }));

  it('a Zoom meeting link gives attendee passes only, to people who can watch', () => withDb(async (db) => {
    const { space, host, member, outsider } = await setup(db);
    await db.as(host.id);
    const s = (await db.one<{ s: string }>("select public.start_live_session($1, 'link', 'https://us02web.zoom.us/j/81234567890?pwd=abc123', 'Table read') s", [space])).s;
    const role = async (who: string) => { await db.as(who); return (await db.one<{ r: string | null }>('select public.live_pass_role($1) r', [s])).r; };
    // Even the host joins the page player as an attendee; they run the meeting from Zoom itself.
    expect([await role(host.id), await role(member.id), await role(outsider.id)]).toEqual(['viewer', 'viewer', null]);
    // Other join links still get no pass.
    await db.as(host.id);
    await db.query('select public.end_live_session($1)', [s]);
    const meet = (await db.one<{ s: string }>("select public.start_live_session($1, 'link', 'https://meet.google.com/abc-defg-hij', 'Meet') s", [space])).s;
    await db.as(member.id);
    expect((await db.one<{ r: string | null }>('select public.live_pass_role($1) r', [meet])).r).toBeNull();
  }));

  it('its keys are API key rows with format checks, Super Admin only', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    await db.as(admin.id);
    expect(await db.fails('select public.save_api_key($1, $2)', ['ZOOM_VIDEO_SDK_KEY', 'short'])).toMatch(/Zoom Video SDK key/);
    expect(await db.fails('select public.save_api_key($1, $2)', ['ZOOM_MEETING_SDK_SECRET', 'has spaces in it but long enough'])).toMatch(/Zoom Meeting SDK client secret/);
    await db.query('select public.save_api_key($1, $2)', ['ZOOM_VIDEO_SDK_KEY', 'AbCdEfGhIjKlMnOpQrSt']);
    await db.query('select public.save_api_key($1, $2)', ['ZOOM_VIDEO_SDK_SECRET', 'x'.repeat(28) + 'WXYZ']);
    const st = await db.one<{ s: { keys: { name: string; service: string; hint: string }[] } }>('select public.api_keys_status() s');
    expect(st.s.keys.filter((k) => k.service === 'zoom').map((k) => [k.name, k.hint])).toEqual([['ZOOM_VIDEO_SDK_KEY', 'QrSt'], ['ZOOM_VIDEO_SDK_SECRET', 'WXYZ']]);
    expect(await db.fails('select public.save_api_key($1, $2, true)', ['ZOOM_VIDEO_SDK_KEY', 'anything-long-enough'])).toMatch(/That name is taken/);
    const member = await person(db, 'Mia Member');
    await db.as(member.id);
    expect(await db.fails('select public.api_keys_status()')).toMatch(/Only the Super Admin/);
    await db.asService();
    const v = await db.one<{ v: Record<string, string> }>("select public.api_key_values(array['ZOOM_VIDEO_SDK_KEY']) v");
    expect(v.v).toEqual({ ZOOM_VIDEO_SDK_KEY: 'AbCdEfGhIjKlMnOpQrSt' });
  }));
});

describe('the “other” provider', () => {
  it('takes any https link: known sites embed, streams and video files play in the page, anything else is a join link', () => withDb(async (db) => {
    const { space, host } = await setup(db);
    await db.as(host.id);
    expect(await db.fails("select public.start_live_session($1, 'other', 'https://example.org/live', 'Too soon')", [space])).toMatch(/isn't switched on/);
    await db.asOwner();
    await db.query("update public.live_settings set camera_on = true, camera_provider = 'other'");
    const go = async (link: string) => {
      await db.as(host.id);
      const s = (await db.one<{ s: string }>("select public.start_live_session($1, 'camera', $2, 'Other link') s", [space, link])).s;
      await db.asOwner();
      const row = await db.one<{ kind: string; provider: string; url: string }>('select s.kind, s.provider, l.url from public.live_sessions s join public.live_session_links l on l.session_id = s.id where s.id = $1', [s]);
      await db.query("update public.live_sessions set status = 'ended', ended_at = now() where id = $1", [s]);
      return row;
    };
    expect(await go('https://youtu.be/aqz-KE-bpKQ')).toMatchObject({ kind: 'embed', provider: 'youtube' });
    expect(await go('https://cdn.example.com/live/stream.m3u8?token=abc')).toEqual({ kind: 'embed', provider: 'hls', url: 'https://cdn.example.com/live/stream.m3u8?token=abc' });
    expect(await go('https://media.example.com/talk.mp4')).toMatchObject({ kind: 'embed', provider: 'video' });
    expect(await go('https://events.example.com/room/42')).toEqual({ kind: 'join', provider: 'other', url: 'https://events.example.com/room/42' });
    // Camera minutes aren't used by links.
    expect((await db.one<{ n: number }>('select count(*)::int n from public.camera_minutes')).n).toBe(0);
  }));

  it('refuses anything that isn’t a plain https link', () => withDb(async (db) => {
    const { space, host } = await setup(db);
    await db.asOwner();
    await db.query("update public.live_settings set camera_on = true, camera_provider = 'other'");
    await db.as(host.id);
    for (const bad of ['javascript:alert(1)', 'data:text/html,<script>x</script>', 'http://example.com/live', 'https://user:pw@example.com/live',
      'https://127.0.0.1/live', 'https://localhost/live', 'https://example.com/a b', 'https://example.com/"><script>', 'ftp://example.com/x', `https://example.com/${'a'.repeat(500)}`]) {
      expect(await db.fails("select public.start_live_session($1, 'other', $2, 'Bad link')", [space, bad])).toMatch(/Paste an https link/);
    }
  }));

  it('the link is read only by people who can watch the session', () => withDb(async (db) => {
    const { space, host, member, outsider } = await setup(db);
    await db.asOwner();
    await db.query("update public.live_settings set camera_on = true, camera_provider = 'other'");
    await db.as(host.id);
    const s = (await db.one<{ s: string }>("select public.start_live_session($1, 'other', 'https://events.example.com/room/42', 'Room 42') s", [space])).s;
    await db.as(member.id);
    expect(await db.rows('select url from public.live_session_links where session_id = $1', [s])).toEqual([{ url: 'https://events.example.com/room/42' }]);
    await db.as(outsider.id);
    expect(await db.rows('select url from public.live_session_links where session_id = $1', [s])).toEqual([]);
    await db.as(null);
    expect(await db.fails('select url from public.live_session_links where session_id = $1', [s])).toMatch(/permission denied/);
  }));
});

describe('meetings', () => {
  it('stay off until switched on; only Space moderators, community moderators and the Super Admin start them', () => withDb(async (db) => {
    const { space, host, member } = await setup(db);
    await db.as(host.id);
    expect(await db.fails("select public.schedule_meeting($1, 'Table read')", [space])).toMatch(/aren't switched on/);
    await db.asOwner();
    await db.query('update public.live_settings set meetings_on = true');
    await db.as(member.id);
    expect(await db.fails("select public.schedule_meeting($1, 'Table read')", [space])).toMatch(/Only the Super Admin, community moderators/);
    await db.as(host.id);
    const now = (await db.one<{ id: string }>("select public.schedule_meeting($1, 'Table read') id", [space])).id;
    const later = (await db.one<{ id: string }>("select public.schedule_meeting($1, 'Read-through', '', now() + interval '2 days') id", [space])).id;
    await db.asOwner();
    expect((await db.rows<{ status: string }>('select status from public.meetings where id in ($1, $2) order by starts_at', [now, later])).map((r) => r.status)).toEqual(['live', 'scheduled']);
    // A scheduled meeting can't be joined until it starts.
    await db.as(member.id);
    expect(await db.fails('select public.meeting_join($1)', [later])).toMatch(/can't join/);
    expect(await db.fails('select public.start_meeting($1)', [later])).toMatch(/Only the host or a moderator/);
    await db.as(host.id);
    await db.query('select public.start_meeting($1)', [later]);
    await db.as(member.id);
    expect((await db.one<{ r: string }>('select public.meeting_join($1) r', [later])).r).toBe('participant');
  }));

  it('members who can see the Space join on video, the host as host; outsiders, visitors and AI accounts can’t; the cap holds', () => withDb(async (db) => {
    const { space, host, member, outsider } = await setup(db);
    const extra = await person(db, 'Eve Extra', { tier: 'storyteller' });
    await db.asOwner();
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [space, extra.id]);
    await db.query('update public.live_settings set meetings_on = true, meeting_participant_cap = 2');
    await db.as(host.id);
    const m = (await db.one<{ id: string }>("select public.schedule_meeting($1, 'Crew huddle') id", [space])).id;
    expect((await db.one<{ r: string }>('select public.meeting_join($1) r', [m])).r).toBe('host');
    await db.as(member.id);
    expect((await db.one<{ r: string }>('select public.meeting_join($1) r', [m])).r).toBe('participant');
    // Renewing a pass doesn't count twice.
    expect((await db.one<{ r: string }>('select public.meeting_join($1) r', [m])).r).toBe('participant');
    await db.as(extra.id);
    expect(await db.fails('select public.meeting_join($1)', [m])).toMatch(/This meeting is full \(2 people at most\)/);
    await db.as(member.id);
    await db.query('select public.meeting_leave($1)', [m]);
    await db.as(extra.id);
    expect((await db.one<{ r: string }>('select public.meeting_join($1) r', [m])).r).toBe('participant');
    await db.as(outsider.id);
    expect(await db.fails('select public.meeting_join($1)', [m])).toMatch(/can't join/);
    expect(await db.rows('select id from public.meetings where id = $1', [m])).toEqual([]);
    await db.as('a1de0000-0000-4000-8000-000000000001');
    expect(await db.fails('select public.meeting_join($1)', [m])).toMatch(/can't join/);
    await db.as(null);
    expect(await db.fails('select public.meeting_join($1)', [m])).toMatch(/permission denied/);
    expect(await db.fails('select id from public.meetings')).toMatch(/permission denied/);
    // Ending closes it for everyone.
    await db.as(host.id);
    await db.query('select public.end_meeting($1)', [m]);
    await db.as(extra.id);
    expect(await db.fails('select public.meeting_join($1)', [m])).toMatch(/can't join/);
  }));

  it('the Super Admin sets the cap and the switch; deleting an account takes it out of meetings', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    await db.as(admin.id);
    await db.query('select public.save_live_settings($1)', [{ meetingsOn: true, meetingParticipantCap: 25 }]);
    expect(await db.fails('select public.save_live_settings($1)', [{ meetingParticipantCap: 1 }])).toMatch(/meeting_participant_cap/);
    const { space, host, member } = await setup(db);
    await db.as(host.id);
    const m = (await db.one<{ id: string }>("select public.schedule_meeting($1, 'Notes') id", [space])).id;
    await db.as(member.id);
    await db.query('select public.meeting_join($1)', [m]);
    expect((await db.one<{ a: { participantCap: number; canHost: boolean } }>('select public.meeting_access($1) a', [space])).a).toMatchObject({ participantCap: 25, canHost: false });
    await db.query('select public.request_account_deletion($1)', [member.handle]);
    await db.asOwner();
    expect(await db.rows('select profile_id from public.meeting_participants where profile_id = $1', [member.id])).toEqual([]);
  }));
});
