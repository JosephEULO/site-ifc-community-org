/**
 * Post and event cards in the newsletter (Joey 2026-11-16: "Build both"), file 57. The Super Admin picks up to 6; only
 * what anyone may see can go in (the newsletter also reaches people who aren't members); what a card shows is copied
 * when it's picked; a changed choice needs a new test copy.
 */
import { describe, expect, it } from 'vitest';
import { makeSpace, person, post, withDb, type Db, type Person } from './db';

const draftNamed = async (db: Db, subject: string) => (await db.one<{ s: { issues: { id: string; subject: string }[] } }>('select public.save_newsletter_draft(null, $1, $2) s', [subject, 'Hello.'])).s.issues.find((i) => i.subject === subject)!.id;

const BREVO = 'xkeysib-' + 'a1'.repeat(30) + '-Zz9';

async function newsletterOn(db: Db, admin: Person) {
  await db.as(admin.id);
  await db.query("select public.save_api_key('BREVO_API_KEY', $1)", [BREVO]);
  await db.query("select public.save_api_key('BREVO_SENDER_EMAIL', 'news@example.test')");
  await db.query("select public.save_api_key('BREVO_SENDER_NAME', 'Indie Film Collective')");
  await db.query("update public.community_modules set enabled = true where id = 'newsletter'");
}

async function event(db: Db, title: string, extra: { days?: number; status?: string; approval?: string; spaceId?: string; demo?: boolean; image?: unknown } = {}): Promise<string> {
  await db.asOwner();
  return (await db.one<{ id: string }>(
    `insert into public.events (title, kind, starts_at, location, summary, status, approval, space_id, is_demo, image)
     values ($1, 'workshop', now() + make_interval(days => $2), 'Brooklyn', 'A hands-on afternoon for members.', $3::public.event_status, $4, $5, $6, $7) returning id`,
    [title, extra.days ?? 7, extra.status ?? 'scheduled', extra.approval ?? 'approved', extra.spaceId ?? null, extra.demo ?? false, extra.image ?? null],
  )).id;
}

type Card = { kind: string; id: string; title: string; summary: string | null; by?: string; where?: string; image: string | null; colour: string | null; link: string };

