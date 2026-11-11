import { describe, expect, it } from 'vitest';
import { embedFromUrl, mentionedHandlesIn, parseRichText, richTextLength, richTextPlain, serializeRichText } from '.';

const roundTrip = (md: string) => serializeRichText(parseRichText(md));

describe('rich text format', () => {
  it('keeps plain text as paragraphs with line breaks', () => {
    const doc = parseRichText('First line\nsecond line\n\nNew paragraph');
    expect(doc.content.map((b) => b.type)).toEqual(['paragraph', 'paragraph']);
    expect(roundTrip('First line\nsecond line\n\nNew paragraph')).toBe('First line\nsecond line\n\nNew paragraph');
  });

  it('round-trips every supported block and mark', () => {
    const md = [
      '## Shoot day',
      '### Call sheet',
      'We need **two grips**, an *editor* and [the location](https://example.com/loc).',
      '> Shoot with what you got.',
      '- Camera\n- Sound\n  - Boom\n  - Lav',
      '1. Prep\n2. Shoot',
      'Thanks @rosa-delgado and @theo-marsh',
      'https://youtu.be/dQw4w9WgXcQ',
    ].join('\n\n');
    expect(roundTrip(md)).toBe(md);
  });

  it('handles nested and adjacent marks', () => {
    expect(roundTrip('**bold *both* bold**')).toBe('**bold *both* bold**');
    expect(roundTrip('*italic **both** italic*')).toBe('*italic **both** italic*');
    const doc = parseRichText('**a** and *b*');
    expect(doc.content[0]).toMatchObject({ type: 'paragraph', content: [{ text: 'a', marks: [{ type: 'bold' }] }, { text: ' and ' }, { text: 'b', marks: [{ type: 'italic' }] }] });
  });

  it('escapes formatting characters typed as text', () => {
    const doc = { type: 'doc' as const, content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: '2 * 3 = 6, file_name [draft]' }] }] };
    const md = serializeRichText(doc);
    expect(parseRichText(md)).toEqual(doc);
    const heading = { type: 'doc' as const, content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: '## not a heading' }] }] };
    expect(parseRichText(serializeRichText(heading))).toEqual(heading);
  });

  it('only makes safe links', () => {
    for (const bad of ['[x](javascript:alert(1))', '[x](data:text/html,hi)', '[x](https://user:pw@evil.com)']) {
      const doc = parseRichText(bad);
      expect(JSON.stringify(doc)).not.toContain('"link"');
    }
    expect(JSON.stringify(parseRichText('see https://example.com/a.')).includes('"href":"https://example.com/a"')).toBe(true);
    expect(JSON.stringify(parseRichText('<script>alert(1)</script>'))).toContain('<script>alert(1)</script>');
  });

  it('reads mentions only at word boundaries', () => {
    expect(mentionedHandlesIn('Hi @maya-okafor, email me at me@example.com')).toEqual(['maya-okafor']);
    expect(mentionedHandlesIn('[@rosa](https://example.com)')).toEqual([]);
  });

  it('counts and previews without formatting', () => {
    expect(richTextPlain('## Title\n\n**Bold** words')).toBe('Title\nBold words');
    expect(richTextLength('**ab**')).toBe(2);
  });
});

describe('media embeds', () => {
  it('rebuilds player addresses from recognised ids', () => {
    expect(embedFromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s')?.src).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=65');
    expect(embedFromUrl('https://youtube.com/shorts/dQw4w9WgXcQ')?.provider).toBe('youtube');
    expect(embedFromUrl('https://vimeo.com/76979871')?.src).toBe('https://player.vimeo.com/video/76979871');
    expect(embedFromUrl('https://soundcloud.com/artist/track-name')?.src).toContain('w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Ftrack-name');
    expect(embedFromUrl('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC')?.src).toBe('https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC');
    expect(embedFromUrl('https://artist.bandcamp.com/album/first-light')?.player).toBe('link');
    expect(embedFromUrl('https://cdn.example.com/score.mp3')?.player).toBe('audio');
    expect(embedFromUrl('https://cdn.example.com/cut.webm')?.player).toBe('video');
  });

  it('refuses anything else', () => {
    for (const bad of ['http://cdn.example.com/a.mp3', 'https://example.com/page', 'https://www.youtube.com/watch?v=bad"onload', 'javascript:alert(1)', 'https://evil.com/youtube.com/watch?v=dQw4w9WgXcQ', 'https://notyoutube.com/watch?v=dQw4w9WgXcQ']) {
      expect(embedFromUrl(bad)).toBeNull();
    }
  });

  it('turns a media link alone on a line into a player, but not one inside a sentence', () => {
    expect(parseRichText('Watch:\nhttps://vimeo.com/76979871').content.map((b) => b.type)).toEqual(['paragraph', 'mediaEmbed']);
    expect(parseRichText('Watch https://vimeo.com/76979871 now').content.map((b) => b.type)).toEqual(['paragraph']);
  });
});
