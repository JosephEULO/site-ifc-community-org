/**
 * The front site's header (Joey, Nov 18; file 71): the community's header options for the front site. Anyone reads
 * it; only the Super Admin changes it; the same rules as the community's slides; every change logged.
 */
import { describe, expect, it } from 'vitest';
import { type Db, person, withDb } from './db';

const PIC = { src: 'https://media.example.org/site/front_banner/a.webp', from: '#4a3a1c', to: '#0b0b0d', alt: 'A crew at dusk', focusX: 50, focusY: 40, zoom: 1.2 };
const SETTINGS = { transition: 'fade', kenBurns: true, autoplay: true, intervalSeconds: 7, showText: true, mode: 'native' };
const HERO = {
  banner: { ...PIC, shade: 35 },
  slides: [
    { id: 'slide-a', kind: 'picture', picture: PIC, headline: 'Make films together', text: 'Join the Collective.', button: { label: 'Join', href: '/join' }, shade: 40 },
    { id: 'slide-b', kind: 'video', videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', shade: 20 },
    { id: 'slide-c', kind: 'video', videoUrl: 'https://vimeo.com/123456789/abcdef12', button: { label: 'Watch', href: 'https://vimeo.com/123456789' } },
  ],
  settings: SETTINGS,
};
const read = async (db: Db) => (await db.one<{ hero: unknown }>("select hero from public.front_site_settings where key = 'front-site'")).hero;
const save = (db: Db, hero: unknown) =>
  db.query("update public.front_site_settings set hero = $1::jsonb where key = 'front-site' returning key", [JSON.stringify(hero)]);

describe('front site header', () => {
  it('starts as the front site’s own header, and anyone can read it without signing in', () => withDb(async (db) => {
    await db.as(null);
    expect(await read(db)).toEqual({});
    expect(await db.fails("update public.front_site_settings set hero = '{}' where key = 'front-site'")).toMatch(/permission denied/);
    // Read in one call with the sections, the way the front site does.
    const row = await db.one<{ sections: unknown; hero: unknown }>("select sections, hero from public.front_site_settings where key = 'front-site'");
    expect(row.hero).toEqual({});
  }));

  it('lets only the Super Admin change it, and logs what it shows now', () => withDb(async (db) => {
    const member = await person(db, 'Plain Member');
    const mod = await person(db, 'Mod Person', { role: 'moderator' });
    const admin = await person(db, 'Super Admin', { role: 'super_admin' });
    for (const who of [member, mod]) {
      await db.as(who.id);
      expect((await save(db, HERO)).rowCount).toBe(0);
    }
    await db.as(admin.id);
    expect((await save(db, HERO)).rowCount).toBe(1);
    await db.as(null);
    expect(await read(db)).toEqual(HERO);
    await db.as(admin.id);
    await save(db, { ...HERO, settings: { ...SETTINGS, mode: 'slider_revolution', sliderRevolutionKey: 'abcd_1234' } });
    await save(db, { banner: { ...PIC, shade: 50 }, settings: SETTINGS });
    await save(db, {});
    await db.asOwner();
    const log = await db.rows<{ summary: string; detail: string; actor_id: string }>(
      "select summary, detail, actor_id from public.audit_log where area = 'site' and summary = 'Changed the front site header' order by at, id");
    expect(log.map((l) => l.detail)).toEqual([
      'Header picture changed. Slides changed. Slide settings changed. Shows 3 slides',
      'Slide settings changed. Shows a Slider Revolution module',
      'Header picture changed. Slides changed. Slide settings changed. Shows a header picture',
      'Header picture changed. Slide settings changed. Shows the front site\'s own header',
    ]);
    expect(new Set(log.map((l) => l.actor_id))).toEqual(new Set([admin.id]));
    // Changing the sections still logs only the sections.
    await db.as(admin.id);
    await db.query(`update public.front_site_settings set sections = '{"events": false}' where key = 'front-site'`);
    await db.asOwner();
    expect((await db.one<{ n: number }>("select count(*)::int n from public.audit_log where summary = 'Changed the front site header'")).n).toBe(4);
  }));

  it('checks the same rules as the community’s slides', () => withDb(async (db) => {
    const admin = await person(db, 'Super Admin', { role: 'super_admin' });
    await db.as(admin.id);
    const slide = HERO.slides[0]!;
    const bad: [unknown, RegExp][] = [
      [{ ...HERO, extra: 1 }, /Unknown header detail: extra/],
      [{ slides: Array.from({ length: 9 }, (_, i) => ({ ...slide, id: `s${i}` })) }, /up to 8 slides/],
      [{ banner: { ...PIC, src: 'http://insecure.example.org/a.jpg' }, settings: SETTINGS }, /picture can.t be used/],
      [{ banner: { ...PIC, src: 'javascript:alert(1)' } }, /picture can.t be used/],
      [{ banner: { ...PIC, onload: 'x' } }, /Unknown picture detail: onload/],
      [{ banner: { ...PIC, zoom: 4 } }, /position can.t be used/],
      [{ banner: { ...PIC, shade: 95 } }, /0 to 80%/],
      [{ slides: [{ ...slide, picture: { ...PIC, shade: 10 } }] }, /Unknown picture detail: shade/],
      [{ slides: [{ id: 'v', kind: 'video', videoUrl: 'https://evil.example.org/watch?v=dQw4w9WgXcQ' }] }, /YouTube or Vimeo/],
      [{ slides: [{ id: 'v', kind: 'video' }] }, /link or a file/],
      [{ slides: [{ id: 'v', kind: 'video', videoUrl: HERO.slides[1]!.videoUrl, videoFile: 'https://m.example.org/a.mp4' }] }, /link or a file/],
      [{ slides: [{ id: 'v', kind: 'video', videoFile: 'https://m.example.org/a.exe' }] }, /video file can.t be used/],
      [{ slides: [{ ...slide, videoUrl: HERO.slides[1]!.videoUrl }] }, /picture slide has no video/],
      [{ slides: [{ id: 'p', kind: 'picture' }] }, /Choose a picture/],
      [{ slides: [{ ...slide, kind: 'embed' }] }, /picture or a video/],
      [{ slides: [{ ...slide, html: '<script>' }] }, /Unknown slide detail: html/],
      [{ slides: [slide, slide] }, /its own id/],
      [{ slides: [{ ...slide, headline: 'x'.repeat(81) }] }, /80 characters/],
      [{ slides: [{ ...slide, button: { label: 'Go', href: 'javascript:alert(1)' } }] }, /page on the site/],
      [{ slides: [{ ...slide, button: { label: 'Go', href: '//evil.example.org' } }] }, /page on the site/],
      [{ slides: [{ ...slide, button: { label: 'Go' } }] }, /both a label/],
      [{ settings: { ...SETTINGS, intervalSeconds: 30 } }, /3 to 20 seconds/],
      [{ settings: { ...SETTINGS, transition: 'spin' } }, /fade or a slide/],
      [{ settings: { ...SETTINGS, mode: 'slider_revolution' } }, /embed line first/],
      [{ settings: { ...SETTINGS, mode: 'slider_revolution', sliderRevolutionKey: '"><script>' } }, /key can.t be used/],
      [{ settings: { ...SETTINGS, script: 'x' } }, /Unknown slide setting: script/],
      [{ slides: [slide] }, /slide settings are missing/],
      [{ banner: PIC }, /slide settings are missing/],
    ];
    for (const [hero, message] of bad) expect(await db.fails("update public.front_site_settings set hero = $1::jsonb where key = 'front-site'", [JSON.stringify(hero)])).toMatch(message);
    expect(await db.fails(`update public.front_site_settings set hero = '[]' where key = 'front-site'`)).toMatch(/front_site_hero_is_an_object|described/);
    await db.as(null);
    expect(await read(db)).toEqual({});
  }));

  it('lets only the Super Admin upload the header picture', () => withDb(async (db) => {
    const mod = await person(db, 'Mod Person', { role: 'moderator' });
    const admin = await person(db, 'Super Admin', { role: 'super_admin' });
    const may = async (id: string, owner: string) => {
      await db.as(id);
      return (await db.one<{ ok: boolean }>("select private.can_write_picture('site', $1, 'banner') ok", [owner])).ok;
    };
    expect(await may(admin.id, 'front_banner')).toBe(true);
    expect(await may(mod.id, 'front_banner')).toBe(false);
    expect(await may(admin.id, 'home_banner')).toBe(true);
    expect(await may(admin.id, 'somewhere_else')).toBe(false);
  }));
});