describe('newsletter cards', () => {
  it('offers only public posts and upcoming public events, and copies what each card shows', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const maya = await person(db, 'Maya Rivera');
    await newsletterOn(db, admin);
    const open = await post(db, maya, '**Low Tide** is wrapped\nThree weekends in Ocean City, and I need a colorist.');
    const membersOnly = await post(db, maya, 'Members only news', { visibility: 'members' });
    const hidden = await post(db, maya, 'A hidden post');
    await db.query('update public.posts set hidden_at = now() where id = $1', [hidden]);
    const privateSpace = await makeSpace(db, 'inner-circle', 'private');
    const workshop = await event(db, 'Shoot With What You Got', { image: { from: '#2b4a6f', to: '#111111', alt: 'x', src: 'https://cdn.example.org/events/w.jpg' } });
    const past = await event(db, 'Last month', { days: -30 });
    const cancelled = await event(db, 'Called off', { status: 'cancelled' });
    const secret = await event(db, 'Inner circle night', { spaceId: privateSpace });
    const pending = await event(db, 'Waiting for approval', { approval: 'pending' });
    const demo = await event(db, 'Demo screening', { demo: true });

    await db.as(maya.id);
    expect(await db.fails('select public.newsletter_card_choices()')).toMatch(/Only the Super Admin/);
    await db.as(admin.id);
    const choices = (await db.one<{ c: { posts: Card[]; events: Card[] } }>('select public.newsletter_card_choices() c')).c;
    expect(choices.posts.map((p) => p.id)).toEqual([open]);
    expect(choices.events.map((e) => e.id)).toEqual([workshop]);
    expect(choices.posts[0]).toMatchObject({ kind: 'post', title: 'Low Tide is wrapped', summary: 'Three weekends in Ocean City, and I need a colorist.', by: 'Maya Rivera', link: `/posts/${open}`, image: null });
    expect(choices.events[0]).toMatchObject({ kind: 'event', title: 'Shoot With What You Got', where: 'Brooklyn', image: 'https://cdn.example.org/events/w.jpg', colour: '#2b4a6f', link: `/events/${workshop}` });

    const draft = (await db.one<{ s: { issues: { id: string }[] } }>("select public.save_newsletter_draft(null, 'November', 'Hello.') s")).s.issues[0]!.id;
    for (const bad of [membersOnly, hidden]) {
      expect(await db.fails('select public.set_newsletter_cards($1, $2)', [draft, JSON.stringify([{ kind: 'post', id: bad }])])).toMatch(/Only public posts and upcoming public events/);
    }
    for (const bad of [past, cancelled, secret, pending, demo]) {
      expect(await db.fails('select public.set_newsletter_cards($1, $2)', [draft, JSON.stringify([{ kind: 'event', id: bad }])])).toMatch(/Only public posts and upcoming public events/);
    }
    expect(await db.fails('select public.set_newsletter_cards($1, $2)', [draft, JSON.stringify(Array.from({ length: 7 }, () => ({ kind: 'post', id: open })))])).toMatch(/up to 6/);

    const saved = (await db.one<{ s: { cards: Card[] } }>('select public.set_newsletter_cards($1, $2) s', [draft, JSON.stringify([{ kind: 'event', id: workshop }, { kind: 'post', id: open }, { kind: 'post', id: open }])])).s;
    expect(saved.cards.map((c) => c.id)).toEqual([workshop, open]);
    // Copied when picked: a later edit doesn't change the card.
    await db.asOwner();
    await db.query("update public.posts set body = 'Changed later' where id = $1", [open]);
    await db.as(admin.id);
    expect((await db.one<{ c: Record<string, Card[]> }>('select public.newsletter_admin_cards() c')).c[draft]!.map((c) => c.title)).toEqual(['Shoot With What You Got', 'Low Tide is wrapped']);
    await db.asService();
    expect((await db.one<{ c: Record<string, Card[]> }>('select public.newsletter_issue_cards($1) c', [[draft]])).c[draft]).toHaveLength(2);
    await db.as(admin.id);
    expect(await db.fails('select public.newsletter_issue_cards($1)', [[draft]])).toMatch(/permission denied/);
  }));

  it('needs a new test copy after the cards change, and can\'t change a sent issue', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    await newsletterOn(db, admin);
    const workshop = await event(db, 'Shoot With What You Got');
    await db.as(admin.id);
    const draft = (await db.one<{ s: { issues: { id: string }[] } }>("select public.save_newsletter_draft(null, 'November', 'Hello.') s")).s.issues[0]!.id;
    const deliverTest = async () => {
      await db.as(admin.id);
      await db.query('select public.send_newsletter_test($1)', [draft]);
      await db.asService();
      const rows = (await db.one<{ b: { rows: { id: number; isTest: boolean }[] } }>('select public.newsletter_claim_batch(10) b')).b.rows;
      await db.query("select public.newsletter_mark($1, 'sent', 't')", [rows.find((r) => r.isTest)!.id]);
      await db.asOwner();
      await db.query('delete from public.newsletter_daily');
      await db.as(admin.id);
    };
    await deliverTest();
    await db.query('select public.set_newsletter_cards($1, $2)', [draft, JSON.stringify([{ kind: 'event', id: workshop }])]);
    expect(await db.fails('select public.send_newsletter($1)', [draft])).toMatch(/test copy first/);
    // The same choice again changes nothing, so the new test copy stands.
    await deliverTest();
    await db.query('select public.set_newsletter_cards($1, $2)', [draft, JSON.stringify([{ kind: 'event', id: workshop }])]);
    await db.query('select public.send_newsletter($1)', [draft]);
    expect(await db.fails('select public.set_newsletter_cards($1, $2)', [draft, '[]'])).toMatch(/been sent/);
  }));

  it('leaves out what the site hides: a trashed author or Space, a Space no longer public or with Activity or Events off, a Challenge event while Challenges is off', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const maya = await person(db, 'Maya Rivera');
    const gone = await person(db, 'Gone Member');
    await newsletterOn(db, admin);
    const ok = await post(db, maya, 'Still here');
    const byTrashed = await post(db, gone, 'By someone in the trash');
    const openSpace = await makeSpace(db, 'open-house', 'public');
    const inTrashedSpace = await post(db, maya, 'In a trashed Space', { spaceId: openSpace, visibility: 'public' });
    const eventsOffSpace = await makeSpace(db, 'no-events', 'public');
    const quietSpace = await makeSpace(db, 'quiet-room', 'public');
    const activityOff = await post(db, maya, 'In a Space with Activity off', { spaceId: quietSpace, visibility: 'public' });
    const closedLater = await makeSpace(db, 'closed-later', 'public');
    const inClosedLater = await post(db, maya, 'In a Space made members-only', { spaceId: closedLater, visibility: 'public' });
    const fine = await event(db, 'Open night');
    const inTrashed = await event(db, 'Trashed Space night', { spaceId: openSpace });
    const eventsOff = await event(db, 'Events off night', { spaceId: eventsOffSpace });
    const kickoff = await event(db, 'Challenge kickoff');
    await db.asOwner();
    await db.query('update public.profiles set trashed_at = now() where id = $1', [gone.id]);
    await db.query('update public.spaces set trashed_at = now() where id = $1', [openSpace]);
    await db.query("insert into public.space_modules (space_id, module_id, enabled) values ($1, 'events', false)", [eventsOffSpace]);
    await db.query(`insert into public.challenges (slug, title, kind, summary, kickoff_at, production_starts_at, production_ends_at, deadline_at, kickoff_event_id)
      values ('sprint', 'Sprint', 'weekly', 'A weekly challenge.', now() + interval '7 days', now() + interval '7 days', now() + interval '14 days', now() + interval '15 days', $1)`, [kickoff]);
    await db.query("update public.community_modules set enabled = false where id = 'challenges'");
    await db.query("insert into public.space_modules (space_id, module_id, enabled) values ($1, 'activity', false)", [quietSpace]);
    await db.query("update public.spaces set visibility = 'members' where id = $1", [closedLater]);

    await db.as(admin.id);
    const choices = (await db.one<{ c: { posts: Card[]; events: Card[] } }>('select public.newsletter_card_choices() c')).c;
    expect(choices.posts.map((p) => p.id)).toEqual([ok]);
    expect(choices.events.map((e) => e.id)).toEqual([fine]);
    expect(choices.posts.map((p) => p.id)).not.toContain(byTrashed);
    expect(choices.posts.map((p) => p.id)).not.toContain(inTrashedSpace);
    expect(choices.posts.map((p) => p.id)).not.toContain(activityOff);
    expect(choices.posts.map((p) => p.id)).not.toContain(inClosedLater);
    expect(choices.events.map((e) => e.id)).not.toEqual(expect.arrayContaining([inTrashed, eventsOff, kickoff]));
    // With Challenges on, its kickoff can go in.
    await db.asOwner();
    await db.query("update public.community_modules set enabled = true where id = 'challenges'");
    await db.as(admin.id);
    expect((await db.one<{ c: { events: Card[] } }>('select public.newsletter_card_choices() c')).c.events.map((e) => e.id)).toContain(kickoff);
  }));

  it('checks the cards again before a test copy and the send, and leaves out of later emails a card taken down while sending', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const maya = await person(db, 'Maya Rivera');
    await newsletterOn(db, admin);
    const first = await post(db, maya, 'First news');
    const second = await post(db, maya, 'Second news');
    await db.as(admin.id);
    const issue = await draftNamed(db, 'December');
    await db.query('select public.set_newsletter_cards($1, $2)', [issue, JSON.stringify([{ kind: 'post', id: first }, { kind: 'post', id: second }])]);

    // Taken down after it was picked: the test copy stops with a message to pick again.
    await db.asOwner();
    await db.query('update public.posts set trashed_at = now() where id = $1', [first]);
    await db.as(admin.id);
    expect(await db.fails('select public.send_newsletter_test($1)', [issue])).toMatch(/no longer public\. Pick again/);
    await db.asOwner();
    await db.query('update public.posts set trashed_at = null where id = $1', [first]);

    // A test copy goes out; then the post is edited and the other made members-only before the send.
    await db.as(admin.id);
    await db.query('select public.send_newsletter_test($1)', [issue]);
    await db.asService();
    const testRow = (await db.one<{ b: { rows: { id: number; isTest: boolean }[] } }>('select public.newsletter_claim_batch(10) b')).b.rows.find((r) => r.isTest)!;
    await db.query("select public.newsletter_mark($1, 'sent', 't')", [testRow.id]);
    await db.asOwner();
    await db.query('delete from public.newsletter_daily');
    await db.query("update public.posts set body = 'First news, updated' where id = $1", [first]);
    await db.query("update public.posts set visibility = 'members' where id = $1", [second]);
    await db.as(admin.id);
    expect(await db.fails('select public.send_newsletter($1)', [issue])).toMatch(/no longer public/);
    await db.asOwner();
    await db.query("update public.posts set visibility = 'public' where id = $1", [second]);

    // The send copies the cards afresh, so the edited title goes out, and the test copy still counts.
    await db.as(admin.id);
    await db.query('select public.send_newsletter($1)', [issue]);
    await db.asOwner();
    expect((await db.one<{ cards: Card[] }>('select cards from public.newsletter_issues where id = $1', [issue])).cards.map((c) => c.title)).toEqual(['First news, updated', 'Second news']);

    // Taken down while the emails are going out: the emails still to go leave it out.
    await db.query('update public.posts set hidden_at = now() where id = $1', [second]);
    await db.asService();
    const cards = (await db.one<{ c: Record<string, Card[]> }>('select public.newsletter_issue_cards($1) c', [[issue]])).c[issue]!;
    expect(cards.map((c) => c.id)).toEqual([first]);
  }));
});
