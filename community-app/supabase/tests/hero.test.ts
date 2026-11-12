/**
 * The database rules for the hero slider (Joey, 2026-11-12): who changes slides on which banner,
 * the slide rules, reordering, the audit log, and the Super Admin-only Slider Revolution option.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, makeSpace, person, withDb, type Db } from './db';

afterAll(closePool);

const YT = 'https://youtu.be/dQw4w9WgXcQ?si=abc';
const PIC = '{"path":"heroes/one.webp","focusX":50,"focusY":40,"zoom":1.2}';
const newSlider = (col: 'space_id' | 'event_id' | 'profile_id' | 'site_slot') => `insert into public.hero_sliders (${col}) values ($1) returning id`;
const addPicture = 'insert into public.hero_slides (slider_id, position, kind, picture) values ($1, $2, \'picture\', $3) returning id';

async function eventBy(db: Db, creator: string, spaceId: string | null = null): Promise<string> {
  await db.asOwner();
  return (await db.one<{ id: string }>(
    "insert into public.events (title, kind, starts_at, location, summary, space_id, created_by) values ('Lighting on a Budget', 'workshop', '2026-12-10T23:00:00Z', 'Elizabeth, NJ', 'Practical lighting with gear you already own.', $1, $2) returning id",
    [spaceId, creator],
  )).id;
}

async function logs(db: Db, area: string) {
  await db.asOwner();
  return db.rows<{ summary: string; detail: string | null }>('select summary, detail from public.audit_log where area = $1 order by id', [area]);
}

describe('who changes slides', () => {
  it('Spaces: the Space’s moderators, community moderators and Super Admins; not other members', () => withDb(async (db) => {
    const space = await makeSpace(db, 'crew-call', 'public');
    const maya = await person(db, 'Maya Okafor');
    const nia = await person(db, 'Nia Brooks');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    await db.asOwner();
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, maya.id]);

    await db.as(nia.id);
    expect(await db.fails(newSlider('space_id'), [space])).toMatch(/row-level security/);
    await db.as(maya.id);
    const { id: slider } = await db.one<{ id: string }>(newSlider('space_id'), [space]);
    await db.query(addPicture, [slider, 1, PIC]);
    await db.as(nia.id);
    expect(await db.fails(addPicture, [slider, 2, PIC])).toMatch(/row-level security/);
    expect((await db.query('update public.hero_sliders set transition = \'slide\' where id = $1', [slider])).rowCount).toBe(0);
    expect((await db.query('delete from public.hero_slides where slider_id = $1', [slider])).rowCount).toBe(0);
    await db.as(sam.id);
    await db.query(addPicture, [slider, 2, PIC]);
    await db.as(joey.id);
    await db.query(addPicture, [slider, 3, PIC]);
    await db.as(null);
    expect(await db.rows('select id from public.hero_slides where slider_id = $1', [slider])).toHaveLength(3);
    expect((await logs(db, 'space')).filter((l) => l.summary === 'Added a slide to the banner of crew-call')).toHaveLength(3);
  }));

  it('events: their creator, their Space’s moderators, moderators and Super Admins', () => withDb(async (db) => {
    const space = await makeSpace(db, 'shore-shorts', 'public');
    const maya = await person(db, 'Maya Okafor');
    const nia = await person(db, 'Nia Brooks');
    const rosa = await person(db, 'Rosa Delgado');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const event = await eventBy(db, maya.id, space);
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, rosa.id]);
    await db.as(nia.id);
    expect(await db.fails(newSlider('event_id'), [event])).toMatch(/row-level security/);
    await db.as(maya.id);
    const { id: slider } = await db.one<{ id: string }>(newSlider('event_id'), [event]);
    await db.query(addPicture, [slider, 1, PIC]);
    await db.as(rosa.id);
    await db.query(addPicture, [slider, 2, PIC]);
    await db.as(sam.id);
    await db.query(addPicture, [slider, 3, PIC]);
    await db.as(nia.id);
    expect(await db.fails(addPicture, [slider, 4, PIC])).toMatch(/row-level security/);
    expect((await logs(db, 'event')).map((l) => l.summary)).toContain('Added a slide to the banner of Lighting on a Budget');
  }));

  it('profiles: the member themselves, moderators and Super Admins', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const nia = await person(db, 'Nia Brooks');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    await db.as(nia.id);
    expect(await db.fails(newSlider('profile_id'), [maya.id])).toMatch(/row-level security/);
    await db.as(maya.id);
    const { id: slider } = await db.one<{ id: string }>(newSlider('profile_id'), [maya.id]);
    await db.query(addPicture, [slider, 1, PIC]);
    await db.as(sam.id);
    await db.query(addPicture, [slider, 2, PIC]);
    await db.as(nia.id);
    expect(await db.fails(addPicture, [slider, 3, PIC])).toMatch(/row-level security/);
    expect((await logs(db, 'member')).map((l) => l.summary)).toContain('Added a slide to the banner of Maya Okafor');
  }));

  it('the Home and Indie Film Lab page banners: Super Admins only, not moderators', () => withDb(async (db) => {
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    await db.as(sam.id);
    expect(await db.fails(newSlider('site_slot'), ['home_banner'])).toMatch(/row-level security/);
    await db.as(joey.id);
    const { id: home } = await db.one<{ id: string }>(newSlider('site_slot'), ['home_banner']);
    const { id: lab } = await db.one<{ id: string }>(newSlider('site_slot'), ['lab_banner']);
    expect(await db.fails(newSlider('site_slot'), ['home_lab_card'])).toMatch(/check/);
    await db.query(addPicture, [lab, 1, PIC]);
    await db.as(sam.id);
    expect(await db.fails(addPicture, [home, 1, PIC])).toMatch(/row-level security/);
    expect((await db.query("update public.hero_sliders set ken_burns = true where id = $1", [lab])).rowCount).toBe(0);
    expect((await db.query('delete from public.hero_slides where slider_id = $1', [lab])).rowCount).toBe(0);
    await db.as(null);
    expect(await db.rows('select id from public.hero_slides where slider_id = $1', [lab])).toHaveLength(1);
    expect((await logs(db, 'site')).map((l) => l.summary)).toEqual(['Added a slide to the Indie Film Lab page banner']);
  }));

  it('signed-out visitors read banners but change nothing; private Spaces’ slides stay private', () => withDb(async (db) => {
    const hidden = await makeSpace(db, 'hidden-room', 'private');
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    await db.as(joey.id);
    const { id: slider } = await db.one<{ id: string }>(newSlider('space_id'), [hidden]);
    await db.query(addPicture, [slider, 1, PIC]);
    await db.as(null);
    expect(await db.fails(newSlider('profile_id'), [maya.id])).toMatch(/permission denied/);
    expect(await db.rows('select id from public.hero_slides where slider_id = $1', [slider])).toHaveLength(0);
    await db.as(maya.id);
    expect(await db.rows('select id from public.hero_sliders where id = $1', [slider])).toHaveLength(0);
  }));
});

describe('slide rules', () => {
  it('checks every slide: at most 8, kind, video links, button links, words and gradient', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    const { id: s } = await db.one<{ id: string }>(newSlider('profile_id'), [maya.id]);
    for (let p = 1; p <= 8; p++) await db.query(addPicture, [s, p, PIC]);
    expect(await db.fails(addPicture, [s, 9, PIC])).toMatch(/check/);
    expect(await db.fails(addPicture, [s, 8, PIC])).toMatch(/one_slide_per_position|duplicate/);
    await db.query('delete from public.hero_slides where slider_id = $1 and position > 2', [s]);

    const add = (cols: string, vals: unknown[]) => `insert into public.hero_slides (slider_id, position, ${cols}) values ($1, 3, ${vals.map((_, i) => `$${i + 2}`).join(', ')})`;
    expect(await db.fails(add('kind', ['picture']), [s, 'picture'])).toMatch(/picture_or_video/);
    expect(await db.fails(add('kind', ['video']), [s, 'video'])).toMatch(/picture_or_video/);
    expect(await db.fails(add('kind, video_url', [0, 0]), [s, 'video', 'https://example.com/clip.mp4'])).toMatch(/check/);
    expect(await db.fails(add('kind, video_url', [0, 0]), [s, 'video', 'https://soundcloud.com/a/b'])).toMatch(/check/);
    expect(await db.fails(add('kind, picture, video_url', [0, 0, 0]), [s, 'picture', PIC, YT])).toMatch(/picture_or_video/);
    expect(await db.fails(add('kind, upload_path', [0, 0]), [s, 'video', 'heroes/mine.mp4'])).toMatch(/Only Super Admins can upload a video file/);
    expect(await db.fails(add('kind, picture, headline', [0, 0, 0]), [s, 'picture', PIC, 'x'.repeat(81)])).toMatch(/check/);
    expect(await db.fails(add('kind, picture, body', [0, 0, 0]), [s, 'picture', PIC, 'x'.repeat(201)])).toMatch(/check/);
    expect(await db.fails(add('kind, picture, shade', [0, 0, 0]), [s, 'picture', PIC, 95])).toMatch(/check/);
    expect(await db.fails(add('kind, picture, button_label', [0, 0, 0]), [s, 'picture', PIC, 'RSVP'])).toMatch(/a_button_needs_both/);
    for (const bad of ['javascript:alert(1)', 'http://example.com', '//evil.example', '/\\evil', 'https://user:pw@example.com/', 'data:text/html,hi', 'events']) {
      expect(await db.fails(add('kind, picture, button_label, button_href', [0, 0, 0, 0]), [s, 'picture', PIC, 'Go', bad]), bad).toMatch(/check/);
    }
    await db.query(add('kind, video_url, headline, body, button_label, button_href, shade', [0, 0, 0, 0, 0, 0, 0]),
      [s, 'video', YT, 'Rough Cuts night', 'Bring a phone.', 'RSVP', '/events?when=soon', 60]);
    await db.query('insert into public.hero_slides (slider_id, position, kind, picture, button_label, button_href) values ($1, 4, \'picture\', $2, \'Tickets\', \'https://tickets.example.com/night\')', [s, PIC]);
    expect(await db.rows('select id from public.hero_slides where slider_id = $1', [s])).toHaveLength(4);
  }));

  it('lets Super Admins add an uploaded video; others keep it but can’t swap in their own', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    await db.as(maya.id);
    const { id: s } = await db.one<{ id: string }>(newSlider('profile_id'), [maya.id]);
    await db.as(joey.id);
    const { id: slide } = await db.one<{ id: string }>("insert into public.hero_slides (slider_id, position, kind, upload_path) values ($1, 1, 'video', 'heroes/reel.mp4') returning id", [s]);
    await db.as(maya.id);
    await db.query("update public.hero_slides set headline = 'My reel' where id = $1", [slide]);
    expect(await db.fails("update public.hero_slides set upload_path = 'heroes/mine.mp4' where id = $1", [slide])).toMatch(/Only Super Admins/);
  }));

  it('reorders through move_hero_slide only, logging each move once', () => withDb(async (db) => {
    const space = await makeSpace(db, 'crew-call', 'public');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const nia = await person(db, 'Nia Brooks');
    await db.as(sam.id);
    const { id: s } = await db.one<{ id: string }>(newSlider('space_id'), [space]);
    const a = (await db.one<{ id: string }>(addPicture, [s, 1, PIC])).id;
    const b = (await db.one<{ id: string }>(addPicture, [s, 3, PIC])).id;
    expect(await db.fails('update public.hero_slides set position = 2 where id = $1', [a])).toMatch(/permission denied/);
    await db.query("select public.move_hero_slide($1, 'up')", [b]);
    expect(await db.rows('select id, position from public.hero_slides where slider_id = $1 order by position', [s])).toEqual([{ id: b, position: 1 }, { id: a, position: 3 }]);
    await db.query("select public.move_hero_slide($1, 'up')", [b]); // already first: nothing happens
    await db.as(nia.id);
    expect(await db.fails("select public.move_hero_slide($1, 'down')", [b])).toMatch(/can't change this banner/);
    await db.as(null);
    expect(await db.fails("select public.move_hero_slide($1, 'down')", [b])).toMatch(/permission denied/);
    const moves = (await logs(db, 'space')).filter((l) => l.summary.startsWith('Moved'));
    expect(moves).toEqual([{ summary: 'Moved a slide up on the banner of crew-call', detail: 'Slide 3 → 1' }]);
  }));

  it('logs edits and removals in plain words, and settings changes with what changed', () => withDb(async (db) => {
    const space = await makeSpace(db, 'crew-call', 'public');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    await db.as(sam.id);
    const { id: s } = await db.one<{ id: string }>(newSlider('space_id'), [space]);
    const { id: slide } = await db.one<{ id: string }>(addPicture, [s, 1, PIC]);
    await db.query("update public.hero_slides set headline = 'Crew call Friday' where id = $1", [slide]);
    await db.query('update public.hero_sliders set transition = \'slide\', interval_seconds = 9, show_text = true where id = $1', [s]);
    expect(await db.fails('update public.hero_sliders set interval_seconds = 2 where id = $1', [s])).toMatch(/check/);
    expect(await db.fails('update public.hero_sliders set space_id = null, profile_id = $2 where id = $1', [s, sam.id])).toMatch(/permission denied/);
    await db.query('delete from public.hero_slides where id = $1', [slide]);
    const log = await logs(db, 'space');
    expect(log.map((l) => l.summary)).toEqual([
      'Added a slide to the banner of crew-call',
      'Changed a slide on the banner of crew-call',
      'Changed the slide settings of the banner of crew-call',
      'Removed a slide from the banner of crew-call',
    ]);
    expect(log[2]!.detail).toBe('Transition: fade → slide. Each slide: 7s → 9s. Slide words shown');
  }));
});

describe('Slider Revolution Anywhere', () => {
  it('only Super Admins switch it on or change it, on any hero; the key must look like a key', () => withDb(async (db) => {
    const space = await makeSpace(db, 'crew-call', 'public');
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    await db.as(maya.id);
    expect(await db.fails("insert into public.hero_sliders (profile_id, mode, slider_revolution_key) values ($1, 'slider_revolution', 'abcd1234')", [maya.id])).toMatch(/Only Super Admins can set up Slider Revolution/);
    const { id: own } = await db.one<{ id: string }>(newSlider('profile_id'), [maya.id]);
    expect(await db.fails("update public.hero_sliders set slider_revolution_key = 'abcd1234' where id = $1", [own])).toMatch(/Only Super Admins/);
    await db.as(sam.id);
    const { id: s } = await db.one<{ id: string }>(newSlider('space_id'), [space]);
    expect(await db.fails("update public.hero_sliders set mode = 'slider_revolution', slider_revolution_key = 'abcd1234' where id = $1", [s])).toMatch(/Only Super Admins/);
    await db.as(joey.id);
    expect(await db.fails("update public.hero_sliders set mode = 'slider_revolution' where id = $1", [s])).toMatch(/slider_revolution_needs_a_key/);
    for (const bad of ['<script src="https://embed.sliderrevolution.com/i/abcd1234/embed.js"></script>', 'abc', 'ab"cd1234', 'abcd/1234', 'x'.repeat(65)]) {
      expect(await db.fails('update public.hero_sliders set slider_revolution_key = $2 where id = $1', [s, bad]), bad).toMatch(/check/);
    }
    await db.query("update public.hero_sliders set mode = 'slider_revolution', slider_revolution_key = 'Ab3_x-9Q' where id = $1", [s]);
    // A moderator can still change the other settings, but not the module.
    await db.as(sam.id);
    await db.query("update public.hero_sliders set transition = 'slide' where id = $1", [s]);
    expect(await db.fails("update public.hero_sliders set mode = 'native' where id = $1", [s])).toMatch(/Only Super Admins/);
    await db.as(joey.id);
    await db.query("update public.hero_sliders set slider_revolution_key = 'efgh5678' where id = $1", [s]);
    await db.query("update public.hero_sliders set mode = 'native' where id = $1", [s]);
    const log = await logs(db, 'space');
    expect(log.map((l) => l.summary)).toEqual([
      'Switched the banner of crew-call to Slider Revolution',
      'Changed the slide settings of the banner of crew-call',
      'Changed the Slider Revolution module on the banner of crew-call',
      'Switched the banner of crew-call back to the built-in slider',
    ]);
    expect(log.every((l) => !l.detail?.includes('efgh5678'))).toBe(true);
  }));
});

describe('Projects and Challenges (Joey, 2026-11-12, "Add slides to both")', () => {
  async function projectBy(db: Db, owner: string, kind: 'project' | 'challenge', spaceId: string | null = null): Promise<string> {
    await db.asOwner();
    return (await db.one<{ id: string }>(
      "insert into public.projects (title, kind, stage, summary, owner_id, space_id) values ('Night Bus', $1, 'Development', 'A short set on the last bus out of Newark.', $2, $3) returning id",
      [kind, owner, spaceId],
    )).id;
  }

  it('moderators and Super Admins add, edit and remove slides; a member and the project’s own lead can’t; all logged', () => withDb(async (db) => {
    const lead = await person(db, 'Maya Okafor');
    const nia = await person(db, 'Nia Brooks');
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    for (const kind of ['project', 'challenge'] as const) {
      const project = await projectBy(db, lead.id, kind);
      for (const who of [lead, nia]) {
        await db.as(who.id);
        expect(await db.fails('insert into public.hero_sliders (project_id) values ($1) returning id', [project])).toMatch(/row-level security/);
      }
      await db.as(sam.id);
      const { id: slider } = await db.one<{ id: string }>('insert into public.hero_sliders (project_id) values ($1) returning id', [project]);
      const { id: first } = await db.one<{ id: string }>(addPicture, [slider, 1, PIC]);
      await db.query("update public.hero_slides set headline = 'Casting now' where id = $1", [first]);
      for (const who of [lead, nia]) {
        await db.as(who.id);
        expect(await db.fails(addPicture, [slider, 2, PIC])).toMatch(/row-level security/);
        expect((await db.query("update public.hero_slides set headline = 'Hijacked' where id = $1", [first])).rowCount).toBe(0);
        expect((await db.query('delete from public.hero_slides where id = $1', [first])).rowCount).toBe(0);
        expect((await db.query("update public.hero_sliders set transition = 'slide' where id = $1", [slider])).rowCount).toBe(0);
      }
      await db.as(joey.id);
      await db.query(addPicture, [slider, 2, PIC]);
      await db.query('delete from public.hero_slides where id = $1', [first]);
      await db.as(null);
      expect(await db.rows('select id from public.hero_slides where slider_id = $1', [slider])).toHaveLength(1);
    }
    expect((await logs(db, 'project')).map((l) => l.summary).filter((s) => /slide/.test(s))).toEqual([
      'Added a slide to the banner of Night Bus', 'Changed a slide on the banner of Night Bus', 'Added a slide to the banner of Night Bus', 'Removed a slide from the banner of Night Bus',
      'Added a slide to the banner of Night Bus', 'Changed a slide on the banner of Night Bus', 'Added a slide to the banner of Night Bus', 'Removed a slide from the banner of Night Bus',
    ]);
  }));

  it('Slider Revolution and video uploads stay Super Admin only; slides of a private Space’s project stay private', () => withDb(async (db) => {
    const sam = await person(db, 'Sam Mod', { role: 'moderator' });
    const joey = await person(db, 'Joey Admin', { role: 'super_admin' });
    const nia = await person(db, 'Nia Brooks');
    const hidden = await makeSpace(db, 'shore-shorts', 'private');
    const project = await projectBy(db, sam.id, 'project', hidden);
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [hidden, sam.id]);
    await db.as(sam.id);
    expect(await db.fails("insert into public.hero_sliders (project_id, mode, slider_revolution_key) values ($1, 'slider_revolution', 'abcd1234')", [project])).toMatch(/Only Super Admins/);
    const { id: slider } = await db.one<{ id: string }>('insert into public.hero_sliders (project_id) values ($1) returning id', [project]);
    expect(await db.fails("update public.hero_sliders set mode = 'slider_revolution', slider_revolution_key = 'abcd1234' where id = $1", [slider])).toMatch(/Only Super Admins/);
    expect(await db.fails("insert into public.hero_slides (slider_id, position, kind, upload_path) values ($1, 1, 'video', 'heroes/a.mp4')", [slider])).toMatch(/Only Super Admins can upload/);
    await db.query(addPicture, [slider, 1, PIC]);
    await db.as(joey.id);
    await db.query("update public.hero_sliders set mode = 'slider_revolution', slider_revolution_key = 'abcd1234' where id = $1", [slider]);
    await db.as(nia.id);
    expect(await db.rows('select id from public.hero_sliders where id = $1', [slider])).toHaveLength(0);
    expect(await db.rows('select id from public.hero_slides where slider_id = $1', [slider])).toHaveLength(0);
    expect((await logs(db, 'project')).map((l) => l.summary)).toContain('Switched the banner of Night Bus to Slider Revolution');
  }));
});
