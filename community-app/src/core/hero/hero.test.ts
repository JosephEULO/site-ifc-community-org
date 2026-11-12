/** Hero slider rules and who may change slides (Joey, 2026-11-12). */
import { describe, expect, it } from 'vitest';
import {
  addHeroSlide, buildViewer, canEditHero, getHero, moveHeroSlide, removeHeroSlide, setHeroSettings, updateHeroSlide,
  type HeroOwner,
} from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { eventStore } from '@/core/api/eventStore';
import {
  backgroundVideoSrc, DEFAULT_HERO_SETTINGS, heroVideoLink, isSafeHeroLink, MAX_HERO_SLIDES, parseSliderRevolutionEmbed,
  sliderRevolutionScriptSrc, validateHeroSettings, validateSlideInput, type HeroSlideInput,
} from './index';

const pic = { from: '#4a3a1c', to: '#0b0b0d', alt: 'Set', src: 'blob:test/pic', focusX: 40, focusY: 60, zoom: 1.2 };
const pictureSlide: HeroSlideInput = { kind: 'picture', picture: pic };
const YT = 'https://youtu.be/dQw4w9WgXcQ?si=abc';
const crew: HeroOwner = { kind: 'space', id: 'space-crew' };
const home: HeroOwner = { kind: 'site', slot: 'hero' };
const lab: HeroOwner = { kind: 'site', slot: 'labPage' };
const joey = () => buildViewer('m-joseph');
const sam = () => buildViewer('m-sam');
const maya = () => buildViewer('m-maya');
const nia = () => buildViewer('m-nia');

