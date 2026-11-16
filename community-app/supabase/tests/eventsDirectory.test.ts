/**
 * The Events page (Joey's mockup 09, 2026-11-16): new kinds, end dates and Online; staff and Space moderators publish,
 * Filmmaker members submit for approval; staff approve or decline; featured events; the directory; locked Lab events.
 */
import { describe, expect, it } from 'vitest';
import { makeSpace, person, spaceId, withDb } from './db';

const input = (extra: Record<string, unknown> = {}) => ({
  title: 'Producers Roundtable', kind: 'Panel', startsAt: '2027-01-15T00:00:00Z', location: 'Online (Live)', online: true,
  summary: 'Development, funding, and distribution for independent filmmakers.', ...extra,
});
type Row = { id: string; kind: string; endsAt: string | null; online: boolean; approval: string; approvalNote: string; featuredRank: number | null;
  going: number; interested: number; myRsvp: string | null; lab: boolean; locked: boolean };

describe('events directory', () => {
  it('staff publish directly, Filmmaker members submit for approval, free members cannot host', () => withDb(async (db) => {
    const free = await person(db, 'Fran Free');
    const maker = await person(db, 'Fay Filmmaker', { tier: 'filmmaker' });
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(free.id);
    expect(await db.one<{ m: string }>('select public.my_event_host_mode() m')).toEqual({ m: 'none' });
    expect(await db.fails('select public.create_event($1)', [input()])).toMatch(/Filmmaker membership/);
    await db.as(maker.id);
    expect(await db.one<{ m: string }>('select public.my_event_host_mode() m')).toEqual({ m: 'submit' });
    const sub = (await db.one<{ r: { id: string; approval: string } }>('select public.create_event($1) r', [input({ title: 'Night Shoot Meetup', kind: 'Meetup', online: false, location: 'Newark, NJ' })])).r;
    expect(sub.approval).toBe('pending');
    expect(await db.fails('select public.create_event($1)', [input({ endsAt: '2027-01-14T00:00:00Z' })])).toMatch(/end date/);
    expect(await db.fails('select public.create_event($1)', [input({ kind: 'Party' })])).toMatch(/kind of event/);
    await db.as(mod.id);
    const pub = (await db.one<{ r: { id: string; approval: string } }>('select public.create_event($1) r', [input({ kind: 'Challenge', title: '30-Day Short Film Challenge', endsAt: '2027-01-31T00:00:00Z' })])).r;
    expect(pub.approval).toBe('approved');
    // Others don't see the submitted event until it's approved.
    await db.as(free.id);
    const seen = (await db.one<{ d: Row[] }>('select public.event_directory() d')).d.map((r) => r.id);
    expect(seen).toContain(pub.id);
    expect(seen).not.toContain(sub.id);
    const challenge = (await db.one<{ d: Row[] }>('select public.event_directory() d')).d.find((r) => r.id === pub.id)!;
    expect(challenge).toMatchObject({ kind: 'challenge', online: true, approval: 'approved' });
    expect(challenge.endsAt).toBeTruthy();
    await db.as(maker.id);
    expect((await db.one<{ d: Row[] }>('select public.event_directory() d')).d.find((r) => r.id === sub.id)).toMatchObject({ approval: 'pending' });
  }));

  it('a Space moderator publishes in their Space; staff approve or decline, and editing a declined event resubmits it', () => withDb(async (db) => {
    const maker = await person(db, 'Fay Filmmaker', { tier: 'filmmaker' });
    const spaceMod = await person(db, 'Sam Spacemod');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const space = await makeSpace(db, 'night-shoots', 'public');
    await db.asOwner();
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [space, spaceMod.id]);
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, spaceMod.id]);
    await db.as(spaceMod.id);
    expect(await db.one<{ m: string }>('select public.my_event_host_mode() m')).toEqual({ m: 'space' });
    expect((await db.one<{ r: { approval: string } }>('select public.create_event($1) r', [input({ spaceId: space })])).r.approval).toBe('approved');
    await db.as(maker.id);
    const id = (await db.one<{ r: { id: string } }>('select public.create_event($1) r', [input({ title: 'Rooftop Screening', kind: 'Screening' })])).r.id;
    expect(await db.fails('select public.review_event($1, true)', [id])).toMatch(/Only the team/);
    await db.as(mod.id);
    await db.query('select public.review_event($1, false, $2)', [id, 'Please add the address.']);
    await db.as(maker.id);
    expect((await db.one<{ d: Row[] }>('select public.event_directory() d')).d.find((r) => r.id === id)).toMatchObject({ approval: 'declined', approvalNote: 'Please add the address.' });
    expect((await db.one<{ r: { approval: string } }>('select public.save_event($1, $2) r', [id, input({ title: 'Rooftop Screening', kind: 'Screening', location: '12 Main St, Newark, NJ', online: false })])).r.approval).toBe('pending');
    await db.as(mod.id);
    await db.query('select public.review_event($1, true)', [id]);
    await db.asOwner();
    expect(await db.one('select approval, kind, location from public.events where id = $1', [id])).toEqual({ approval: 'approved', kind: 'screening', location: '12 Main St, Newark, NJ' });
  }));

  it('features up to 5 published events, counts RSVPs and marks Lab events locked for members outside the Lab', () => withDb(async (db) => {
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const mia = await person(db, 'Mia Member');
    const otto = await person(db, 'Otto Other');
    const lab = await spaceId(db, 'lab');
    await db.as(mod.id);
    const id = (await db.one<{ r: { id: string } }>('select public.create_event($1) r', [input()])).r.id;
    const labEvent = (await db.one<{ r: { id: string } }>('select public.create_event($1) r', [input({ title: 'Editing for Indie Filmmakers', kind: 'Workshop', spaceId: lab, startsAt: '2027-01-10T16:00:00Z' })])).r.id;
    await db.query('select public.save_featured_events($1)', [[id]]);
    expect(await db.fails('select public.save_featured_events($1)', [['00000000-0000-0000-0000-000000000001']])).toMatch(/published events/);
    await db.as(mia.id);
    expect(await db.fails('select public.save_featured_events($1)', [[id]])).toMatch(/Only the team/);
    await db.query("insert into public.event_rsvps (event_id, profile_id, status) values ($1, $2, 'interested')", [id, mia.id]);
    await db.as(otto.id);
    const row = (await db.one<{ d: Row[] }>('select public.event_directory() d')).d.find((r) => r.id === id)!;
    expect(row).toMatchObject({ featuredRank: 1, interested: 1, going: 0, myRsvp: null });
    expect((await db.one<{ d: Row[] }>('select public.event_directory() d')).d.find((r) => r.id === labEvent)).toMatchObject({ lab: true, locked: true, kind: 'workshop' });
    await db.as(mod.id);
    expect((await db.one<{ d: Row[] }>('select public.event_directory() d')).d.find((r) => r.id === labEvent)).toMatchObject({ lab: true, locked: false });
    await db.as(mia.id);
    expect((await db.one<{ d: Row[] }>('select public.event_directory() d')).d.find((r) => r.id === id)).toMatchObject({ myRsvp: 'interested' });
  }));

  it('only the team approves: no self-approval through the table, and a publisher-free edit goes back to review', () => withDb(async (db) => {
    const maker = await person(db, 'Fay Filmmaker', { tier: 'filmmaker' });
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(maker.id);
    const id = (await db.one<{ r: { id: string } }>('select public.create_event($1) r', [input({ title: 'Rooftop Screening', kind: 'Screening' })])).r.id;
    expect(await db.fails("update public.events set approval = 'approved' where id = $1", [id])).toMatch(/Only the team/);
    expect(await db.fails("update public.events set approval_note = 'fine' where id = $1", [id])).toMatch(/Only the team/);
    await db.as(mod.id);
    await db.query('select public.review_event($1, true)', [id]);
    await db.query('select public.save_featured_events($1)', [[id]]);
    // The submitter rewrites it, through the page or straight in the table: it goes back for review.
    await db.as(maker.id);
    expect((await db.one<{ r: { approval: string } }>('select public.save_event($1, $2) r', [id, input({ title: 'Something Else Entirely', kind: 'Screening' })])).r.approval).toBe('pending');
    await db.as(mod.id);
    await db.query('select public.review_event($1, true)', [id]);
    await db.as(maker.id);
    await db.query("update public.events set title = 'Changed Again' where id = $1", [id]);
    await db.asOwner();
    expect(await db.one('select approval from public.events where id = $1', [id])).toEqual({ approval: 'pending' });
    // Declining drops it from Featured; a team edit keeps the approval.
    await db.as(mod.id);
    await db.query("select public.review_event($1, false, 'Not this one')", [id]);
    await db.asOwner();
    expect(await db.rows('select 1 from public.event_features where event_id = $1', [id])).toHaveLength(0);
    await db.as(mod.id);
    await db.query('select public.review_event($1, true)', [id]);
    expect((await db.one<{ r: { approval: string } }>('select public.save_event($1, $2) r', [id, input({ title: 'Team Edit', kind: 'Screening' })])).r.approval).toBe('approved');
  }));

  it('pending events stay out of RSVPs, the counts and the weekly digest', () => withDb(async (db) => {
    const maker = await person(db, 'Fay Filmmaker', { tier: 'filmmaker' });
    const mia = await person(db, 'Mia Member');
    await db.as(maker.id);
    const id = (await db.one<{ r: { id: string } }>('select public.create_event($1) r', [input({ title: 'Secret Pending Meetup', kind: 'Meetup', startsAt: new Date(Date.now() + 3 * 864e5).toISOString() })])).r.id;
    await db.as(null);
    const before = (await db.one<{ s: { events: number } }>('select public.community_stats() s')).s.events;
    await db.asOwner();
    await db.query("update public.events set approval = 'approved' where id = $1", [id]);
    await db.as(null);
    expect((await db.one<{ s: { events: number } }>('select public.community_stats() s')).s.events).toBe(before + 1);
    await db.asOwner();
    await db.query("update public.events set approval = 'pending' where id = $1", [id]);
    await db.as(mia.id);
    expect(await db.fails("insert into public.event_rsvps (event_id, profile_id, status) values ($1, $2, 'going')", [id, mia.id])).toBeTruthy();
    await db.asService();
    await db.query('select public.queue_weekly_digest()');
    await db.asOwner();
    const sent = await db.rows<{ data: { events: { title: string }[] } }>("select data from public.email_outbox where template = 'weekly_digest'");
    expect(sent.flatMap((r) => r.data.events.map((e) => e.title))).not.toContain('Secret Pending Meetup');
  }));

  it('locks Lab events for RSVPs and their description; submissions only into Spaces the member is in', () => withDb(async (db) => {
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const maker = await person(db, 'Fay Filmmaker', { tier: 'filmmaker' });
    const lab = await spaceId(db, 'lab');
    await db.as(mod.id);
    const id = (await db.one<{ r: { id: string } }>('select public.create_event($1) r', [input({ title: 'Lab Night', kind: 'Workshop', spaceId: lab, description: 'Only for the Lab.', startsAt: new Date(Date.now() + 3 * 864e5).toISOString() })])).r.id;
    await db.as(maker.id);
    const row = (await db.one<{ d: (Row & { description: string })[] }>('select public.event_directory() d')).d.find((r) => r.id === id)!;
    expect(row).toMatchObject({ locked: true, description: '' });
    expect(await db.fails("insert into public.event_rsvps (event_id, profile_id, status) values ($1, $2, 'going')", [id, maker.id])).toMatch(/Lab members/);
    expect(await db.fails('select public.create_event($1)', [input({ spaceId: lab })])).toMatch(/Space you belong to/);
  }));

  it('Challenge events hide while Challenges is off; Space moderators get the space host mode', () => withDb(async (db) => {
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const spaceMod = await person(db, 'Sam Spacemod');
    const mia = await person(db, 'Mia Member');
    const space = await makeSpace(db, 'night-shoots', 'public');
    await db.asOwner();
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, spaceMod.id]);
    await db.as(spaceMod.id);
    expect(await db.one<{ m: string }>('select public.my_event_host_mode() m')).toEqual({ m: 'space' });
    await db.as(mod.id);
    const c = (await db.one<{ id: string }>('select public.save_challenge(null, $1) id', [{
      title: 'Night Moves', kind: 'monthly', summary: 'A short shot entirely at night.', brief: 'Night.', rules: 'Short.', prize: '', kickoffLocation: 'The Lounge',
      screeningLocation: '', published: true, kickoffAt: new Date(Date.now() + 864e5).toISOString(), productionStartsAt: new Date(Date.now() + 864e5).toISOString(),
      productionEndsAt: new Date(Date.now() + 5 * 864e5).toISOString(), deadlineAt: new Date(Date.now() + 6 * 864e5).toISOString(), screeningAt: null,
    }])).id;
    await db.asOwner();
    const kickoff = (await db.one<{ k: string }>('select kickoff_event_id k from public.challenges where id = $1', [c])).k;
    await db.as(mia.id);
    expect((await db.one<{ d: Row[] }>('select public.event_directory() d')).d.map((r) => r.id)).toContain(kickoff);
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'challenges'");
    await db.as(mia.id);
    expect((await db.one<{ d: Row[] }>('select public.event_directory() d')).d.map((r) => r.id)).not.toContain(kickoff);
  }));
});
