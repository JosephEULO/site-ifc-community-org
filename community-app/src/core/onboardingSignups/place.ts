/**
 * Where a sign-up card says the person is based, for Admin, Members, Onboarding. The community's copy keeps the country as
 * its ISO code ("US") and the region by name; the website also keeps the country's name and, for a city picked from the
 * GeoNames list, its label ("Newark, New Jersey, United States"). Front door v2 shows the label when it agrees with the
 * card's city and country; otherwise the city, the region (never a bare region code like "05") and the country's name.
 */
import { countryName } from '../location/countries';
import type { OnboardingSignup } from './types';

const fold = (s: string) => s.trim().toLowerCase();
/** A region that is only a code: digits ("05"), or the card's own region code ("NJ"). */
const isCode = (region: string, code: string | null) => /^\d+$/.test(region) || (!!code && fold(region) === fold(code) && region.trim().length <= 3);

export function cardPlace(c: Pick<OnboardingSignup, 'city' | 'state' | 'country' | 'website'> & Pick<Partial<OnboardingSignup>, 'edited'>): string {
  // signup_card_edit: the place as the Super Admin wrote it wins once the card has been edited.
  const edited = c.edited?.editedAt ? c.edited.placeLabel?.trim() : '';
  if (edited) return edited;
  const site = c.website;
  if (!site) return [c.city, c.state, c.country].filter(Boolean).join(', ');
  const code = c.country.trim();
  const country = site.countryName?.trim() || (/^[A-Z]{2}$/.test(code) ? countryName(code) : code);
  const label = site.placeLabel?.trim() ?? '';
  const city = fold(c.city);
  if (label && (fold(label) === city || fold(label).startsWith(city + ',')) && (!site.countryName || fold(label).endsWith(fold(site.countryName)))) return label;
  const region = c.state?.trim() ?? '';
  return [c.city.trim(), region && !isCode(region, site.regionCode) ? region : '', country].filter(Boolean).join(', ');
}