describe('slide rules', () => {
  it('needs a picture for a picture slide and a YouTube or Vimeo link for a video slide', () => {
    expect(validateSlideInput({ kind: 'picture' }, { canUploadVideo: false }).ok).toBe(false);
    expect(validateSlideInput(pictureSlide, { canUploadVideo: false }).ok).toBe(true);
    expect(validateSlideInput({ kind: 'video' }, { canUploadVideo: false }).ok).toBe(false);
    expect(validateSlideInput({ kind: 'video', videoUrl: 'https://example.com/clip' }, { canUploadVideo: false }).ok).toBe(false);
    expect(validateSlideInput({ kind: 'video', videoUrl: 'https://soundcloud.com/a/b' }, { canUploadVideo: false }).ok).toBe(false);
    const yt = validateSlideInput({ kind: 'video', videoUrl: YT }, { canUploadVideo: false });
    expect(yt.ok && yt.value.videoUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    const vimeo = validateSlideInput({ kind: 'video', videoUrl: 'https://vimeo.com/123456789' }, { canUploadVideo: false });
    expect(vimeo.ok && vimeo.value.videoUrl).toBe('https://vimeo.com/123456789');
  });

  it('lets only Super Admins use an uploaded video file', () => {
    const file: HeroSlideInput = { kind: 'video', videoFile: 'blob:test/clip' };
    const member = validateSlideInput(file, { canUploadVideo: false });
    expect(member.ok).toBe(false);
    expect(!member.ok && member.errors[0]).toMatch(/Only Super Admins/);
    expect(validateSlideInput(file, { canUploadVideo: true }).ok).toBe(true);
    expect(validateSlideInput({ kind: 'video', videoFile: 'javascript:alert(1)' }, { canUploadVideo: true }).ok).toBe(false);
    expect(validateSlideInput({ kind: 'video', videoFile: 'blob:x', videoUrl: YT }, { canUploadVideo: true }).ok).toBe(false);
  });

  it('keeps words within their limits and needs a label and a link together', () => {
    expect(validateSlideInput({ ...pictureSlide, headline: 'x'.repeat(81) }, { canUploadVideo: false }).ok).toBe(false);
    expect(validateSlideInput({ ...pictureSlide, text: 'x'.repeat(201) }, { canUploadVideo: false }).ok).toBe(false);
    expect(validateSlideInput({ ...pictureSlide, buttonLabel: 'x'.repeat(31), buttonHref: '/events' }, { canUploadVideo: false }).ok).toBe(false);
    expect(validateSlideInput({ ...pictureSlide, buttonLabel: 'Go' }, { canUploadVideo: false }).ok).toBe(false);
    expect(validateSlideInput({ ...pictureSlide, shade: 95 }, { canUploadVideo: false }).ok).toBe(false);
    const ok = validateSlideInput({ ...pictureSlide, headline: '  Rough Cuts  ', buttonLabel: 'RSVP', buttonHref: '/events' }, { canUploadVideo: false });
    expect(ok.ok && ok.value).toMatchObject({ headline: 'Rough Cuts', button: { label: 'RSVP', href: '/events' }, shade: 35 });
  });

  it('allows button links to pages here or https addresses only', () => {
    for (const good of ['/events', '/spaces/crew-call?tab=about', '/lab#apply', 'https://www.example.com/tickets']) expect(isSafeHeroLink(good)).toBe(true);
    for (const bad of ['javascript:alert(1)', 'http://example.com', '//evil.example', '/\\evil', 'https://user:pw@example.com', 'data:text/html,hi', 'events', '/a b', 'https://localhost/']) {
      expect(isSafeHeroLink(bad), bad).toBe(false);
    }
  });

  it('builds muted background players on the fixed hosts only', () => {
    const yt = backgroundVideoSrc(heroVideoLink(YT)!)!;
    expect(new URL(yt).host).toBe('www.youtube-nocookie.com');
    expect(yt).toContain('mute=1');
    expect(yt).toContain('playlist=dQw4w9WgXcQ');
    const vimeo = backgroundVideoSrc(heroVideoLink('https://vimeo.com/123456789/abcdef1234')!)!;
    expect(new URL(vimeo).host).toBe('player.vimeo.com');
    expect(vimeo).toContain('h=abcdef1234');
    expect(vimeo).toContain('background=1');
  });

  it('checks the settings', () => {
    expect(validateHeroSettings(DEFAULT_HERO_SETTINGS)).toEqual([]);
    expect(validateHeroSettings({ ...DEFAULT_HERO_SETTINGS, intervalSeconds: 2 })).not.toEqual([]);
    expect(validateHeroSettings({ ...DEFAULT_HERO_SETTINGS, intervalSeconds: 21 })).not.toEqual([]);
    expect(validateHeroSettings({ ...DEFAULT_HERO_SETTINGS, transition: 'spin' as 'fade' })).not.toEqual([]);
    expect(validateHeroSettings({ ...DEFAULT_HERO_SETTINGS, mode: 'slider_revolution' })).not.toEqual([]);
  });
});

describe('Slider Revolution embed line', () => {
  it('takes only the key from the documented line', () => {
    expect(parseSliderRevolutionEmbed('<script src="https://embed.sliderrevolution.com/i/Ab3_x-9Q/embed.js"></script>')).toBe('Ab3_x-9Q');
    expect(parseSliderRevolutionEmbed("  <script src='https://embed.sliderrevolution.com/i/abcd1234/embed.js'></script>\n")).toBe('abcd1234');
  });

  it('refuses anything else', () => {
    for (const bad of [
      '<script src="https://evil.example/i/abcd1234/embed.js"></script>',
      '<script src="http://embed.sliderrevolution.com/i/abcd1234/embed.js"></script>',
      '<script src="https://embed.sliderrevolution.com/i/abcd1234/embed.js" onload="alert(1)"></script>',
      '<script>alert(1)</script>',
      '<script src="https://embed.sliderrevolution.com/i/ab"cd/embed.js"></script>',
      '<script src="https://embed.sliderrevolution.com/i/../x/embed.js"></script>',
      '<script src="https://embed.sliderrevolution.com/i/abcd1234/embed.js"></script><script src="https://embed.sliderrevolution.com/i/efgh5678/embed.js"></script>',
      `<script src="https://embed.sliderrevolution.com/i/${'a'.repeat(65)}/embed.js"></script>`,
      'abcd1234',
    ]) expect(parseSliderRevolutionEmbed(bad), bad).toBeNull();
  });

  it('rebuilds the script address from the fixed host', () => {
    expect(sliderRevolutionScriptSrc('abcd1234')).toBe('https://embed.sliderrevolution.com/i/abcd1234/embed.js');
    expect(() => sliderRevolutionScriptSrc('a/b"c')).toThrow();
  });
});

describe('who changes slides', () => {
  it('Spaces: the Space’s moderators, community moderators and Super Admins, not other members', async () => {
    expect(canEditHero(maya(), crew)).toBe(false);
    expect((await addHeroSlide(maya(), crew, pictureSlide)).ok).toBe(false);
    adminStore.setSpaceSettings('space-crew', { moderatorIds: ['m-sam', 'm-maya'] });
    expect(canEditHero(maya(), crew)).toBe(true);
    expect((await addHeroSlide(maya(), crew, pictureSlide)).ok).toBe(true);
    expect((await addHeroSlide(sam(), crew, pictureSlide)).ok).toBe(true);
    expect((await addHeroSlide(joey(), crew, pictureSlide)).ok).toBe(true);
    expect(getHero(crew).slides).toHaveLength(3);
  });

  it('events: their creator, moderators and Super Admins', async () => {
    const event = eventStore.byId('e1')!;
    eventStore.upsert({ ...event, createdBy: 'm-nia' });
    const owner: HeroOwner = { kind: 'event', id: 'e1' };
    expect((await addHeroSlide(maya(), owner, pictureSlide)).ok).toBe(false);
    expect((await addHeroSlide(nia(), owner, pictureSlide)).ok).toBe(true);
    expect((await addHeroSlide(sam(), owner, pictureSlide)).ok).toBe(true);
    expect(eventStore.byId('e1')!.hero!.slides).toHaveLength(2);
  });

  it('profiles: the member themselves, moderators and Super Admins', async () => {
    const owner: HeroOwner = { kind: 'member', id: 'm-maya' };
    expect((await addHeroSlide(nia(), owner, pictureSlide)).ok).toBe(false);
    expect((await addHeroSlide(maya(), owner, pictureSlide)).ok).toBe(true);
    expect((await addHeroSlide(sam(), owner, pictureSlide)).ok).toBe(true);
  });

  it('the Home and Indie Film Lab page banners: Super Admins only, not moderators', async () => {
    for (const owner of [home, lab]) {
      expect(canEditHero(sam(), owner)).toBe(false);
      expect((await addHeroSlide(sam(), owner, pictureSlide)).ok).toBe(false);
      expect((await setHeroSettings(sam(), owner, { ...DEFAULT_HERO_SETTINGS, transition: 'slide' })).ok).toBe(false);
      expect((await addHeroSlide(joey(), owner, pictureSlide)).ok).toBe(true);
    }
    // A Lab Space moderator who isn't a Super Admin still can't change the Lab page banner.
    adminStore.setSpaceSettings('space-lab', { moderatorIds: ['m-maya'] });
    expect(canEditHero(maya(), lab)).toBe(false);
  });

  it('signed-out visitors change nothing', async () => {
    expect((await addHeroSlide(buildViewer(null), home, pictureSlide)).ok).toBe(false);
    expect((await addHeroSlide(buildViewer(null), crew, pictureSlide)).ok).toBe(false);
  });

  it('ignores a forged viewer', async () => {
    const forged = { ...maya(), member: { ...maya().member!, platformRole: 'super_admin' as const } };
    expect((await addHeroSlide(forged, home, pictureSlide)).ok).toBe(false);
  });
});

describe('editing slides', () => {
  it('adds up to 8, edits, reorders and removes, logging each change in plain words', async () => {
    for (let i = 0; i < MAX_HERO_SLIDES; i++) expect((await addHeroSlide(sam(), crew, { ...pictureSlide, headline: `Slide ${i + 1}` })).ok).toBe(true);
    const ninth = await addHeroSlide(sam(), crew, pictureSlide);
    expect(!ninth.ok && ninth.errors[0]).toMatch(/up to 8/);
    const [first, second] = getHero(crew).slides;
    expect((await moveHeroSlide(sam(), crew, second!.id, 'up')).ok).toBe(true);
    expect(getHero(crew).slides.map((s) => s.headline).slice(0, 2)).toEqual(['Slide 2', 'Slide 1']);
    expect((await updateHeroSlide(sam(), crew, first!.id, { ...pictureSlide, headline: 'Rough Cuts night' })).ok).toBe(true);
    expect(getHero(crew).slides[1]!.headline).toBe('Rough Cuts night');
    expect((await removeHeroSlide(sam(), crew, first!.id)).ok).toBe(true);
    expect(getHero(crew).slides).toHaveLength(7);
    const summaries = adminStore.audit().filter((a) => a.area === 'space').map((a) => a.summary);
    expect(summaries).toContain('Added a slide to the banner of Crew Call');
    expect(summaries).toContain('Moved a slide up on the banner of Crew Call');
    expect(summaries).toContain('Changed a slide on the banner of Crew Call');
    expect(summaries).toContain('Removed a slide from the banner of Crew Call');
    expect(summaries.filter((s) => s.startsWith('Added'))).toHaveLength(8);
  });

  it('keeps a Super Admin’s uploaded video when a moderator edits the words, but won’t let them add one', async () => {
    expect((await addHeroSlide(sam(), crew, { kind: 'video', videoFile: 'blob:test/clip' })).ok).toBe(false);
    expect((await addHeroSlide(joey(), crew, { kind: 'video', videoFile: 'blob:test/clip' })).ok).toBe(true);
    const slide = getHero(crew).slides[0]!;
    expect((await updateHeroSlide(sam(), crew, slide.id, { kind: 'video', videoFile: 'blob:test/clip', headline: 'Our reel' })).ok).toBe(true);
    expect((await updateHeroSlide(sam(), crew, slide.id, { kind: 'video', videoFile: 'blob:test/other' })).ok).toBe(false);
  });

  it('saves settings and logs what changed', async () => {
    const result = await setHeroSettings(sam(), crew, { ...DEFAULT_HERO_SETTINGS, transition: 'slide', kenBurns: true, intervalSeconds: 9 });
    expect(result.ok && result.value.settings).toMatchObject({ transition: 'slide', kenBurns: true, intervalSeconds: 9 });
    const entry = adminStore.audit().at(-1)!;
    expect(entry).toMatchObject({ area: 'space', summary: 'Changed the slide settings of the banner of Crew Call' });
    expect(entry.detail).toContain('Transition: fade → slide');
    expect(entry.detail).toContain('Each slide: 7s → 9s');
  });

  it('logs site banner changes under Site', async () => {
    await addHeroSlide(joey(), lab, pictureSlide);
    expect(adminStore.audit().at(-1)).toMatchObject({ area: 'site', summary: 'Added a slide to the Indie Film Lab page banner' });
  });
});

describe('Slider Revolution: Super Admins only', () => {
  const sr = { ...DEFAULT_HERO_SETTINGS, mode: 'slider_revolution' as const, sliderRevolutionKey: 'abcd1234' };

  it('refuses moderators and Space moderators, on any hero', async () => {
    expect((await setHeroSettings(sam(), crew, sr)).ok).toBe(false);
    expect((await setHeroSettings(sam(), { kind: 'member', id: 'm-maya' }, sr)).ok).toBe(false);
    expect((await setHeroSettings(maya(), { kind: 'member', id: 'm-maya' }, sr)).ok).toBe(false);
  });

  it('lets a Super Admin switch it on, change it and switch back, each logged; a bad key is refused', async () => {
    expect((await setHeroSettings(joey(), crew, { ...sr, sliderRevolutionKey: 'bad key"' })).ok).toBe(false);
    expect((await setHeroSettings(joey(), crew, sr)).ok).toBe(true);
    expect(getHero(crew).settings).toMatchObject({ mode: 'slider_revolution', sliderRevolutionKey: 'abcd1234' });
    // A moderator can still change the other settings, but not the module.
    expect((await setHeroSettings(sam(), crew, { ...sr, transition: 'slide' })).ok).toBe(true);
    expect((await setHeroSettings(sam(), crew, { ...sr, transition: 'slide', mode: 'native' })).ok).toBe(false);
    expect((await setHeroSettings(joey(), crew, { ...sr, transition: 'slide', sliderRevolutionKey: 'efgh5678' })).ok).toBe(true);
    expect((await setHeroSettings(joey(), crew, { ...sr, transition: 'slide', sliderRevolutionKey: 'efgh5678', mode: 'native' })).ok).toBe(true);
    const summaries = adminStore.audit().filter((a) => a.area === 'space').map((a) => a.summary);
    expect(summaries).toEqual(expect.arrayContaining([
      'Switched the banner of Crew Call to Slider Revolution',
      'Changed the Slider Revolution module on the banner of Crew Call',
      'Switched the banner of Crew Call back to the built-in slider',
    ]));
  });
});
