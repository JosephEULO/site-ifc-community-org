import { describe, expect, it } from 'vitest';
import { buildViewer, updateProfile } from '@/core/api/mockApi';
import { embedFromUrl } from '@/core/richtext';
import { videoValueError } from '@/core/profile/schema';
import { portfolioSections } from '@/core/taxonomy';
import type { Member } from '@/core/types';

const ID = 'dQw4w9WgXcQ';

describe('YouTube and Vimeo links (Joey, 2026-11-12)', () => {
  it('reads every common YouTube link form and plays it from youtube-nocookie.com', () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?v=${ID}&t=42s`,
      `https://m.youtube.com/watch?feature=share&v=${ID}`,
      `https://youtu.be/${ID}?si=AbCdEf123`,
      `https://youtu.be/${ID}?t=90`,
      `https://www.youtube.com/shorts/${ID}?si=xyz`,
      `https://www.youtube.com/live/${ID}`,
      `https://www.youtube.com/embed/${ID}`,
    ]) {
      const info = embedFromUrl(url);
      expect(info?.provider, url).toBe('youtube');
      expect(info!.src!.startsWith(`https://www.youtube-nocookie.com/embed/${ID}`), url).toBe(true);
    }
    expect(embedFromUrl(`https://youtu.be/${ID}?t=90`)!.src).toBe(`https://www.youtube-nocookie.com/embed/${ID}?start=90`);
  });

  it('reads Vimeo links, including private ones with a hash', () => {
    expect(embedFromUrl('https://vimeo.com/76979871')?.src).toBe('https://player.vimeo.com/video/76979871');
    expect(embedFromUrl('https://vimeo.com/76979871/abc123def4')?.src).toBe('https://player.vimeo.com/video/76979871?h=abc123def4');
    expect(embedFromUrl('https://player.vimeo.com/video/76979871')?.provider).toBe('vimeo');
  });
});

describe('demo reels', () => {
  it('holds several reels per section, as links', () => {
    for (const id of ['demo-reel', 'acting-reel']) {
      const def = portfolioSections.find((s) => s.id === id)!;
      expect(def.maxItems).toBeGreaterThanOrEqual(4);
      expect(def.fields.some((f) => f.type === 'video')).toBe(true);
      expect(def.fields.some((f) => f.type === 'media')).toBe(false);
    }
  });

  it('members link YouTube or Vimeo only; Super Admins may also upload a file', () => {
    expect(videoValueError(`https://youtu.be/${ID}`)).toBeNull();
    expect(videoValueError('https://vimeo.com/76979871')).toBeNull();
    expect(videoValueError('https://example.com/reel.mp4')).not.toBeNull();
    expect(videoValueError('blob:https://app/123')).not.toBeNull();
    expect(videoValueError('https://soundcloud.com/a/b')).not.toBeNull();
    expect(videoValueError('blob:https://app/123', { allowUpload: true })).toBeNull();
    expect(videoValueError('https://example.com/reel.mp4', { allowUpload: true })).toBeNull();
  });

  it('saves several reels on a profile and refuses uploads from members', async () => {
    const theo = buildViewer('m-theo');
    const me = theo.member! as Member;
    const write = (reels: Record<string, string>[]) => ({
      displayName: me.displayName, handle: me.handle, pronouns: me.pronouns, location: me.location, bio: me.bio,
      openToCollaborate: me.openToCollaborate, roles: me.roles,
      portfolio: { 'acting-reel': reels.map((values, i) => ({ id: `r${i}`, values })) },
    });
    const ok = await updateProfile(theo, 'm-theo', write([
      { video: `https://youtu.be/${ID}`, title: 'Drama' }, { video: 'https://vimeo.com/76979871', title: 'Comedy' }, { video: `https://www.youtube.com/shorts/${ID}`, title: 'Short' },
    ]));
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.portfolio['acting-reel']).toHaveLength(3);
    expect((await updateProfile(theo, 'm-theo', write([{ video: 'blob:https://app/1', title: 'Upload' }]))).ok).toBe(false);
    // The super-admin can put an uploaded reel on it, and Theo can still save his profile afterwards.
    expect((await updateProfile(buildViewer('m-joseph'), 'm-theo', write([{ video: 'blob:https://app/1', title: 'Upload' }]))).ok).toBe(true);
    expect((await updateProfile(buildViewer('m-theo'), 'm-theo', write([{ video: 'blob:https://app/1', title: 'Upload' }]))).ok).toBe(true);
  });
});
