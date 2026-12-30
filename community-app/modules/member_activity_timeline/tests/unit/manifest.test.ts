/** member_activity_timeline's manifest (starts off, one table) and where each kind of item opens. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
import { linkOf } from '../../ui/Screen';

describe('member_activity_timeline manifest', () => {
  it('starts off, has a member level and owns only its prefs table', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.level).toBeTruthy();
    expect(manifest.tables).toEqual(['member_activity_timeline_prefs']);
  });
});

describe('linkOf', () => {
  it('opens each item where the site shows it', () => {
    const at = '2026-12-30T10:00:00.000Z';
    expect(linkOf({ kind: 'joined', id: null, title: '', at })).toBeNull();
    expect(linkOf({ kind: 'post', id: 'p1', title: 'x', at })).toBe('/posts/p1');
    expect(linkOf({ kind: 'event', id: 'e1', title: 'x', at })).toBe('/events/e1');
    expect(linkOf({ kind: 'project_joined', id: 'r1', title: 'x', at })).toBe('/projects/r1');
    expect(linkOf({ kind: 'challenge', id: 'c1', title: 'x', at })).toBe('/challenges/c1');
  });
});
