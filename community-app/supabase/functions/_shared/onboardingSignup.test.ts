import { describe, expect, it } from 'vitest';
import { allowedOrigins, readCard } from './onboardingSignup';

describe('the front site card through the server function', () => {
  it('keeps only text fields and a list of reasons, and drops anything else', () => {
    expect(readCard({ email: 'a@b.test', first_name: 'Nia', role: 5, why_joining: ['learn_and_grow', 3, null], extra: 'x', token: 't' })).toEqual({
      email: 'a@b.test', first_name: 'Nia', last_name: null, role: null, role_other: null, country: null, state: null, city: null,
      work_link: null, why_joining: ['learn_and_grow'],
    });
    expect(readCard(null).why_joining).toEqual([]);
  });

  it('lets both the app and the front site post', () => {
    expect(allowedOrigins('https://ifc-staging.pages.dev', 'https://indiefilmcollective.example')).toBe('https://ifc-staging.pages.dev,https://indiefilmcollective.example');
    expect(allowedOrigins('https://ifc-staging.pages.dev', undefined)).toBe('https://ifc-staging.pages.dev');
  });
});
