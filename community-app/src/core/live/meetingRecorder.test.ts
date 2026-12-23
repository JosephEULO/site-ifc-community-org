/** The parts and the picture's layout of a meeting's recording (REC-001). The recorder itself runs in e2e/meeting-recording.spec.ts. */
import { describe, expect, it } from 'vitest';
import { Parts, placesFor } from './meetingRecorder';

const blob = (n: number) => new Blob([new Uint8Array(n)]);

describe('parts', () => {
  it('hold the newest seconds back, and cut the rest into full parts', () => {
    const p = new Parts(10, 5_000);
    p.add(blob(12), 1_000); p.add(blob(12), 6_000);
    expect(p.take(5_000)).toHaveLength(0);
    expect(p.take(6_000).map((b) => b.size)).toEqual([10]);
    expect(p.take(11_000).map((b) => b.size)).toEqual([10]);
  });

  it('at the end: nothing after the moment it was over is sent', () => {
    const p = new Parts(10, 5_000);
    p.add(blob(8), 1_000); p.add(blob(8), 2_000); p.add(blob(8), 3_000);
    const { full, rest } = p.end(2_500);
    expect([full.map((b) => b.size), rest?.size]).toEqual([[10], 6]);
    expect(p.end(Infinity)).toEqual({ full: [], rest: null });
  });
});

describe('the picture', () => {
  const inside = (places: ReturnType<typeof placesFor>) => places.every((p) => p.x >= 0 && p.y >= 0 && p.x + p.width <= 1280 && p.y + p.height <= 720);

  it('puts everyone in a grid that fits', () => {
    for (const n of [1, 2, 3, 5, 12, 25]) {
      const places = placesFor(Array.from({ length: n }, (_, i) => ({ id: String(i) })));
      expect(places).toHaveLength(n);
      expect(inside(places)).toBe(true);
    }
  });

  it('gives a shared screen most of it, with the people beside it', () => {
    const places = placesFor([{ id: 'screen', screen: true }, { id: 'a' }, { id: 'b' }]);
    expect(places[0]).toEqual({ id: 'screen', x: 0, y: 0, width: 1040, height: 720 });
    expect(places.slice(1).every((p) => p.x === 1040)).toBe(true);
    expect(inside(places)).toBe(true);
  });
});
