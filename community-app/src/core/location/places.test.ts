import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cityFileKey, displayLocation, foldText, placeProblems, regionsOf, resetCityCache, searchCities } from './places';

/** Serves the real split city files from public/geo, as the site does. */
function serveGeoFiles() {
  vi.stubGlobal('fetch', async (url: string) => {
    const path = resolve(__dirname, '../../../public', String(url).replace(/^\/+/, ''));
    try {
      const body = readFileSync(path, 'utf8');
      return new Response(body, { headers: { 'content-type': 'application/json' } });
    } catch {
      return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } });
    }
  });
}

afterEach(() => { vi.unstubAllGlobals(); resetCityCache(); });

describe('places (Joey, Nov 16: worldwide, country / region / city)', () => {
  it('folds accents and special letters, and files names by their first two letters', () => {
    expect(foldText('São Paulo')).toBe('sao paulo');
    expect(foldText('Zürich')).toBe('zurich');
    expect(foldText('Łódź')).toBe('lodz');
    expect(cityFileKey('São Paulo')).toBe('sa');
    expect(cityFileKey("'s-Hertogenbosch")).toBe('sh');
    expect(cityFileKey('A')).toBe('a_');
  });

  it('writes the profile line as City, Region, or City, Country when there is no region or it repeats the city', () => {
    expect(displayLocation({ countryCode: 'US', region: 'New Jersey', city: 'Newark' })).toBe('Newark, New Jersey');
    expect(displayLocation({ countryCode: 'NG', region: 'Lagos', city: 'Lagos' })).toBe('Lagos, Nigeria');
    expect(displayLocation({ countryCode: 'SG', region: '', city: 'Singapore' })).toBe('Singapore, Singapore');
  });

  it('checks a place before saving', () => {
    expect(placeProblems(null)).toHaveLength(1);
    expect(placeProblems({ countryCode: 'ZZ', region: '', city: 'X' })).toEqual(['Choose a country.']);
    expect(placeProblems({ countryCode: 'US', region: '', city: ' ' })).toEqual(['Add your city or town.']);
  });

  it('finds cities across the world from the real list, with region and country, exact names and then the biggest places first', async () => {
    serveGeoFiles();
    // Biggest first, wherever the viewer is: Paris, France before Paris, Texas; Newark, New Jersey before Delaware and Ohio.
    const paris = await searchCities('paris', { preferCountry: 'US' });
    expect(paris[0]).toMatchObject({ city: 'Paris', countryCode: 'FR', region: 'Île-de-France' });
    expect(paris[1]).toMatchObject({ city: 'Paris', countryCode: 'US', region: 'Texas' });
    const newark = await searchCities('Newark');
    expect(newark[0]).toEqual({ city: 'Newark', region: 'New Jersey', countryCode: 'US', label: 'Newark, New Jersey, United States' });
    expect(newark.slice(1, 3).map((c) => c.region)).toEqual(['Ohio', 'California']);
    // Exact names still come before longer ones: "Newark" before "Newark-on-Trent".
    expect(newark.findIndex((c) => c.city !== 'Newark')).toBeGreaterThan(5);
    expect((await searchCities('sao paulo'))[0]).toMatchObject({ city: 'São Paulo', countryCode: 'BR' });
    expect((await searchCities('lagos')).some((c) => c.countryCode === 'NG')).toBe(true);
    expect(await searchCities('n')).toEqual([]);
    // A comma narrows by state, region or country, by name or code.
    expect((await searchCities('Newark, NJ'))[0]).toMatchObject({ city: 'Newark', region: 'New Jersey' });
    expect((await searchCities('newark, new j')).every((c) => c.region === 'New Jersey')).toBe(true);
    expect((await searchCities('Paris, France'))[0]).toMatchObject({ city: 'Paris', countryCode: 'FR' });
    expect((await regionsOf('CA'))).toContain('Ontario');
  });

  it('falls back to a few well-known places when the list can’t be reached (as in the preview)', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    expect((await searchCities('newa'))[0]).toMatchObject({ city: 'Newark', region: 'New Jersey', countryCode: 'US' });
  });
});
