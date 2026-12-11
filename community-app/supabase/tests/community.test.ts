/**
 * Milestone 8, community features I. Notifications follow each member's settings; saved posts and search show
 * only what that person may see; tags come from the post; RSVPs respect capacity, registration and the
 * waitlist; Actors & Crew lists the right tiers, searches from Filmmaker up and never lists AI accounts; polls,
 * questions, the resource library, discussions, Discovery and the weekly digest keep their rules. None of it
 * grants a tier, a role or Indie Film Lab.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, type Db, makeSpace, type Person, person, post, withDb } from './db';

afterAll(closePool);

async function event(db: Db, opts: { capacity?: number; registration?: boolean; closes?: string; spaceId?: string; inDays?: number } = {}): Promise<string> {
  await db.asOwner();
  return (await db.one<{ id: string }>(
    `insert into public.events (title, kind, starts_at, location, summary, capacity, registration_required, registration_closes_at, space_id)
     values ('Lighting workshop', 'workshop', now() + make_interval(days => $1), 'Brooklyn, NY', 'Hands-on lighting for small crews.', $2, $3, $4, $5) returning id`,
    [opts.inDays ?? 7, opts.capacity ?? null, opts.registration ?? false, opts.closes ?? null, opts.spaceId ?? null],
  )).id;
}

async function rsvp(db: Db, who: Person, ev: string, status: string): Promise<string> {
  await db.as(who.id);
  await db.query('insert into public.event_rsvps (event_id, profile_id, status) values ($1, $2, $3) on conflict (event_id, profile_id) do update set status = excluded.status', [ev, who.id, status]);
  await db.asOwner();
  return (await db.one<{ s: string }>('select status s from public.event_rsvps where event_id = $1 and profile_id = $2', [ev, who.id])).s;
}

async function notices(db: Db, who: Person, kind?: string): Promise<Record<string, unknown>[]> {
  await db.asOwner();
  return db.rows('select * from public.notifications where profile_id = $1 and ($2::text is null or kind = $2) order by created_at', [who.id, kind ?? null]);
}

async function giveRole(db: Db, who: Person, roleId: string) {
  await db.asOwner();
  await db.query('insert into public.profile_roles (profile_id, role_id, rank) values ($1, $2, 1) on conflict (profile_id, rank) do update set role_id = excluded.role_id', [who.id, roleId]);
}

async function roleIn(db: Db, category: 'actor' | 'crew'): Promise<string> {
  await db.asOwner();
  return (await db.one<{ id: string }>(
    `select id from public.roles where active and ${category === 'actor' ? "category_id = 'actor'" : "category_id <> 'actor'"} order by id limit 1`,
  )).id;
}

describe('notifications follow the member’s settings', () => {
  it('a switched-off kind is never stored; reactions always are', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    const p = await post(db, maya, 'Looking for a gaffer');
    await db.query('update public.account_settings set notify_mentions = false, notify_events = false where profile_id = $1', [maya.id]);
    await db.query("select private.notify($1, 'mention', $2, $3)", [maya.id, sam.id, p]);
    await db.query("select private.notify($1, 'reaction', $2, $3, null, null, 'applause')", [maya.id, sam.id, p]);
    expect((await notices(db, maya)).map((n) => n.kind)).toEqual(['reaction']);
  }));

  it('“Show when I’m online” is a Privacy switch that starts on', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    expect((await db.one<{ v: boolean }>('select show_online v from public.account_settings where profile_id = $1', [maya.id])).v).toBe(true);
    await db.query('update public.account_settings set show_online = false where profile_id = $1', [maya.id]);
    expect((await db.one<{ v: boolean }>('select show_online v from public.account_settings where profile_id = $1', [maya.id])).v).toBe(false);
  }));
});

describe('saved posts, tags and search', () => {
  it('members save only posts they can see, and nobody else sees their saves', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    const secret = await makeSpace(db, 'night-shoot-crew', 'private');
    const open = await post(db, sam, 'Free lens test day Saturday');
    const hidden = await post(db, sam, 'Crew call sheet', { spaceId: secret });
    await db.as(maya.id);
    await db.query('insert into public.saved_posts (profile_id, post_id) values ($1, $2)', [maya.id, open]);
    expect(await db.fails('insert into public.saved_posts (profile_id, post_id) values ($1, $2)', [maya.id, hidden])).toMatch(/row-level security/);
    await db.as(sam.id);
    expect(await db.rows('select * from public.saved_posts')).toEqual([]);
  }));

  it('#tags come from the post body, follow edits, and show as popular', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const p = await post(db, maya, 'Wrapped day 3! #IndieFilm #shorts and a link example.com/#anchor');
    await db.asOwner();
    const tags = async () => (await db.rows<{ tag: string }>('select tag::text from public.post_tags where post_id = $1 order by tag', [p])).map((r) => r.tag);
    expect(await tags()).toEqual(['indiefilm', 'shorts']);
    await db.query("update public.posts set body = 'Wrapped! #indiefilm #GrantWriting' where id = $1", [p]);
    expect(await tags()).toEqual(['grantwriting', 'indiefilm']);
    await db.as(maya.id);
    expect((await db.rows<{ tag: string }>('select tag from public.popular_tags(5)')).map((r) => r.tag)).toContain('indiefilm');
  }));

  it('search finds what the person can see, and nothing in Spaces they’re not in', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    const secret = await makeSpace(db, 'producers-room', 'private');
    await post(db, sam, 'Anyone shot anamorphic on a budget?');
    await post(db, sam, 'Anamorphic rental deal for the room', { spaceId: secret });
    await db.as(maya.id);
    const found = await db.one<{ r: { posts: { body: string }[]; members: unknown[] } }>("select public.search('anamorphic') r");
    expect(found.r.posts.map((x) => x.body)).toEqual(['Anyone shot anamorphic on a budget?']);
    expect((await db.one<{ r: { members: { displayName: string }[] } }>("select public.search('Sam Riv') r")).r.members.map((m) => m.displayName)).toContain('Sam Rivera');
    await db.as(null);
    expect((await db.one<{ r: { members?: unknown } }>("select public.search('Sam Riv') r")).r.members).toBeUndefined();
    expect((await db.one<{ r: Record<string, unknown> }>("select public.search('a') r")).r).toEqual({ query: 'a' });
  }));
});

describe('event RSVPs, capacity and the waitlist', () => {
  it('a full event waitlists, and a freed place moves the first person up and tells them', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    const nia = await person(db, 'Nia Brooks');
    const ev = await event(db, { capacity: 1 });
    expect(await rsvp(db, maya, ev, 'going')).toBe('going');
    expect(await rsvp(db, sam, ev, 'going')).toBe('waitlist');
    expect(await rsvp(db, nia, ev, 'going')).toBe('waitlist');
    await db.as(sam.id);
    const counts = await db.one<{ a: Record<string, unknown> }>('select public.event_attendance($1) a', [ev]);
    expect(counts.a).toMatchObject({ going: 1, waitlist: 2, capacity: 1, mine: 'waitlist' });
    await db.as(maya.id);
    await db.query('delete from public.event_rsvps where event_id = $1 and profile_id = $2', [ev, maya.id]);
    await db.asOwner();
    expect((await db.one<{ s: string }>('select status s from public.event_rsvps where event_id = $1 and profile_id = $2', [ev, sam.id])).s).toBe('going');
    expect(await notices(db, sam, 'waitlist_spot')).toHaveLength(1);
    expect(await notices(db, nia, 'waitlist_spot')).toHaveLength(0);
    await db.query('update public.events set capacity = 2 where id = $1', [ev]);
    expect((await db.one<{ s: string }>('select status s from public.event_rsvps where event_id = $1 and profile_id = $2', [ev, nia.id])).s).toBe('going');
  }));

  it('workshops need a sign-up, and close when the organiser says', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    const ev = await event(db, { registration: true });
    await db.as(maya.id);
    expect(await db.fails("insert into public.event_rsvps (event_id, profile_id, status) values ($1, $2, 'interested')", [ev, maya.id])).toMatch(/needs a sign-up/);
    expect(await rsvp(db, maya, ev, 'going')).toBe('going');
    await db.asOwner();
    await db.query("update public.events set registration_closes_at = now() - interval '1 hour' where id = $1", [ev]);
    await db.as(sam.id);
    expect(await db.fails("insert into public.event_rsvps (event_id, profile_id, status) values ($1, $2, 'going')", [ev, sam.id])).toMatch(/closed/);
  }));

  it('a moved or cancelled event tells everyone going, unless they switched event notices off', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    const ev = await event(db);
    await rsvp(db, maya, ev, 'going');
    await rsvp(db, sam, ev, 'going');
    await db.asOwner();
    await db.query('update public.account_settings set notify_events = false where profile_id = $1', [sam.id]);
    await db.query("update public.events set starts_at = starts_at + interval '1 day' where id = $1", [ev]);
    await db.query("update public.events set status = 'cancelled' where id = $1", [ev]);
    expect((await notices(db, maya, 'event_update')).map((n) => n.detail)).toEqual(['moved', 'status:cancelled']);
    expect(await notices(db, sam, 'event_update')).toHaveLength(0);
    await db.as(maya.id);
    expect(await db.fails("update public.event_rsvps set status = 'interested' where event_id = $1 and profile_id = $2", [ev, maya.id])).toMatch(/isn't taking RSVPs/);
  }));
});

describe('Actors & Crew', () => {
  it('Talent tier and up can be listed; AI accounts never are', () => withDb(async (db) => {
    const rosa = await person(db, 'Rosa Diaz', { tier: 'storyteller' });
    const nia = await person(db, 'Nia Brooks', { tier: 'talent' });
    const guide = await person(db, 'Community Guide', { tier: 'studio' });
    await db.query('update public.profiles set is_ai = true where id = $1', [guide.id]);
    await db.as(rosa.id);
    expect(await db.fails("insert into public.talent_listings (profile_id, headline) values ($1, 'Actor, Brooklyn')", [rosa.id])).toMatch(/row-level security/);
    await db.as(guide.id);
    expect(await db.fails("insert into public.talent_listings (profile_id) values ($1)", [guide.id])).toMatch(/row-level security/);
    await db.as(nia.id);
    await db.query("insert into public.talent_listings (profile_id, headline, skills) values ($1, 'Actor, comedy and drama', array['Stage combat', 'Stage combat', ' '])", [nia.id]);
    expect((await db.one<{ s: string[] }>('select skills s from public.talent_listings where profile_id = $1', [nia.id])).s).toEqual(['Stage combat']);
  }));

  it('Filmmaker tier and up search; actors and crew land on their own tabs; turning it off hides the listing', () => withDb(async (db) => {
    const nia = await person(db, 'Nia Brooks', { tier: 'talent' });
    const dev = await person(db, 'Dev Patel', { tier: 'talent' });
    const maya = await person(db, 'Maya Okafor', { tier: 'filmmaker' });
    const rosa = await person(db, 'Rosa Diaz', { tier: 'talent' });
    await giveRole(db, nia, await roleIn(db, 'actor'));
    await giveRole(db, dev, await roleIn(db, 'crew'));
    for (const who of [nia, dev]) {
      await db.as(who.id);
      await db.query("insert into public.talent_listings (profile_id, headline, day_rate, gear) values ($1, 'Available', '$400', array['Aputure 600d'])", [who.id]);
    }
    await db.as(rosa.id);
    expect(await db.fails("select * from public.find_talent('actors')")).toMatch(/needs the Filmmaker tier/);
    expect((await db.one<{ a: unknown }>('select public.my_talent_access() a')).a).toEqual({ canList: true, canSearch: false });
    await db.as(maya.id);
    const actors = await db.rows<{ display_name: string; day_rate: string; gear: string[] }>("select * from public.find_talent('actors')");
    expect(actors.map((a) => a.display_name)).toEqual(['Nia Brooks']);
    expect(actors[0]).toMatchObject({ day_rate: '', gear: [] });
    const crew = await db.rows<{ display_name: string; day_rate: string }>("select * from public.find_talent('crew', null, 'aputure')");
    expect(crew).toEqual([expect.objectContaining({ display_name: 'Dev Patel', day_rate: '$400' })]);
    expect(Object.keys(actors[0] ?? {})).not.toContain('email');
    await db.as(nia.id);
    await db.query('update public.talent_listings set listed = false where profile_id = $1', [nia.id]);
    await db.as(maya.id);
    expect(await db.rows("select * from public.find_talent('actors')")).toEqual([]);
  }));

  it('contact goes through the platform, once a day per member', () => withDb(async (db) => {
    const nia = await person(db, 'Nia Brooks', { tier: 'talent' });
    const maya = await person(db, 'Maya Okafor', { tier: 'filmmaker' });
    await giveRole(db, nia, await roleIn(db, 'actor'));
    await db.as(nia.id);
    await db.query('insert into public.talent_listings (profile_id) values ($1)', [nia.id]);
    await db.as(maya.id);
    await db.query("select public.contact_listing($1, 'Short film, Tráfico', 'We are casting a lead for a three-day shoot in May.')", [nia.id]);
    expect(await db.fails("select public.contact_listing($1, '', 'Another note about the same project.')", [nia.id])).toMatch(/already contacted/);
    expect(await notices(db, nia, 'listing_contact')).toHaveLength(1);
    await db.as(nia.id);
    expect(await db.rows('select project from public.talent_contacts')).toEqual([{ project: 'Short film, Tráfico' }]);
  }));
});

describe('polls and questions', () => {
  it('one vote each, changeable until it closes; results show after voting', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    const p = await post(db, maya, 'Which night works for the screening?');
    await db.as(sam.id);
    expect(await db.fails("select public.create_poll($1, array['Thu', 'Fri'])", [p])).toMatch(/Only the post's author/);
    await db.as(maya.id);
    await db.query("select public.create_poll($1, array['Thursday', 'Friday', 'Saturday'])", [p]);
    await db.as(sam.id);
    const before = await db.one<{ r: { showingResults: boolean; total: number | null } }>('select public.poll_results($1) r', [p]);
    expect(before.r).toMatchObject({ showingResults: false, total: null });
    await db.query('select public.vote_in_poll($1, 0)', [p]);
    await db.query('select public.vote_in_poll($1, 2)', [p]);
    const after = await db.one<{ r: { total: number; mine: number; options: { votes: number }[] } }>('select public.poll_results($1) r', [p]);
    expect(after.r.total).toBe(1);
    expect(after.r.mine).toBe(2);
    expect(after.r.options.map((o) => o.votes)).toEqual([0, 0, 1]);
    expect(await db.fails('select public.vote_in_poll($1, 7)', [p])).toMatch(/isn't one of the choices/);
    await db.asOwner();
    await db.query("update public.posts set closes_at = now() - interval '1 minute' where id = $1", [p]);
    await db.as(sam.id);
    expect(await db.fails('select public.vote_in_poll($1, 1)', [p])).toMatch(/closed/);
  }));

  it('answers tell the asker once, and the asker picks the best one', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    const p = await post(db, maya, 'Best budget wireless lav?');
    await db.as(maya.id);
    await db.query('select public.ask_question($1)', [p]);
    await db.as(sam.id);
    const answer = (await db.one<{ id: string }>("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Deity W.Lav') returning id", [p, sam.id])).id;
    expect((await notices(db, maya)).map((n) => n.kind)).toEqual(['answer']);
    await db.as(maya.id);
    await db.query('insert into public.answer_votes (comment_id, profile_id) values ($1, $2)', [answer, maya.id]);
    await db.query('select public.choose_best_answer($1, $2)', [p, answer]);
    expect(await notices(db, sam, 'best_answer')).toHaveLength(1);
    await db.as(sam.id);
    expect(await db.fails('select public.choose_best_answer($1, null)', [p])).toMatch(/Only the person who asked/);
  }));
});

describe('the resource library', () => {
  it('the team adds versions in order; Storyteller and up open them; below sees titles only', () => withDb(async (db) => {
    const mod = await person(db, 'Sam Rivera', { role: 'moderator' });
    const rosa = await person(db, 'Rosa Diaz', { tier: 'storyteller' });
    const cal = await person(db, 'Cal Ng');
    await db.as(cal.id);
    expect(await db.fails("insert into public.resources (title, category_id) values ('Sweat Equity Agreement', 'agreements')")).toMatch(/row-level security/);
    await db.as(mod.id);
    const r = (await db.one<{ id: string }>("insert into public.resources (title, category_id, description) values ('Sweat Equity Agreement', 'agreements', 'Joey''s template') returning id")).id;
    await db.query("insert into public.resource_versions (resource_id, version, file_path, file_name, mime_type, size_bytes) values ($1, 1, 'agreements/sweat-equity-v1.pdf', 'Sweat Equity Agreement.pdf', 'application/pdf', 52000)", [r]);
    expect(await db.fails("insert into public.resource_versions (resource_id, version, link_url) values ($1, 3, 'https://example.com/v3')", [r])).toMatch(/next version number/);
    await db.as(rosa.id);
    expect(await db.rows('select version from public.resource_versions where resource_id = $1', [r])).toEqual([{ version: 1 }]);
    await db.as(cal.id);
    expect(await db.rows('select title from public.resources')).toEqual([{ title: 'Sweat Equity Agreement' }]);
    expect(await db.rows('select version from public.resource_versions')).toEqual([]);
  }));
});

describe('discussions, Discovery and the weekly digest', () => {
  it('a discussion has a title, lives in a Space and uses that Space’s categories', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const a = await makeSpace(db, 'writers-room', 'public');
    const b = await makeSpace(db, 'sound-dept', 'public');
    await db.asOwner();
    const cat = (await db.one<{ id: string }>("insert into public.discussion_categories (space_id, name) values ($1, 'Feedback') returning id", [b])).id;
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [a, maya.id]);
    expect(await db.fails("insert into public.posts (author_id, space_id, visibility, body, kind) values ($1, $2, 'space', 'Notes', 'discussion')", [maya.id, a])).toMatch(/needs a title/);
    expect(await db.fails("insert into public.posts (author_id, space_id, visibility, body, kind, title, category_id) values ($1, $2, 'space', 'Notes', 'discussion', 'Act two notes', $3)", [maya.id, a, cat])).toMatch(/another Space/);
    await db.query("insert into public.posts (author_id, space_id, visibility, body, kind, title) values ($1, $2, 'space', 'Notes', 'discussion', 'Act two notes')", [maya.id, a]);
    await db.as(maya.id);
    expect((await db.rows<{ title: string }>('select title from public.space_discussions($1)', [a])).map((r) => r.title)).toEqual(['Act two notes']);
  }));

  it('only the Super Admin changes Discovery, up to 8 sections shown; members near you use the chosen city', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    const nia = await person(db, 'Nia Brooks');
    await db.query("update public.profiles set location = 'Brooklyn, NY' where id = any($1)", [[maya.id, sam.id, nia.id]]);
    await db.query('update public.account_settings set show_location = false where profile_id = $1', [nia.id]);
    await db.as(maya.id);
    expect(await db.fails(`select public.save_discovery_settings('[{"id":"events","title":"Events"}]')`)).toMatch(/Only the Super Admin/);
    expect((await db.rows<{ display_name: string }>('select display_name from public.members_near()')).map((r) => r.display_name)).toEqual(['Sam Rivera']);
    await db.as(joseph.id);
    const nine = JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, title: `Section ${i}` })));
    expect(await db.fails('select public.save_discovery_settings($1)', [nine])).toMatch(/up to 8/);
    await db.query(`select public.save_discovery_settings('[{"id":"events","title":"This week"}]')`);
  }));

  it('the weekly digest queues one email per member, once a week, from the server only', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Rivera');
    await db.query("update public.account_settings set email_digest = 'off' where profile_id = $1", [sam.id]);
    await post(db, sam, 'Our short got into Tribeca! #festival');
    await db.as(maya.id);
    expect(await db.fails('select public.queue_weekly_digest()')).toMatch(/permission denied/);
    await db.asService();
    const queued = (await db.one<{ n: number }>('select public.queue_weekly_digest() n')).n;
    expect(queued).toBeGreaterThanOrEqual(1);
    expect((await db.one<{ n: number }>('select public.queue_weekly_digest() n')).n).toBe(0);
    await db.asOwner();
    expect(await db.rows("select 1 from public.email_outbox where template = 'weekly_digest' and profile_id = $1", [maya.id])).toHaveLength(1);
    expect(await db.rows("select 1 from public.email_outbox where template = 'weekly_digest' and profile_id = $1", [sam.id])).toHaveLength(0);
  }));
});
