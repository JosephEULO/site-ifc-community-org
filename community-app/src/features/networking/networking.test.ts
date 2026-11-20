import { describe, expect, it } from 'vitest';
import { matchRole, parseCsv, peopleFromCsv } from './people';
import { mirrorRows } from './PrintSheets';
import { passNumber } from './EventNetworkingPanel';

describe('backstage pass printer', () => {
  it('reads CSV with quotes, doubled quotes, semicolons and CRLF', () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([['a', 'b, c', 'say "hi"'], ['1', '2', '3']]);
    expect(parseCsv('name;role\nAna;Editor')).toEqual([['name', 'role'], ['Ana', 'Editor']]);
  });

  it('takes columns by header in any order, and matches roles by name, title or alias', () => {
    const people = peopleFromCsv('chapter,primary role,name,secondary role\nNYC,DP,Jordan Ellis,Director\n,Spaceship Pilot,Sam Lee,\n');
    expect(people).toHaveLength(2);
    expect(people[0]!.name).toBe('Jordan Ellis');
    expect(people[0]!.roles.map((r) => r.roleId)).toEqual(['dop', 'director']);
    expect(people[0]!.chapter).toBe('NYC');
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
    expect(passNumber('nyc', 41)).toBe('NYC-0042');
    expect(passNumber('', 0)).toBe('IFC-0001');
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
