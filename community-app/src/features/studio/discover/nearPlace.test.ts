import { describe, expect, it } from 'vitest';
import { nearness, nearOnly } from './nearPlace';

describe('nearness (Near Me)', () => {
  it('ranks the same city over the same state, and leaves out other states and online', () => {
    expect(nearness('Newark, NJ', 'Newark, New Jersey')).toBe(2);
    expect(nearness('Newark, NJ', 'Harbor Hall, Newark, NJ')).toBe(2);
    expect(nearness('Newark, NJ', 'Trenton, NJ')).toBe(1);
    expect(nearness('Newark, NJ', 'Newark, DE')).toBe(0);
    expect(nearness('Newark, NJ', 'Online (Zoom)')).toBe(0);
    expect(nearness('', 'Newark, NJ')).toBe(0);
  });
  it('outside the US matches the same place only', () => {
    expect(nearness('Toronto, Canada', 'Toronto, Canada')).toBe(2);
    expect(nearness('Toronto, Canada', 'Montreal, Canada')).toBe(0);
  });
  it('sorts the city first and keeps the rest in order', () => {
    expect(nearOnly('Newark, NJ', ['Trenton, NJ', 'Austin, TX', 'Newark, NJ', 'Camden, NJ'], (x) => x)).toEqual(['Newark, NJ', 'Trenton, NJ', 'Camden, NJ']);
  });
});
