/** Chapter sites (Joey, Nov 20): which chapter an address belongs to, the ?site= stand-in, and where join goes. */
import { describe, expect, it } from 'vitest';
import { chapterPreviewPath, chapterSiteUrl, chapterSlugFromHost, chapterSlugFromQuery, onboardingUrl } from './site';

const BASE = 'theindiefilmcollective.org';

describe('chapter sites', () => {
  it('reads the chapter from its subdomain, and nothing else', () => {
    expect(chapterSlugFromHost('nyc.theindiefilmcollective.org', BASE)).toBe('nyc');
    expect(chapterSlugFromHost('NYC.TheIndieFilmCollective.org.', BASE)).toBe('nyc');
    expect(chapterSlugFromHost('newjersey.theindiefilmcollective.org:443', BASE)).toBe('newjersey');
    for (const host of ['theindiefilmcollective.org', 'www.theindiefilmcollective.org', 'api-dev.theindiefilmcollective.org',
      'festivals.theindiefilmcollective.org', 'a.b.theindiefilmcollective.org', 'nyc.theindiefilmcollective.org.evil.com',
      'nyctheindiefilmcollective.org', 'ifc-staging.pages.dev', 'localhost']) {
      expect(chapterSlugFromHost(host, BASE)).toBeNull();
    }
  });

  it('lets ?site= pick a chapter for the tab where there are no subdomains, and ?site= clear it', () => {
    expect(chapterSlugFromQuery('?site=nyc', null)).toBe('nyc');
    expect(chapterSlugFromQuery('?site=NYC', null)).toBe('nyc');
    expect(chapterSlugFromQuery('', 'paris')).toBe('paris');
    expect(chapterSlugFromQuery('?site=', 'paris')).toBeNull();
    expect(chapterSlugFromQuery('?site=www', null)).toBeNull();
    expect(chapterSlugFromQuery('?site=<script>', null)).toBeNull();
    expect(chapterSlugFromQuery('', 'www')).toBeNull();
    expect(chapterSlugFromQuery('?chapter=nyc', null)).toBeNull();
  });

  it('builds a chapter’s own address, its preview path, and the public site’s sign-up with the chapter', () => {
    expect(chapterSiteUrl('nyc')).toBe('https://nyc.theindiefilmcollective.org');
    expect(chapterPreviewPath('nyc')).toBe('/?site=nyc');
    expect(onboardingUrl('nyc')).toBe('https://www.theindiefilmcollective.org/?chapter=nyc#join');
    expect(onboardingUrl(null)).toBe('https://www.theindiefilmcollective.org/#join');
  });
});
