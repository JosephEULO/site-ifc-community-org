/** collab_matching's manifest (starts off, a feature of Projects, Emerging and up with a preview below) and its matching rules. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
import { levelAllows, type LevelRule } from '@/core/public';
import { cleanRoleIds, placeWords, rankProjects, samePlace, scoreProject, MAX_LEARN_ROLES } from '../../worker/match.js';

const rule: LevelRule = { kind: 'min', tier: 'storyteller', below: 'view' }; // module.json's { "min": "emerging", "below": "view" }

describe('collab_matching manifest', () => {
  it('starts off, folds under Projects, and names its two tables in block 0150–0159', () => {
    expect(manifest.defaultOn).toBe(false);
    expect([manifest.kind, manifest.parent, manifest.group]).toEqual(['feature', 'projects', 'work']);
    expect(manifest.level).toEqual({ min: 'emerging', below: 'view' });
    expect(manifest.tables).toEqual(['collab_matching_projects', 'collab_matching_interest']);
    expect(manifest.migrations.block).toEqual([150, 159]);
  });

  it('lets Emerging and up offer, on the ladder; with separate options, Emerging and Studio', () => {
    expect(levelAllows(rule, ['community'], false)).toBe(false);
    for (const t of ['storyteller', 'talent', 'filmmaker', 'studio'] as const) expect(levelAllows(rule, [t], false)).toBe(true);
    expect(levelAllows(rule, ['storyteller'], true)).toBe(true);
    expect(levelAllows(rule, ['studio'], true)).toBe(true);
  });
});

describe('matching rules', () => {
  it('reads places as words, ignoring case, accents and filler', () => {
    expect(placeWords('Elizabeth, NJ')).toEqual(['elizabeth']);
    expect(placeWords('São Paulo')).toEqual(['sao', 'paulo']);
    expect(samePlace('Newark, NJ', 'newark')).toBe(true);
    expect(samePlace('', 'Newark')).toBe(false);
    expect(samePlace('Remote', 'Remote')).toBe(false);
  });

  it('cleans role ids: strings only, once each, at most eight', () => {
    expect(cleanRoleIds([' a ', 'a', 3, '', 'b'])).toEqual(['a', 'b']);
    expect(cleanRoleIds(Array.from({ length: 12 }, (_, i) => `r${i}`))).toHaveLength(MAX_LEARN_ROLES);
    expect(cleanRoleIds('nope')).toEqual([]);
  });

  it('scores role matches above place, any-role projects lowest, and new-this-week as a tie breaker', () => {
    const now = Date.parse('2027-01-10T00:00:00Z');
    const me = { memberRoles: ['sound'], place: 'Testcity' };
    expect(scoreProject(me, { learnRoles: ['sound'], location: 'Elsewhere' }, now).score).toBe(3);
    expect(scoreProject(me, { learnRoles: ['gaffer'], location: 'Testcity' }, now).score).toBe(2);
    expect(scoreProject(me, { learnRoles: [], location: 'Elsewhere' }, now).score).toBe(1);
    expect(scoreProject(me, { learnRoles: ['gaffer'], location: 'Elsewhere' }, now).score).toBe(0);
    expect(scoreProject(me, { learnRoles: ['sound'], markedAt: '2027-01-08T00:00:00Z' }, now).fresh).toBe(true);
    const ranked = rankProjects(me, [
      { id: 'any', learnRoles: [], location: '' },
      { id: 'none', learnRoles: ['gaffer'], location: '' },
      { id: 'role', learnRoles: ['sound'], location: 'Testcity' },
    ], now);
    expect(ranked.map((p) => p.id)).toEqual(['role', 'any']);
  });

  it('uses no place when the member shows none', () => {
    expect(scoreProject({ memberRoles: [], place: '' }, { learnRoles: ['x'], location: 'Testcity' }).near).toBe(false);
  });
});
