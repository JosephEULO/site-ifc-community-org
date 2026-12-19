/** Where a sign-up card says the person is based (cardPlace): the picked city's label, else city, region by name, country by name. */
import { describe, expect, it } from 'vitest';
import { cardPlace } from './place';
import type { WebsiteCard } from './types';

const site = (w: Partial<WebsiteCard>): WebsiteCard => ({ consent: null, consentAt: null, countryName: null, regionCode: null, placeLabel: null, roles: [], policies: [], ...w });

describe('cardPlace', () => {
  it('without the website’s side, the card as it was', () => {
    expect(cardPlace({ city: 'Newark', state: 'New Jersey', country: 'US' })).toBe('Newark, New Jersey, US');
    expect(cardPlace({ city: 'Lyon', state: null, country: 'France', website: null })).toBe('Lyon, France');
  });
  it('a picked city’s label when it agrees with the city and the country', () => {
    expect(cardPlace({ city: 'Newark', state: 'New Jersey', country: 'US', website: site({ countryName: 'United States', regionCode: 'NJ', placeLabel: 'Newark, New Jersey, United States' }) }))
      .toBe('Newark, New Jersey, United States');
  });
  it('a label that doesn’t agree is not used', () => {
    expect(cardPlace({ city: 'Lagos', state: 'Lagos', country: 'NG', website: site({ countryName: 'Nigeria', regionCode: '05', placeLabel: 'Ibadan, Oyo, Nigeria' }) })).toBe('Lagos, Lagos, Nigeria');
    expect(cardPlace({ city: 'Newark', state: 'New Jersey', country: 'US', website: site({ countryName: 'United States', placeLabel: 'Newark, Delaware, Canada' }) })).toBe('Newark, New Jersey, United States');
  });
  it('never a bare region code, and the country by name from its code', () => {
    expect(cardPlace({ city: 'Lagos', state: '05', country: 'NG', website: site({ regionCode: '05' }) })).toBe('Lagos, Nigeria');
    expect(cardPlace({ city: 'Newark', state: 'NJ', country: 'US', website: site({ regionCode: 'NJ' }) })).toBe('Newark, United States');
    expect(cardPlace({ city: 'Newark', state: 'New Jersey', country: 'US', website: site({}) })).toBe('Newark, New Jersey, United States');
  });
});
