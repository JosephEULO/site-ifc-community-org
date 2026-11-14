import { beforeEach, describe, expect, it } from 'vitest';
import { buildViewer } from '../api/mockApi';
import { liveEmbedFromUrl, embedFromUrl } from '../richtext/embeds';
import { endSession, getSession, liveAccess, liveNow, postLiveMessage, resetDemoLive, saveLiveSettings, startSession } from './mockLive';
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
  it('only the Super Admin, community moderators and a Space’s moderators go live', async () => {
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
    expect(cam).toEqual({ ok: false, errors: ['Live from the camera isn’t connected yet.'] });
    expect(await liveAccess(admin, 'space-crew')).toMatchObject({ cameraConnected: false, cameraProvider: 'cloudflare_stream' });
    expect((await saveLiveSettings(admin, { warnAtPercent: 0 })).ok).toBe(false);
    expect((await saveLiveSettings(buildViewer('m-sam'), { monthlyMinuteCeiling: 5 })).ok).toBe(false);
    const ended = await endSession(buildViewer('m-sam'), 'live-lounge');
    expect(ended.ok && ended.value).toBeTruthy();
  });

  it('the Super Admin can switch camera Live to Agora and on; nothing but the two providers is accepted', async () => {
    const admin = buildViewer('m-joseph');
    expect((await saveLiveSettings(admin, { cameraProvider: 'zoom' as never })).ok).toBe(false);
    expect((await saveLiveSettings(buildViewer('m-sam'), { cameraOn: true })).ok).toBe(false);
    const saved = await saveLiveSettings(admin, { cameraProvider: 'agora', cameraOn: true });
    expect(saved.ok && saved.value.settings).toMatchObject({ cameraProvider: 'agora', cameraOn: true });
    const cam = await startSession(admin, { spaceId: 'space-crew', kind: 'camera', link: '', title: 'From my camera', description: '' });
    expect(cam.ok).toBe(true);
    if (cam.ok) expect(await getSession(admin, cam.value)).toMatchObject({ kind: 'camera', provider: 'agora' });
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
