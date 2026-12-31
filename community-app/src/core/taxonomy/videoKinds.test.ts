/** Types of video for Featured Work (switch video_types, REEL-002): the list, its words, and what an older video shows. */
import { describe, expect, it } from 'vitest';
import en from '@/locales/en/taxonomy.json';
import es from '@/locales/es/taxonomy.json';
import fr from '@/locales/fr/taxonomy.json';
import pt from '@/locales/pt/taxonomy.json';
import { reelKindText, videoKindText, VIDEO_KIND_MAX, VIDEO_KINDS } from './index';

describe('types of video', () => {
  it('has the types the owner named, each once, and each with its words in every language', () => {
    expect(VIDEO_KINDS).toEqual(expect.arrayContaining(['Demo reel', 'Edit reel', 'Acting reel']));
    expect(new Set(VIDEO_KINDS).size).toBe(VIDEO_KINDS.length);
    expect(Object.values(en.videoKinds)).toEqual([...VIDEO_KINDS]);
    for (const words of [es.videoKinds, fr.videoKinds, pt.videoKinds]) expect(Object.keys(words)).toEqual(Object.keys(en.videoKinds));
    for (const kind of VIDEO_KINDS) expect(videoKindText(kind)).toBe(kind);
  });

  it('shows the picked type, the member’s own words as written, and nothing for a video saved before this', () => {
    expect(reelKindText({ kind: 'Voice-over reel' })).toBe('Voice-over reel');
    expect(reelKindText({ kind: '  Fight scenes ' })).toBe('Fight scenes');
    expect(reelKindText({ kind: 'x'.repeat(90) })).toHaveLength(VIDEO_KIND_MAX);
    expect(reelKindText({})).toBe('');
    expect(reelKindText({ kind: '   ' })).toBe('');
  });
});
