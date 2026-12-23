import { describe, expect, it } from 'vitest';
import { CLIP_BITS, CLIP_LIMITS, clipFormat } from './recording';

const only = (...types: string[]) => (t: string) => types.some((x) => t.startsWith(x));
describe('what a voice or video message is recorded as (MSG-007)', () => {
  it('MP4 wherever the browser can record it, because it plays everywhere', () => {
    expect(clipFormat('voice', () => true)?.ext).toBe('mp4');
    expect(clipFormat('video', () => true)?.ext).toBe('mp4');
  });
  it('Safari: MP4; Firefox and older Chrome: WebM, or Ogg for sound', () => {
    const safari = only('audio/mp4', 'video/mp4');
    expect([clipFormat('voice', safari)?.ext, clipFormat('video', safari)?.ext]).toEqual(['mp4', 'mp4']);
    const webm = only('audio/webm', 'video/webm');
    expect([clipFormat('voice', webm)?.ext, clipFormat('video', webm)?.ext]).toEqual(['webm', 'webm']);
    expect(clipFormat('voice', only('audio/ogg'))?.ext).toBe('ogg');
  });
  it('none when the browser can’t record', () => {
    expect(clipFormat('voice', null)).toBeNull();
    expect(clipFormat('video', () => false)).toBeNull();
  });
  it('a full minute at the asked quality fits under the size limits', () => {
    const minute = (bits: number) => (bits / 8) * CLIP_LIMITS.seconds;
    expect(minute(CLIP_BITS.audio)).toBeLessThan(CLIP_LIMITS.bytes.voice / 2);
    expect(minute(CLIP_BITS.audio + CLIP_BITS.video)).toBeLessThan(CLIP_LIMITS.bytes.video * 0.75);
  });
});
