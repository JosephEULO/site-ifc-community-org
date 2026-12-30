import { beforeEach, describe, expect, it } from 'vitest';
import { buildViewer } from '../api/mockApi';
import { liveEmbedFromUrl, embedFromUrl } from '../richtext/embeds';
import {
  endMeeting, endSession, getMeeting, getSession, joinMeetingDemo, leaveMeeting, liveAccess, liveNow, meetingAccess, postLiveMessage, resetDemoLive,
  saveLiveSettings, scheduleMeeting, spaceMeetings, startMeeting, startSession,
} from './mockLive';
import { otherLiveLink } from './types';
import { guideProblems, guideSettingsProblems } from '../guide/types';

beforeEach(() => resetDemoLive());

describe('Live links', () => {
  it('rebuild players from the stream id on the fixed list; meetings become join links; posts keep the shorter list', () => {
    expect(liveEmbedFromUrl('https://www.youtube.com/live/aqz-KE-bpKQ?si=x')?.src).toBe('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ');
    expect(liveEmbedFromUrl('https://www.twitch.tv/IndieFilmCo', 'community.example')?.src).toBe('https://player.twitch.tv/?channel=indiefilmco&parent=community.example&autoplay=false');
    expect(liveEmbedFromUrl('https://www.facebook.com/indiefilm/videos/1234567890/')?.src).toContain('plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Findiefilm%2Fvideos%2F1234567890%2F');
    expect(liveEmbedFromUrl('https://streamyard.com/watch/AbCdEf123')?.href).toBe('https://streamyard.com/watch/AbCdEf123');
    expect(liveEmbedFromUrl('https://vimeo.com/event/123456')?.src).toBe('https://vimeo.com/event/123456/embed');
    expect(liveEmbedFromUrl('https://us02web.zoom.us/j/12345678901?pwd=abc&x=<script>')).toMatchObject({ player: 'join', href: 'https://us02web.zoom.us/j/12345678901?pwd=abc' });
    expect(liveEmbedFromUrl('https://meet.google.com/abc-defg-hij')).toMatchObject({ player: 'join', provider: 'meet' });
    expect(liveEmbedFromUrl('https://riverside.fm/studio/joeys-show')).toMatchObject({ player: 'join', href: 'https://riverside.fm/studio/joeys-show' });
    expect(liveEmbedFromUrl('https://evil.example/live')).toBeNull();
    expect(liveEmbedFromUrl('https://www.facebook.com.evil.example/x/videos/123456/')).toBeNull();
    expect(embedFromUrl('https://www.twitch.tv/indiefilmco')).toBeNull();
  });
});

