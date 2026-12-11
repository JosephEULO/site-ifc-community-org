/**
 * Demo Content (Joey, 2026-11-16): sample people, projects, Spaces, events and casting calls from his mockups, behind
 * a module switch. Demo people are AI accounts with no tag that members can message; off hides everything; the stats
 * count demo rows only where count_in_stats is on; the Super Admin's clean-up removes only demo rows.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { person, withDb, type Db } from './db';

const SEED = readFileSync(new URL('../demo/demo-content-seed.sql', import.meta.url), 'utf8')
  .split('\n').filter((l) => l !== 'begin;' && l !== 'commit;').join('\n');

async function seed(db: Db) {
  await db.asOwner();
  await db.query(SEED);
}
async function demo(db: Db, on: boolean) {
  await db.asOwner();
  await db.query("update public.community_modules set enabled = $1 where id = 'demo_content'", [on]);
}
type Card = { id: string; handle: string; is_ai: boolean; is_demo?: boolean };
const demoCards = async (db: Db) => (await db.one<{ c: Card[] }>('select public.find_members() c')).c.filter((c) => c.is_demo);
const ELENA = async (db: Db) => (await db.one<{ id: string }>("select id from public.profiles where is_demo and display_name = 'Elena Rivera'")).id;

describe('demo content', () => {
  it('is off to start: members and visitors see no demo rows, and the seed can run twice', () => withDb(async (db) => {
    await seed(db);
    await seed(db);
    const mia = await person(db, 'Mia Member');
    await db.as(mia.id);
    expect(await demoCards(db)).toHaveLength(0);
    for (const t of ['profiles', 'spaces', 'projects', 'events', 'casting_calls']) {
      expect(await db.rows(`select id from public.${t} where is_demo`)).toHaveLength(0);
    }
    await db.as(null);
    expect(await db.rows('select id from public.spaces where is_demo')).toHaveLength(0);
  }));

  it('shows demo people in the directory while on, with no AI tag, and their Spaces, projects and events', () => withDb(async (db) => {
    await seed(db);
    await demo(db, true);
    const mia = await person(db, 'Mia Member');
    await db.as(mia.id);
    const cards = await demoCards(db);
    expect(cards).toHaveLength(29);
    expect(cards.every((c) => c.is_ai)).toBe(true);
    expect(await db.one("select ai_tag from public.profiles where display_name = 'Marcus Reed'")).toEqual({ ai_tag: false });
    expect(await db.rows('select id from public.spaces where is_demo')).toHaveLength(12);
    expect(await db.rows('select id from public.projects where is_demo')).toHaveLength(9);
    expect(await db.rows('select id from public.events where is_demo')).toHaveLength(7);
    expect(await db.rows('select id from public.casting_calls where is_demo')).toHaveLength(2);
    const page = (await db.one<{ p: { profile: { is_ai: boolean; ai_tag: boolean; is_demo: boolean; bio: string } } }>("select public.profile_page('marcus-reed') p")).p;
    expect(page.profile).toMatchObject({ is_ai: true, ai_tag: false, is_demo: true, bio: expect.stringMatching(/Cinematographer/) });
    await demo(db, false);
    await db.as(mia.id);
    expect(await db.one("select public.profile_page('marcus-reed') p")).toEqual({ p: null });
    // Demo people are members (not moderators) of demo Spaces only.
    await db.asOwner();
    const elena = await ELENA(db);
    expect(await db.fails("insert into public.space_members (space_id, profile_id) select id, $1 from public.spaces where slug = 'lounge'", [elena])).toMatch(/AI accounts/);
  }));

  it('counts demo rows in the stats only where count_in_stats is on (preview and staging, never the live site)', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    await db.as(mia.id);
    type Stats = { members: number; projects: number };
    const before = (await db.one<{ s: Stats }>('select public.community_stats() s')).s;
    await seed(db);
    await demo(db, true);
    await db.as(mia.id);
    expect((await db.one<{ s: Stats }>('select public.community_stats() s')).s).toMatchObject({ members: before.members, projects: before.projects });
    await db.asOwner();
    await db.query('update public.demo_settings set count_in_stats = true');
    await db.as(mia.id);
    expect((await db.one<{ s: Stats }>('select public.community_stats() s')).s).toMatchObject({ members: before.members + 29, projects: before.projects + 9 });
    await demo(db, false);
    await db.as(mia.id);
    expect((await db.one<{ s: Stats }>('select public.community_stats() s')).s).toMatchObject({ members: before.members, projects: before.projects });
  }));

  it('lets members message a demo person while on (even with the guides off); off closes and hides the chat', () => withDb(async (db) => {
    await seed(db);
    const mia = await person(db, 'Mia Member');
    await db.asOwner();
    const elena = await ELENA(db);
    await db.as(mia.id);
    expect((await db.one<{ r: { status: string } }>('select public.guide_chat_send($1, $2) r', [elena, 'Hi'])).r.status).toBe('off');
    await demo(db, true);
    await db.as(mia.id);
    const sent = (await db.one<{ r: { status: string; jobId: number } }>('select public.guide_chat_send($1, $2) r', [elena, 'What are you shooting?'])).r;
    expect(sent.status).toBe('sent');
    expect(await db.rows('select can_reply from public.my_conversations()')).toEqual([{ can_reply: true }]);
    // The reply waits for the AI to be switched on; the job tells the AI it plays a sample profile.
    await db.asService();
    expect((await db.one<{ r: { waiting: string } }>('select public.guide_claim_chat($1, $2) r', [sent.jobId, mia.id])).r.waiting).toBe('off');
    await db.asOwner();
    await db.query('update public.guide_settings set guide_on = true');
    await db.asService();
    const job = (await db.one<{ r: { job: { demo: boolean; guideName: string; instructions: string } } }>('select public.guide_claim_chat($1, $2) r', [sent.jobId, mia.id])).r.job;
    expect(job).toMatchObject({ demo: true, guideName: 'Elena Rivera' });
    expect(job.instructions).toMatch(/AI playing a sample profile/);
    await demo(db, false);
    await db.as(mia.id);
    expect(await db.rows('select * from public.my_conversations()')).toHaveLength(0);
    expect((await db.one<{ r: { status: string } }>('select public.guide_chat_send($1, $2) r', [elena, 'Hello?'])).r.status).toBe('off');
    await db.asOwner();
    expect(await db.one("select bool_or(g.guide_on) running from public.guides g join public.profiles p on p.id = g.profile_id where p.is_demo")).toEqual({ running: false });
  }));

  it('leaves demo people out of Space member counts unless demo counts are on (code check H4)', () => withDb(async (db) => {
    await seed(db);
    await demo(db, true);
    const mia = await person(db, 'Mia Member');
    await db.asOwner();
    const lounge = await db.one<{ id: string }>('select sm.space_id id from public.space_members sm join public.profiles p on p.id = sm.profile_id join public.spaces s on s.id = sm.space_id where p.is_demo group by sm.space_id order by count(*) desc limit 1');
    const demoIn = await db.one<{ n: number }>('select count(*)::int n from public.space_members sm join public.profiles p on p.id = sm.profile_id where p.is_demo and sm.space_id = $1', [lounge.id]);
    const realIn = await db.one<{ n: number }>('select count(*)::int n from public.space_members sm join public.profiles p on p.id = sm.profile_id where not p.is_demo and sm.space_id = $1', [lounge.id]);
    expect(demoIn.n).toBeGreaterThan(0);
    await db.as(mia.id);
    const count = async () => Number((await db.rows<{ space_id: string; members: string }>('select * from public.space_member_counts()')).find((r) => r.space_id === lounge.id)?.members ?? 0);
    expect(await count()).toBe(realIn.n);
    await db.asOwner();
    await db.query('update public.demo_settings set count_in_stats = true where id');
    await db.as(mia.id);
    expect(await count()).toBe(realIn.n + demoIn.n);
  }));

  it('never lets the app mark or unmark a row as demo', () => withDb(async (db) => {
    const mia = await person(db, 'Mia Member');
    const boss = await person(db, 'Sue Admin', { role: 'super_admin' });
    await db.as(mia.id);
    expect(await db.fails('update public.profiles set is_demo = true where id = $1', [mia.id])).toMatch(/can't be changed|permission denied|row-level security/);
    await db.as(boss.id);
    expect(await db.fails("insert into public.spaces (slug, name, visibility, is_demo) values ('fake-demo', 'Fake', 'public', true)")).toMatch(/can't be marked as demo|permission denied/);
  }));

  it('lets only the Super Admin remove demo content, which leaves real members, Spaces and chats alone', () => withDb(async (db) => {
    await seed(db);
    await demo(db, true);
    const mia = await person(db, 'Mia Member');
    const otto = await person(db, 'Otto Other');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const boss = await person(db, 'Sue Admin', { role: 'super_admin' });
    await db.asOwner();
    const elena = await ELENA(db);
    await db.query("update public.account_settings set who_can_message = 'everyone' where profile_id = $1", [otto.id]);
    await db.as(mia.id);
    await db.query('select public.guide_chat_send($1, $2)', [elena, 'Hi Elena']);
    await db.query('select public.send_direct_message($1, $2)', [otto.id, 'Hi Otto']);
    await db.as(mod.id);
    expect(await db.fails('select public.remove_demo_content()')).toMatch(/Only the Super Admin/);
    await db.as(boss.id);
    const gone = (await db.one<{ r: Record<string, number> }>('select public.remove_demo_content() r')).r;
    expect(gone).toMatchObject({ people: 29, projects: 9, spaces: 12, events: 7, castingCalls: 2, challenges: 0 });
    await db.asOwner();
    for (const t of ['profiles', 'spaces', 'projects', 'events', 'casting_calls']) {
      expect(await db.rows(`select id from public.${t} where is_demo`)).toHaveLength(0);
    }
    expect(await db.one("select enabled from public.community_modules where id = 'demo_content'")).toEqual({ enabled: false });
    expect(await db.rows("select id from public.spaces where slug = 'lounge'")).toHaveLength(1);
    await db.as(mia.id);
    const convs = await db.rows<{ member: { id: string } }>('select member from public.my_conversations()');
    expect(convs.map((c) => c.member.id)).toEqual([otto.id]);
  }));

  it('keeps real members\' posts, resources and casting calls that sit inside demo items (code check H2)', () => withDb(async (db) => {
    await seed(db);
    await demo(db, true);
    const mia = await person(db, 'Mia Member');
    const boss = await person(db, 'Sue Admin', { role: 'super_admin' });
    await db.asOwner();
    const space = await db.one<{ id: string }>('select id from public.spaces where is_demo order by slug limit 1');
    const project = await db.one<{ id: string }>('select id from public.projects where is_demo order by title limit 1');
    const event = await db.one<{ id: string }>('select id from public.events where is_demo order by title limit 1');
    const post = await db.one<{ id: string }>("insert into public.posts (author_id, space_id, visibility, body) values ($1, $2, 'space', 'Real words in a demo Space') returning id", [mia.id, space.id]);
    const cat = await db.one<{ id: string } | undefined>('select id from public.discussion_categories where space_id = $1 limit 1', [space.id]).catch(() => undefined);
    const talk = await db.one<{ id: string }>("insert into public.posts (author_id, space_id, visibility, kind, title, body, category_id) values ($1, $2, 'space', 'discussion', 'A real discussion', 'Let us talk about lenses.', $3) returning id", [mia.id, space.id, cat?.id ?? null]);
    await db.query("insert into public.notifications (profile_id, kind, space_id) values ($1, 'mention', $2)", [mia.id, space.id]).catch(() => undefined);
    const call = await db.one<{ id: string }>("insert into public.casting_calls (created_by, project_id, title, role_name, description) values ($1, $2, 'A real call', 'Lead', 'A real casting call on a demo project.') returning id", [mia.id, project.id]);
    await db.query("insert into public.event_rsvps (event_id, profile_id, status) values ($1, $2, 'going')", [event.id, mia.id]);
    await db.as(boss.id);
    const r = (await db.one<{ r: Record<string, number> }>('select public.remove_demo_content() r')).r;
    expect(r).toMatchObject({ keptPosts: 2, removedRsvps: 1 });
    await db.asOwner();
    expect(await db.one('select space_id, visibility::text from public.posts where id = $1', [post.id])).toEqual({ space_id: null, visibility: 'members' });
    expect(await db.one('select space_id, kind from public.posts where id = $1', [talk.id])).toEqual({ space_id: null, kind: 'post' });
    expect(r.keptCastingCalls).toBe(1);
    expect(await db.one('select project_id from public.casting_calls where id = $1', [call.id])).toEqual({ project_id: null });
    const log = await db.one<{ detail: string }>("select detail from public.audit_log where summary = 'Removed demo content' order by at desc limit 1");
    expect(log.detail).toMatch(/Kept real members' 2 posts, 0 resources, 1 casting calls/);
  }));
});
