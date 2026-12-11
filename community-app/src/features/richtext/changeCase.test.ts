import { describe, expect, it } from 'vitest';
import { applyCase, nextCase } from './changeCase';

describe('change case', () => {
  it('moves mixed text to UPPERCASE, then lowercase, then Title Case', () => {
    expect(nextCase('Indie Film')).toBe('upper');
    expect(nextCase('INDIE FILM')).toBe('lower');
    expect(nextCase('indie film')).toBe('title');
    expect(nextCase('123')).toBe('upper');
  });
  it('title-cases words, minding apostrophes and the character before the run', () => {
    expect(applyCase("it's okay, joey", 'title')).toBe("It's Okay, Joey");
    expect(applyCase('film', 'title', 'e')).toBe('film');
    expect(applyCase('film', 'title', ' ')).toBe('Film');
    expect(applyCase('Straße', 'upper')).toBe('STRASSE');
  });
});
