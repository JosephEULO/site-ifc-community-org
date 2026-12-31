/** Chapter sites (Joey, Nov 20): which chapter an address belongs to, the ?site= stand-in, and where join goes. */
import { describe, expect, it } from 'vitest';
import { chapterPreviewPath, chapterSiteUrl, chapterSlugFromHost, chapterSlugFromQuery, onboardingUrl } from './site';

const BASE = 'theindiefilmcollective.org';

describe('chapter sites', () => {
  it('reads the chapter from its subdomain, and nothing else', () => {
    expect(chapterSlugFromHost('testville.theindiefilmcollective.org', BASE)).toBe('testville');
    expect(chapterSlugFromHost('TESTVILLE.TheIndieFilmCollective.org.', BASE)).toBe('testville');
    expect(chapterSlugFromHost('newjersey.theindiefilmcollective.org:443', BASE)).toBe('newjersey');
    for (const host of ['theindiefilmcollective.org', 'www.theindiefilmcollective.org', 'api-dev.theindiefilmcollective.org',
      'festivals.theindiefilmcollective.org', 'actorsstudio.theindiefilmcollective.org', 'a.b.theindiefilmcollective.org', 'testville.theindiefilmcollective.org.evil.com',
      'testvilletheindiefilmcollective.org', 'ifc-staging.pages.dev', 'localhost']) {
      expect(chapterSlugFromHost(host, BASE)).toBeNull();
    }
  });

  it('lets ?site= pick a chapter for the tab where there are no subdomains, and ?site= clear it', () => {
    expect(chapterSlugFromQuery('?site=testville', null)).toBe('testville');
    expect(chapterSlugFromQuery('?site=TESTVILLE', null)).toBe('testville');
    expect(chapterSlugFromQuery('', 'paris')).toBe('paris');
    expect(chapterSlugFromQuery('?site=', 'paris')).toBeNull();
    expect(chapterSlugFromQuery('?site=www', null)).toBeNull();
    expect(chapterSlugFromQuery('?site=<script>', null)).toBeNull();
    expect(chapterSlugFromQuery('', 'www')).toBeNull();
    expect(chapterSlugFromQuery('?chapter=testville', null)).toBeNull();
  });

  it('builds a chapter’s own address, its preview path, and the public site’s sign-up with the chapter', () => {
    expect(chapterSiteUrl('testville')).toBe('https://testville.theindiefilmcollective.org');
    expect(chapterPreviewPath('testville')).toBe('/?site=testville');
    expect(onboardingUrl('testville')).toBe('https://www.theindiefilmcollective.org/?chapter=testville#join');
    expect(onboardingUrl(null)).toBe('https://www.theindiefilmcollective.org/#join');
    // With the code of the member whose invite link they opened, as the main site reads it (?ref=).
    expect(onboardingUrl(null, 'theo-marsh')).toBe('https://www.theindiefilmcollective.org/?ref=theo-marsh#join');
    expect(onboardingUrl('testville', 'a&b')).toBe('https://www.theindiefilmcollective.org/?chapter=testville&ref=a%26b#join');
  });
});
