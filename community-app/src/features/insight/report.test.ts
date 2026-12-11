import { describe, expect, it } from 'vitest';
import type { InsightCategory, InsightNote, Sentiment } from '@/core/collab';
import { buildMatrix, filterNotes, heatmap, hotSpots, NO_FILTER, share, summarize } from './report';

const cats: InsightCategory[] = ['pacing', 'dialogue', 'sound'].map((key) => ({ key, label: key[0]!.toUpperCase() + key.slice(1), custom: false, rating: true, timecode: true }));
let seq = 0;
const note = (viewer: string, categoryKey: string, sentiment: Sentiment, atSeconds: number | null = null, rating: number | null = null, body = 'x'): InsightNote => ({
  id: `n${++seq}`, versionId: 'v1', configId: 'c1', viewer: { id: viewer, handle: viewer, displayName: viewer, avatar: { from: '#000', to: '#000', alt: viewer } },
  categoryKey, sentiment, rating, questionId: null, body, atSeconds, createdAt: `2026-11-14T00:00:${String(seq).padStart(2, '0')}Z`, updatedAt: '', hidden: false,
});

describe('Rough Cuts Insight report (part 2)', () => {
  it('ten notes from one viewer count as one viewer', () => {
    const notes = [...Array.from({ length: 10 }, (_, i) => note('ana', 'pacing', 'concern', 100 + i, 2)), note('ben', 'pacing', 'positive', 300, 4)];
    const pacing = summarize(notes, cats, 12).categories[0]!;
    expect(pacing).toMatchObject({ respondents: 2, concern: 1, works: 1, raisedConcern: 1, notes: 11, ratedBy: 2 });
    expect(pacing.avgRating).toBe(3); // Ana's average (2) and Ben's (4), not 10 twos and a four
  });

  it('a category nobody wrote about is "no note", never "works"', () => {
    const s = summarize([note('ana', 'pacing', 'concern'), note('ben', 'pacing', 'concern'), note('cy', 'dialogue', 'concern')], cats, null);
    const sound = s.categories.find((c) => c.key === 'sound')!;
    expect(sound).toMatchObject({ respondents: 0, works: 0, noNote: 3 });
    expect(s.categories.find((c) => c.key === 'dialogue')).toMatchObject({ respondents: 1, noNote: 2, raisedConcern: 1 });
  });

  it('keeps every note in its cell and marks disagreeing notes as split', () => {
    const m = buildMatrix([note('ana', 'pacing', 'positive'), note('ana', 'pacing', 'concern'), note('ana', 'pacing', 'concern'), note('ben', 'dialogue', 'mixed')], cats);
    expect(m.cells.ana!.pacing).toMatchObject({ kind: 'split', counts: { positive: 1, concern: 2, mixed: 0 } });
    expect(m.cells.ana!.pacing!.notes).toHaveLength(3);
    expect(m.cells.ana!.dialogue!.kind).toBe('none');
    expect(m.cells.ben!.dialogue!.kind).toBe('mixed');
    expect(summarize(m.cells.ana!.pacing!.notes, cats, null).categories[0]).toMatchObject({ split: 1, raisedConcern: 1 });
  });

  it('names its denominators', () => {
    expect(share(1, 10)).toBe('1 of 10 (10%)');
    expect(share(1, 6)).toBe('1 of 6 (17%)');
    expect(share(0, 0)).toBe('0 of 0');
  });

  it('the heatmap counts people per stretch and joins busy neighbours into hot spots', () => {
    const notes = [note('ana', 'pacing', 'concern', 100), note('ana', 'pacing', 'concern', 101), note('ana', 'pacing', 'concern', 102),
      note('ben', 'pacing', 'concern', 108), note('cy', 'sound', 'positive', 115), note('dee', 'dialogue', 'concern', 400), note('eve', 'dialogue', 'mixed', null)];
    const bins = heatmap(notes, 600, 60);
    expect(bins).toHaveLength(60);
    const at100 = bins.find((b) => b.start === 100)!;
    expect(at100).toMatchObject({ viewers: 2, concernViewers: 2 }); // three notes from Ana and one from Ben
    expect(at100.notes).toHaveLength(4);
    expect(bins.reduce((a, b) => a + b.notes.length, 0)).toBe(6); // the untimed note isn't on the map
    const spots = hotSpots(bins);
    expect(spots).toHaveLength(1);
    expect(spots[0]).toMatchObject({ start: 100, end: 120, viewers: 3, concernViewers: 2 });
  });

  it('filters by words, category, viewer, feeling and time, and sorts', () => {
    const notes = [note('ana', 'pacing', 'concern', 300, 2, 'The diner drags'), note('ben', 'dialogue', 'positive', 60, 5, 'Sharp lines'), note('cy', 'pacing', 'positive', null, 4, 'Good rhythm')];
    const label = (k: string) => k;
    expect(filterNotes(notes, { ...NO_FILTER, text: 'DINER' }, label).map((n) => n.viewer.id)).toEqual(['ana']);
    expect(filterNotes(notes, { ...NO_FILTER, category: 'pacing' }, label)).toHaveLength(2);
    expect(filterNotes(notes, { ...NO_FILTER, from: 100 }, label).map((n) => n.viewer.id)).toEqual(['ana']);
    expect(filterNotes(notes, NO_FILTER, label).map((n) => n.viewer.id)).toEqual(['ben', 'ana', 'cy']); // untimed last
    expect(filterNotes(notes, { ...NO_FILTER, sort: 'rating' }, label).map((n) => n.rating)).toEqual([5, 4, 2]);
  });
});