describe('Live rules (demo, as the database)', () => {
  it('only the Super Admin, community moderators and a Room’s moderators go live', async () => {
    const member = buildViewer('m-rosa');
    expect((await liveAccess(member, 'space-crew')).goLive).toBe(false);
    expect((await startSession(member, { spaceId: 'space-crew', kind: 'link', link: 'https://youtu.be/aqz-KE-bpKQ', title: 'Mine', description: '' })).ok).toBe(false);
    const admin = buildViewer('m-joseph');
    const r = await startSession(admin, { spaceId: 'space-crew', kind: 'link', link: 'https://youtu.be/aqz-KE-bpKQ', title: 'Crew Q&A', description: '' });
    expect(r.ok).toBe(true);
    expect((await startSession(admin, { spaceId: 'space-crew', kind: 'link', link: 'https://youtu.be/aqz-KE-bpKQ', title: 'Twice', description: '' })).ok).toBe(false);
  });

  it('gives the link only to members with Live’s tier, and visitors nothing', async () => {
    expect((await getSession(buildViewer('m-rosa'), 'live-lounge'))?.url).toBe('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    expect((await getSession(buildViewer('m-theo'), 'live-lounge'))?.url).toBeNull();
    expect(await getSession(buildViewer(null), 'live-lounge')).toBeNull();
    expect(await liveNow(buildViewer(null))).toEqual([]);
    expect((await postLiveMessage(buildViewer('m-theo'), 'live-lounge', 'chat', 'hi')).ok).toBe(false);
  });

  it('camera Live waits until it is switched on; replays default to kept; the ceiling refuses settings out of range', async () => {
    const admin = buildViewer('m-joseph');
    const cam = await startSession(admin, { spaceId: 'space-crew', kind: 'camera', link: '', title: 'From my camera', description: '' });
    expect(cam).toEqual({ ok: false, errors: ['Live from the camera isn’t connected yet. Go live with a stream or meeting link instead.'] });
    expect(await liveAccess(admin, 'space-crew')).toMatchObject({ cameraConnected: false, cameraProvider: 'cloudflare_stream' });
    expect((await saveLiveSettings(admin, { warnAtPercent: 0 })).ok).toBe(false);
    expect((await saveLiveSettings(buildViewer('m-sam'), { monthlyMinuteCeiling: 5 })).ok).toBe(false);
    const ended = await endSession(buildViewer('m-sam'), 'live-lounge');
    expect(ended.ok && ended.value).toBeTruthy();
  });

  it('the Super Admin can switch camera Live to Agora, Zoom or Other and on; nothing else is accepted', async () => {
    const admin = buildViewer('m-joseph');
    expect((await saveLiveSettings(admin, { cameraProvider: 'mux' as never })).ok).toBe(false);
    expect((await saveLiveSettings(admin, { cameraProvider: 'zoom' })).ok).toBe(true);
    expect((await saveLiveSettings(buildViewer('m-sam'), { cameraOn: true })).ok).toBe(false);
    const saved = await saveLiveSettings(admin, { cameraProvider: 'agora', cameraOn: true });
    expect(saved.ok && saved.value.settings).toMatchObject({ cameraProvider: 'agora', cameraOn: true });
    const cam = await startSession(admin, { spaceId: 'space-crew', kind: 'camera', link: '', title: 'From my camera', description: '' });
    expect(cam.ok).toBe(true);
    if (cam.ok) expect(await getSession(admin, cam.value)).toMatchObject({ kind: 'camera', provider: 'agora' });
  });
});

describe('More providers (Joey, 2026-11-14)', () => {
  it('reads Other links as the database does: https only, HLS and video files play here, the rest are join links', () => {
    expect(otherLiveLink('https://cdn.example.com/live/index.m3u8?token=1')).toEqual({ kind: 'embed', provider: 'hls', url: 'https://cdn.example.com/live/index.m3u8?token=1' });
    expect(otherLiveLink(' https://files.example.org/talk.MP4 ')).toMatchObject({ kind: 'embed', provider: 'video' });
    expect(otherLiveLink('https://restream.example.tv/room/42')).toMatchObject({ kind: 'join', provider: 'other' });
    for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'http://example.com/live', 'https://user:pw@example.com/', 'https://127.0.0.1/live',
      'https://localhost/live', 'https://example.com/a b', 'https://example.com/"x', 'ftp://example.com/x', `https://example.com/${'a'.repeat(500)}`]) {
      expect(otherLiveLink(bad)).toBeNull();
    }
  });

  it('with Other, hosts paste any https link instead of using the camera; known sites still use their players', async () => {
    const admin = buildViewer('m-joseph');
    expect((await startSession(admin, { spaceId: 'space-crew', kind: 'other', link: 'https://example.com/live', title: 'Elsewhere', description: '' })).ok).toBe(false);
    await saveLiveSettings(admin, { cameraProvider: 'other', cameraOn: true });
    expect(await startSession(admin, { spaceId: 'space-crew', kind: 'camera', link: 'javascript:alert(1)', title: 'Bad', description: '' })).toEqual({ ok: false, errors: ['Paste an https link to the stream or meeting.'] });
    const hls = await startSession(admin, { spaceId: 'space-crew', kind: 'camera', link: 'https://cdn.example.com/live.m3u8', title: 'Our own stream', description: '' });
    expect(hls.ok && await getSession(admin, hls.value)).toMatchObject({ kind: 'embed', provider: 'hls', url: 'https://cdn.example.com/live.m3u8' });
    expect((await getSession(buildViewer('m-theo'), hls.ok ? hls.value : ''))?.url).toBeNull(); // below Live's tier: no link
    await endSession(admin, hls.ok ? hls.value : '');
    const join = await startSession(admin, { spaceId: 'space-crew', kind: 'other', link: 'https://restream.example.tv/room/42', title: 'Elsewhere', description: '' });
    expect(join.ok && await getSession(admin, join.value)).toMatchObject({ kind: 'join', provider: 'other' });
  });
});

