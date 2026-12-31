import { describe, expect, it } from 'vitest';
import { formatLength, pastedVideo, toFill, toOffer } from './videoDetails';

/** The same table as modules/video_autofill/tests/unit/manifest.test.ts, so the page and the data service read a link alike. */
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

describe('filling in a reel from its link (REEL-002)', () => {
  it.each(LINKS)('reads %s', (url, page) => { expect(pastedVideo(url)?.href ?? null).toBe(page); });

  it('asks the player without a start time, and keeps an unlisted Vimeo video’s code', () => {
    expect(pastedVideo('https://youtu.be/abcDEF12345?t=30')?.src).toBe('https://www.youtube-nocookie.com/embed/abcDEF12345');
    expect(pastedVideo('https://vimeo.com/123456789/abcdef1234')?.src).toBe('https://player.vimeo.com/video/123456789?h=abcdef1234');
  });

  it('writes a length the way reels do', () => {
    expect([1, 65, 95.9, 600, 3725].map(formatLength)).toEqual(['0:01', '1:05', '1:35', '10:00', '1:02:05']);
  });

  it('fills an empty box or its own earlier words, never the member’s', () => {
    const found = { title: 'New', length: '1:05' };
    expect(toFill(found, { title: '', length: ' ' }, {})).toEqual(found);
    expect(toFill(found, { title: 'Mine', length: '' }, {})).toEqual({ length: '1:05' });
    expect(toFill(found, { title: 'Old', length: '2:00' }, { title: 'Old', length: '2:00' })).toEqual(found);
    expect(toFill(found, { title: 'Old, edited', length: '2:00' }, { title: 'Old', length: '2:00' })).toEqual({ length: '1:05' });
    expect(toFill({}, { title: '', length: '' }, {})).toEqual({});
  });

  it('offers only what differs from what the member wrote', () => {
    expect(toOffer({ title: 'New', length: '1:05' }, { title: 'Mine', length: '' })).toEqual({ title: 'New' });
    expect(toOffer({ title: 'Same' }, { title: 'Same ', length: '' })).toEqual({});
  });
});
