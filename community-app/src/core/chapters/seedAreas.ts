/** The places each chapter covers to start (the data Worker's migration 0029 seeds the same). Names as the city list (GeoNames) has them. */
import type { ChapterArea } from './types';

type Seed = [slug: string, countryCode: string, region: string, city: string];
const S: Seed[] = [
  ['nyc', 'US', 'New York', 'New York City'], ['nyc', 'US', 'New York', 'Manhattan'], ['nyc', 'US', 'New York', 'Brooklyn'],
  ['nyc', 'US', 'New York', 'Queens'], ['nyc', 'US', 'New York', 'The Bronx'], ['nyc', 'US', 'New York', 'Bronx'],
  ['nyc', 'US', 'New York', 'Staten Island'], ['nyc', 'US', 'New York', 'Long Island City'],
  ['newjersey', 'US', 'New Jersey', ''],
  ['chicago', 'US', 'Illinois', 'Chicago'], ['chicago', 'US', 'Illinois', 'Evanston'], ['chicago', 'US', 'Illinois', 'Oak Park'],
  ['chicago', 'US', 'Illinois', 'Cicero'], ['chicago', 'US', 'Illinois', 'Skokie'],
  ['philly', 'US', 'Pennsylvania', 'Philadelphia'], ['philly', 'US', 'Pennsylvania', 'Upper Darby'],
  ['orlando', 'US', 'Florida', 'Orlando'], ['orlando', 'US', 'Florida', 'Kissimmee'], ['orlando', 'US', 'Florida', 'Winter Park'],
  ['orlando', 'US', 'Florida', 'Sanford'], ['orlando', 'US', 'Florida', 'Altamonte Springs'], ['orlando', 'US', 'Florida', 'Oviedo'],
  ['vegas', 'US', 'Nevada', 'Las Vegas'], ['vegas', 'US', 'Nevada', 'North Las Vegas'], ['vegas', 'US', 'Nevada', 'Henderson'],
  ['vegas', 'US', 'Nevada', 'Paradise'], ['vegas', 'US', 'Nevada', 'Spring Valley'], ['vegas', 'US', 'Nevada', 'Enterprise'],
  ['london', 'GB', 'England', 'London'], ['london', 'GB', 'England', 'City of London'], ['london', 'GB', 'England', 'Westminster'],
  ['paris', 'FR', 'Île-de-France', ''],
  ['bangkok', 'TH', 'Bangkok', ''], ['bangkok', 'TH', 'Nonthaburi', ''], ['bangkok', 'TH', 'Samut Prakan', ''],
  ['brazil', 'BR', '', ''],
];
export const seedAreasFor = (slug: string): ChapterArea[] =>
  S.filter((a) => a[0] === slug).map(([, countryCode, region, city], i) => ({ id: `area-${slug}-${i}`, countryCode, region, city }));
