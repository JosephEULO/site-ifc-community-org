import { describe, expect, it } from 'vitest';
import { COMMUNITY_ORIGIN } from '@/core/legal';
import { MAX_LINK, matchRole, parseCsv, peopleFromCsv, personFromMember, safeLink } from './people';
import { mirrorRows } from './PrintSheets';
import { passNumber, pickableMembers } from './EventNetworkingPanel';

describe('backstage pass printer', () => {
  it('reads CSV with quotes, doubled quotes, semicolons and CRLF', () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([['a', 'b, c', 'say "hi"'], ['1', '2', '3']]);
    expect(parseCsv('name;role\nAna;Editor')).toEqual([['name', 'role'], ['Ana', 'Editor']]);
  });

  it('takes columns by header in any order, and matches roles by name, title or alias', () => {
    const people = peopleFromCsv('chapter,primary role,name,secondary role\nTST,DP,Jordan Ellis,Director\n,Spaceship Pilot,Sam Lee,\n');
    expect(people).toHaveLength(2);
    expect(people[0]!.name).toBe('Jordan Ellis');
    expect(people[0]!.roles.map((r) => r.roleId)).toEqual(['dop', 'director']);
    expect(people[0]!.chapter).toBe('TST');
    expect(people[1]!.roles[0]).toEqual({ roleId: undefined, text: 'Spaceship Pilot' });
  });

  it('reads a sheet with no header as name and three roles', () => {
    const people = peopleFromCsv('Dana Morales,Actress,Writer\n');
    expect(people[0]!.roles.map((r) => r.roleId)).toEqual(['actor', 'writer']);
  });

  it('keeps only real web links for the QR code', () => {
    const people = peopleFromCsv('name,profile link\nA,https://example.org/a\nB,javascript:alert(1)\n');
    expect(people[0]!.qrUrl).toBe('https://example.org/a');
    expect(people[1]!.qrUrl).toBeUndefined();
  });

  it('matches roles case-insensitively and ignores blanks', () => {
    expect(matchRole('GAFFER')).toBe('gaffer');
    expect(matchRole('  ')).toBeUndefined();
  });

  it('mirrors each row on the backs, padding the last row', () => {
    expect(mirrorRows(['a', 'b', 'c', 'd', 'e'], 2)).toEqual(['b', 'a', 'd', 'c', null, 'e']);
  });

  it('numbers passes with the prefix', () => {
    expect(passNumber('tst', 41)).toBe('TST-0042');
    expect(passNumber('', 0)).toBe('tifc-0001');
    expect(passNumber(' TIFC ', 1)).toBe('tifc-0002');
  });
});

describe('long names and roles on a pass', () => {
  it('shrink to fit instead of breaking a word', async () => {
    const { fitScale } = await import('./BackstagePass');
    expect(fitScale('Producer', 11)).toBe(1);
    expect(fitScale('Cinematographer', 11)).toBeCloseTo(11 / 15);
    expect(fitScale('Supercalifragilisticexpialidocious', 10)).toBe(0.55);
  });
});

describe('code check Lows (Nov 20)', () => {
  it('Low 1: pass QR codes point at the community address', () => {
    const p = personFromMember({ id: 'm1', handle: 'ana', displayName: 'Ana', roles: [] } as never, COMMUNITY_ORIGIN);
    expect(p.qrUrl).toBe('https://community.theindiefilmcollective.org/members/ana');
  });

  it('Low 2: demo people and AI accounts are never offered for passes', () => {
    const members = [
      { id: 'a', displayName: 'Ana Real' },
      { id: 'b', displayName: 'Ben Demo', isDemo: true },
      { id: 'c', displayName: 'Cy Bot', isAi: true },
    ];
    expect(pickableMembers(members, '').map((m) => m.id)).toEqual(['a']);
    expect(pickableMembers(members, 'ben')).toEqual([]);
  });

  it('Low 3: a long single-word name shrinks further than a role and stays whole', async () => {
    const { fitScale, NAME_FLOOR } = await import('./BackstagePass');
    const surname = 'Wolfeschlegelsteinhaus';
    expect(fitScale(surname, 10, NAME_FLOOR)).toBeCloseTo(10 / surname.length);
    expect(fitScale(surname, 10)).toBe(0.55);
  });

  it('Low 4: overlong links are left off passes', () => {
    const long = `https://example.com/?${'x'.repeat(MAX_LINK)}`;
    expect(safeLink(long)).toBeUndefined();
    expect(safeLink(' https://example.com/reel ')).toBe('https://example.com/reel');
    expect(safeLink('javascript:alert(1)')).toBeUndefined();
    expect(peopleFromCsv(`name,profile link\nAna,${long}\n`)[0]!.qrUrl).toBeUndefined();
  });
});

describe('Governor report 42 (Nov 20)', () => {
  it('passes from profiles use the title the member chose to show (Show as)', () => {
    const p = personFromMember({ id: 'm1', handle: 'maya', displayName: 'Maya', roles: [{ roleId: 'writer', rank: 2 }, { roleId: 'actor', rank: 1, displayLabel: 'Actress' }] } as never, COMMUNITY_ORIGIN);
    expect(p.roles.map((r) => [r.roleId, r.text])).toEqual([['actor', 'Actress'], ['writer', 'Writer']]);
  });

  it('a 4 x 3 role keeps to one line where it can', async () => {
    const { fitScale } = await import('./BackstagePass');
    expect(fitScale('Production Designer', 11, 0.55, 1.3)).toBeCloseTo((11 * 1.3) / 19);
    expect(fitScale('Production Designer', 11)).toBe(1);
  });
});

