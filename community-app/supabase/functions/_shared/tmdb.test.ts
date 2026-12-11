import { describe, expect, it } from 'vitest';
import { creditsFrom, describeTmdbCheck, imdbNameId, personFromFind, readTmdbKey, tmdbRequest } from './tmdb.ts';

describe('TMDB credit import', () => {
  it('reads IMDb name pages only', () => {
    expect(imdbNameId('https://www.imdb.com/name/nm1234567/')).toBe('nm1234567');
    expect(imdbNameId('https://pro.imdb.com/name/nm12345678')).toBe('nm12345678');
    expect(imdbNameId('https://imdb.com.evil.example/name/nm1234567/')).toBeNull();
    expect(imdbNameId('http://www.imdb.com/name/nm1234567/')).toBeNull();
  });

  it('sends a v3 key as api_key and a read access token as a Bearer token', () => {
    const v3 = tmdbRequest('a'.repeat(32), '/find/nm1234567', { external_source: 'imdb_id' });
    expect(v3.url).toBe(`https://api.themoviedb.org/3/find/nm1234567?external_source=imdb_id&api_key=${'a'.repeat(32)}`);
    const token = `eyJ${'x'.repeat(120)}`;
    const v4 = tmdbRequest(token, '/configuration');
    expect(v4.url).toBe('https://api.themoviedb.org/3/configuration');
    expect((v4.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${token}`);
    expect(readTmdbKey(() => 'nope')).toBeNull();
  });

  it('turns TMDB’s answers into credits, newest first, without “Self” appearances', () => {
    expect(personFromFind({ person_results: [{ id: 7, name: 'Maya Okafor' }] })).toEqual({ id: 7, name: 'Maya Okafor' });
    expect(personFromFind({ person_results: [] })).toBeNull();
    const credits = creditsFrom({
      cast: [{ credit_id: 'c1', media_type: 'movie', title: 'Night Shift', release_date: '2025-03-01', character: 'Nurse' }, { credit_id: 'c2', media_type: 'tv', name: 'Late Show', first_air_date: '2024-01-01', character: 'Self' }],
      crew: [{ credit_id: 'c3', media_type: 'tv', name: 'Harbor Lights', first_air_date: '2023-05-05', job: 'Director of Photography', department: 'Camera' }],
    });
    expect(credits).toEqual([
      { id: 'c1', kind: 'cast', title: 'Night Shift', media: 'movie', year: '2025', role: 'Nurse', department: 'Acting' },
      { id: 'c3', kind: 'crew', title: 'Harbor Lights', media: 'tv', year: '2023', role: 'Director of Photography', department: 'Camera' },
    ]);
    expect(describeTmdbCheck(200).ok).toBe(true);
    expect(describeTmdbCheck(401).message).toMatch(/turned the key down/);
  });
});
