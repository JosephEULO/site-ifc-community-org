/** The front site's header (Joey, Nov 18; file 71): the community's slider rules, kept in the front site's own row. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_HERO_SETTINGS } from '../hero';
import {
  addFrontHeroSlide, emptyFrontHero, frontHeroChangeDetail, frontHeroShows, moveFrontHeroSlide, readFrontHero, removeFrontHeroSlide,
  setFrontHeroBanner, setFrontHeroBannerShade, setFrontHeroSettings, toStoredFrontHero, updateFrontHeroSlide, type FrontSiteHero,
} from './hero';

const ok = (r: ReturnType<typeof addFrontHeroSlide>): FrontSiteHero => { if (!r.ok) throw new Error(r.errors.join(' ')); return r.value; };
const PIC = { from: '#111111', to: '#000000', alt: 'Set', src: 'https://media.example.org/a.webp', focusX: 50, focusY: 50, zoom: 1, shade: 20 };

describe('front site header', () => {
  it('reads missing or broken data as the front site’s own header, and stores that as {}', () => {
    for (const raw of [undefined, null, {}, [], 'x']) {
      const hero = readFrontHero(raw);
      expect(hero).toEqual(emptyFrontHero());
      expect(frontHeroShows(hero)).toBe('own');
      expect(toStoredFrontHero(hero)).toEqual({});
    }
  });

  it('sets a header picture with its gradient, and goes back to the own header', () => {
    let hero = ok(setFrontHeroBanner(emptyFrontHero(), { src: 'https://media.example.org/b.webp', focusX: 40.4, focusY: 60, zoom: 1.234, shade: 50 }));
    expect(hero.banner).toMatchObject({ src: 'https://media.example.org/b.webp', focusX: 40, zoom: 1.23, shade: 50 });
    expect(frontHeroShows(hero)).toBe('picture');
    hero = ok(setFrontHeroBannerShade(hero, 10));
    expect(hero.banner?.shade).toBe(10);
    expect(setFrontHeroBanner(hero, { src: 'javascript:x', focusX: 50, focusY: 50, zoom: 1 }).ok).toBe(false);
    expect(setFrontHeroBannerShade(emptyFrontHero(), 10).ok).toBe(false);
    expect(toStoredFrontHero(ok(setFrontHeroBanner(hero, null)))).toEqual({});
  });

  it('adds, edits, moves and removes slides with the community’s checks', () => {
    let hero = ok(addFrontHeroSlide(emptyFrontHero(), { kind: 'video', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' }));
    expect(hero.slides[0]).toMatchObject({ kind: 'video', videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    // Slide pictures keep their frame only, never a banner gradient the database doesn't take.
    hero = ok(addFrontHeroSlide(hero, { kind: 'picture', picture: PIC, headline: ' Join us ', buttonLabel: 'Join', buttonHref: '/join' }));
    expect(hero.slides[1]!.picture).not.toHaveProperty('shade');
    expect(hero.slides[1]).toMatchObject({ headline: 'Join us', button: { label: 'Join', href: '/join' } });
    expect(frontHeroShows(hero)).toBe('slides');
    expect(addFrontHeroSlide(hero, { kind: 'video', videoUrl: 'https://evil.example.org/v' }).ok).toBe(false);
    expect(addFrontHeroSlide(hero, { kind: 'picture', picture: PIC, buttonLabel: 'Go', buttonHref: 'javascript:alert(1)' }).ok).toBe(false);
    const [a, b] = hero.slides.map((s) => s.id);
    hero = ok(moveFrontHeroSlide(hero, b!, 'up'));
    expect(hero.slides.map((s) => s.id)).toEqual([b, a]);
    hero = ok(updateFrontHeroSlide(hero, a!, { kind: 'video', videoUrl: 'https://vimeo.com/123456789' }));
    expect(hero.slides[1]!.videoUrl).toBe('https://vimeo.com/123456789');
    hero = ok(removeFrontHeroSlide(hero, b!));
    expect(hero.slides).toHaveLength(1);
    let full = emptyFrontHero();
    for (let i = 0; i < 8; i++) full = ok(addFrontHeroSlide(full, { kind: 'video', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' }));
    expect(addFrontHeroSlide(full, { kind: 'video', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' })).toMatchObject({ ok: false });
  });

  it('switches to Slider Revolution only with a key, and stores just the parts the database takes', () => {
    expect(setFrontHeroSettings(emptyFrontHero(), { ...DEFAULT_HERO_SETTINGS, mode: 'slider_revolution' }).ok).toBe(false);
    const hero = ok(setFrontHeroSettings(emptyFrontHero(), { ...DEFAULT_HERO_SETTINGS, mode: 'slider_revolution', sliderRevolutionKey: 'abcd_1234' }));
    expect(frontHeroShows(hero)).toBe('slider_revolution');
    expect(toStoredFrontHero(hero)).toEqual({ settings: { ...DEFAULT_HERO_SETTINGS, mode: 'slider_revolution', sliderRevolutionKey: 'abcd_1234' } });
    expect(frontHeroChangeDetail(emptyFrontHero(), hero)).toBe('Slide settings changed. Shows a Slider Revolution module');
  });
});
