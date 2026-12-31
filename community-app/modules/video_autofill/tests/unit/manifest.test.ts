/** video_autofill: starts off, and reads links the way the profile's player does. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
// @ts-expect-error plain JS of this module's worker, no types
import { videoFromUrl } from '../../worker/video.js';

/** The same table as src/core/profile/videoDetails.test.ts, so the page and the data service read a link alike. */
const LINKS: [string, string | null][] = [
  ['https://www.youtube.com/watch?v=abcDEF12345&t=30', 'https://www.youtube.com/watch?v=abcDEF12345'],
  ['https://youtu.be/abcDEF12345?si=x', 'https://www.youtube.com/watch?v=abcDEF12345'],
  ['https://m.youtube.com/shorts/abcDEF12345', 'https://www.youtube.com/watch?v=abcDEF12345'],
  ['https://www.youtube-nocookie.com/embed/abcDEF12345', 'https://www.youtube.com/watch?v=abcDEF12345'],
  ['https://vimeo.com/123456789', 'https://vimeo.com/123456789'],
  ['https://vimeo.com/123456789/abcdef1234', 'https://vimeo.com/123456789/abcdef1234'],
  ['https://player.vimeo.com/video/123456789?h=abcdef1234', 'https://vimeo.com/123456789/abcdef1234'],
  ['https://vimeo.com/channels/staffpicks/123456789', 'https://vimeo.com/123456789'],
  ['https://example.com/a.mp4', null], ['https://youtube.com.example.com/watch?v=abcDEF12345', null],
  ['https://vimeo.com/user1', null], ['not a link', null], ['', null],
];

describe('video_autofill', () => {
  it('starts off, for every member level, with no tables', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual([]);
  });

  it.each(LINKS)('reads %s', (url, page) => { expect(videoFromUrl(url)?.page ?? null).toBe(page); });
});