describe('Meetings (demo, as the database)', () => {
  const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
  it('wait until switched on; hosts are those who go live in the Room; scheduled meetings start later', async () => {
    const admin = buildViewer('m-joseph');
    expect((await meetingAccess(admin, 'space-crew')).meetingsOn).toBe(false);
    expect((await scheduleMeeting(admin, { spaceId: 'space-crew', title: 'Table read', description: '', startsAt: null })).ok).toBe(false);
    expect((await saveLiveSettings(admin, { meetingParticipantCap: 1 })).ok).toBe(false);
    await saveLiveSettings(admin, { meetingsOn: true, meetingParticipantCap: 2 });
    expect(await meetingAccess(admin, 'space-crew')).toMatchObject({ meetingsOn: true, canHost: true, participantCap: 2 });
    expect((await meetingAccess(buildViewer('m-rosa'), 'space-crew')).canHost).toBe(false);
    expect((await scheduleMeeting(buildViewer('m-rosa'), { spaceId: 'space-crew', title: 'Mine', description: '', startsAt: null })).ok).toBe(false);
    expect((await scheduleMeeting(admin, { spaceId: 'space-crew', title: 'Later', description: '', startsAt: at(24 * 400) })).ok).toBe(false);
    const later = await scheduleMeeting(admin, { spaceId: 'space-crew', title: 'Table read', description: '', startsAt: at(2) });
    expect(later.ok && await getMeeting(admin, later.value)).toMatchObject({ status: 'scheduled' });
    expect((await joinMeetingDemo(admin, later.ok ? later.value : '')).ok).toBe(false);
    expect((await startMeeting(buildViewer('m-rosa'), later.ok ? later.value : '')).ok).toBe(false);
    await startMeeting(admin, later.ok ? later.value : '');
    expect((await spaceMeetings(admin, 'space-crew'))[0]).toMatchObject({ title: 'Table read', status: 'live' });
  });

  it('let in members with Live’s tier up to the cap, never visitors or those below the tier; ending closes it', async () => {
    const admin = buildViewer('m-joseph');
    await saveLiveSettings(admin, { meetingsOn: true, meetingParticipantCap: 2 });
    const m = await scheduleMeeting(admin, { spaceId: 'space-crew', title: 'Crew huddle', description: '', startsAt: null });
    const id = m.ok ? m.value : '';
    expect(await joinMeetingDemo(admin, id)).toEqual({ ok: true, value: 'host' });
    expect(await joinMeetingDemo(buildViewer('m-rosa'), id)).toEqual({ ok: true, value: 'participant' });
    expect((await joinMeetingDemo(buildViewer('m-theo'), id)).ok).toBe(false); // below Live's tier
    expect(await joinMeetingDemo(buildViewer('m-sam'), id)).toEqual({ ok: false, errors: ['This meeting is full (2 people at most).'] });
    expect(await getMeeting(buildViewer(null), id)).toBeNull();
    expect((await getMeeting(admin, id))?.inCall).toBe(2);
    await leaveMeeting(buildViewer('m-rosa'), id);
    expect((await getMeeting(admin, id))?.inCall).toBe(1);
    expect((await endMeeting(buildViewer('m-rosa'), id)).ok).toBe(false);
    await endMeeting(admin, id);
    expect((await getMeeting(admin, id))?.status).toBe('ended');
    expect((await joinMeetingDemo(admin, id)).ok).toBe(false);
  });
});

describe('guide settings checks', () => {
  it('match the database’s ranges', () => {
    expect(guideSettingsProblems({ dailyPostCap: 20, chatDailyLimit: 20 })).toEqual([]);
    expect(guideSettingsProblems({ memberEmailWeekCap: 8, chatDailyLimit: 201 })).toHaveLength(2);
    expect(guideProblems({ name: 'G' }, true)).toEqual(['Give the guide a name of 2 to 40 characters.']);
    expect(guideProblems({ tonePreset: 'custom', personality: ' ' })).toEqual(['A custom tone needs a personality.']);
    expect(guideProblems({ personality: 'Pretend to be a human volunteer.' })).toEqual(['A guide is always an AI. Its instructions, personality and bio can’t say it’s a person.']);
    expect(guideProblems({ provider: 'gemini', model: 'gpt-5' })).toEqual(['A Gemini model name starts with gemini-.']);
  });
});
