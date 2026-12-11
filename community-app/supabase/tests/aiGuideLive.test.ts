/**
 * Milestone 9b: the AI Community Guide, guide emails and Live.
 * The guide is an AI account with no powers: it can't decide Lab applications, change tiers, roles, settings or modules,
 * hide or trash anything, or read the Lab, private Spaces or anyone's direct messages. Rules (not the AI) choose its work;
 * the database enforces the off switch, each behaviour, the daily caps, the per-member caps, the spend limit and every
 * member's switches, and checks its words (site links only, only the @handles the rules picked) before anything is
 * posted, sent or queued. Live: only the Super Admin, community moderators and a Space's own moderators go live; the
 * link is checked against a fixed list and read only by members with Live's tier who can see the Space; the replay
 * goes into that Space's library; camera Live (Cloudflare Stream Live by default, or Agora) waits until the Super Admin
 * switches it on, stops at the monthly ceiling, keeps its stream details server-side, and plays its replay only to people
 * who can watch the session.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, type Db, goodAnswers, makeSpace, type Person, person, post, spaceId, withDb } from './db';

afterAll(closePool);

const GUIDE = 'a1de0000-0000-4000-8000-000000000001';
const SITE = 'https://community.theindiefilmcollective.org';

async function guideOn(db: Db, extra = '') {
  await db.asOwner();
  await db.query(`update public.guide_settings set guide_on = true${extra ? `, ${extra}` : ''}`);
}

async function job(db: Db, kind: string, key: string, fields: { target?: string; other?: string; space?: string; post?: string; data?: object } = {}): Promise<number> {
  await db.asOwner();
  return Number((await db.one<{ id: string }>(
    'insert into public.guide_jobs (kind, dedupe_key, target_profile_id, other_profile_id, space_id, post_id, data) values ($1, $2, $3, $4, $5, $6, $7) returning id',
    [kind, key, fields.target ?? null, fields.other ?? null, fields.space ?? null, fields.post ?? null, fields.data ?? {}])).id);
}

async function claim(db: Db, n = 5): Promise<{ jobs: { jobId: number; kind: string; mentionHandles: string[]; member: { email?: string } | null }[]; waiting: string | null }> {
  await db.asService();
  return (await db.one<{ r: never }>('select public.guide_claim_jobs($1) r', [n])).r;
}

async function store(db: Db, id: number, body: string, tokens = [0, 0]): Promise<string> {
  await db.asService();
  return (await db.one<{ r: string }>('select public.guide_store_output($1, $2, $3, $4) r', [id, body, tokens[0], tokens[1]])).r;
}

async function status(db: Db, id: number): Promise<string> {
  await db.asOwner();
  return (await db.one<{ status: string }>('select status from public.guide_jobs where id = $1', [id])).status;
}

describe('the guide account', () => {
  it('is an AI account with no role, no Space memberships, out of the directory, and can’t join or moderate a Space', () => withDb(async (db) => {
    await db.asOwner();
    const g = await db.one<{ is_ai: boolean; platform_role: string; n: number }>(
      'select is_ai, platform_role, (select count(*)::int from public.space_members where profile_id = id) n from public.profiles where id = $1', [GUIDE]);
    expect(g).toEqual({ is_ai: true, platform_role: 'member', n: 0 });
    const someone = await person(db, 'Maya Okafor');
    await db.as(someone.id);
    const listed = await db.one<{ m: { id: string }[] }>('select public.find_members() m');
    expect(listed.m.map((x) => x.id)).not.toContain(GUIDE);
    expect(listed.m.map((x) => x.id)).toContain(someone.id);
    await db.asOwner();
    const lounge = await spaceId(db, 'lounge');
    expect(await db.fails('insert into public.space_members (space_id, profile_id) values ($1, $2)', [lounge, GUIDE])).toMatch(/AI accounts don't join or moderate/);
    expect(await db.fails('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [lounge, GUIDE])).toMatch(/AI accounts don't join or moderate/);
    expect(await db.fails("update public.profiles set platform_role = 'moderator' where id = $1", [GUIDE])).toMatch(/ai_accounts_hold_no_platform_role/);
    // Cards carry the AI mark.
    const card = await db.one<{ c: { is_ai: boolean } }>('select private.member_card(p) c from public.profiles p where id = $1', [GUIDE]);
    expect(card.c.is_ai).toBe(true);
  }));

  it('has no powers: no Lab decisions, tiers, settings, modules, hiding or trash', () => withDb(async (db) => {
    const applicant = await person(db, 'Ana Lee');
    await db.as(applicant.id);
    const app = await db.one<{ id: string }>('select (public.submit_lab_application($1)).id', [goodAnswers]);
    const author = await person(db, 'Sam Rivera');
    const p = await post(db, author, 'A post the guide may not hide.');
    await db.as(GUIDE);
    expect(await db.fails("select public.review_lab_application($1, 'approve')", [app.id])).toMatch(/AI accounts can't decide Lab applications/);
    expect(await db.fails("select public.set_member_tier($1, 'studio', null, 'x')", [author.id])).toMatch(/Super Admin/);
    expect(await db.fails('select public.save_guide_settings($1)', [{ guideOn: true }])).toMatch(/Only the Super Admin/);
    expect(await db.fails('select public.save_support_settings($1)', [{ helperOn: true }])).toMatch(/Only the Super Admin/);
    expect(await db.fails('select public.save_live_settings($1)', [{ monthlyMinuteCeiling: 1 }])).toMatch(/Only the Super Admin/);
    expect((await db.query("update public.community_modules set enabled = false where id = 'live'")).rowCount).toBe(0);
    expect((await db.query('update public.posts set hidden_at = now() where id = $1', [p])).rowCount).toBe(0);
    expect(await db.fails("select public.trash_item('post', $1)", [p])).toMatch(/Only the Super Admin/);
    expect(await db.fails('select public.guide_request_note($1, $2)', [author.id, 'Say hello please'])).toMatch(/Only the Super Admin/);
    await db.asOwner();
    expect((await db.one<{ s: string }>('select status::text s from public.lab_applications where id = $1', [app.id])).s).toBe('pending');
  }));

  it('can’t read the Lab, private Spaces or other members’ messages', () => withDb(async (db) => {
    const lab = await spaceId(db, 'lab');
    const secret = await makeSpace(db, 'secret-crew', 'private');
    const a = await person(db, 'Maya Okafor');
    const b = await person(db, 'Sam Rivera');
    await db.asOwner();
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [secret, a.id]);
    await post(db, a, 'Lab only', { spaceId: lab });
    await post(db, a, 'Private crew only', { spaceId: secret });
    await db.query("update public.account_settings set who_can_message = 'everyone' where profile_id = $1", [b.id]);
    await db.as(a.id);
    await db.query('select public.send_direct_message($1, $2)', [b.id, 'Private words between us']);
    await db.as(GUIDE);
    expect(await db.rows('select id from public.posts where space_id in ($1, $2)', [lab, secret])).toEqual([]);
    expect(await db.rows("select id from public.direct_messages where body = 'Private words between us'")).toEqual([]);
    expect(await db.rows('select id from public.spaces where id = $1', [secret])).toEqual([]);
  }));
});

describe('guide settings', () => {
  it('only the Super Admin changes them; the guide never acts in the Lab; changes are audited', () => withDb(async (db) => {
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const admin = await person(db, 'Joey Admin', { role: 'super_admin' });
    await db.as(mod.id);
    expect(await db.fails('select public.save_guide_settings($1)', [{ guideOn: true }])).toMatch(/Only the Super Admin/);
    expect(await db.rows('select * from public.guide_settings')).toEqual([]);
    await db.as(admin.id);
    const lab = await spaceId(db, 'lab');
    await db.as(admin.id);
    expect(await db.fails('select public.save_guide_settings($1)', [{ spaceIds: [lab] }])).toMatch(/never acts in Indie Film Lab/);
    await db.query('select public.save_guide_settings($1)', [{ guideOn: true, name: 'Reel Guide', dailyPostCap: 3, model: 'claude-sonnet-5-5' }]);
    const o = await db.one<{ o: { settings: { guide_on: boolean; daily_post_cap: number; model: string }; guide: { displayName: string } } }>('select public.guide_overview() o');
    expect(o.o.settings).toMatchObject({ guide_on: true, daily_post_cap: 3, model: 'claude-sonnet-5-5' });
    expect(o.o.guide.displayName).toBe('Reel Guide');
    await db.asOwner();
    expect((await db.one<{ n: number }>("select count(*)::int n from public.audit_log where area = 'ai'")).n).toBe(1);
  }));
});

describe('the guide’s work', () => {
  it('waits while switched off, and posts a welcome only after the checks pass', () => withDb(async (db) => {
    const lounge = await spaceId(db, 'lounge');
    const newbie = await person(db, 'Nia Brooks');
    const id = await job(db, 'welcome', 'welcome:t1', { target: newbie.id, space: lounge, data: { mentionIds: [newbie.id] } });
    expect((await claim(db)).waiting).toBe('off');
    await guideOn(db);
    const c = await claim(db);
    expect(c.jobs.map((j) => j.jobId)).toEqual([id]);
    expect(c.jobs[0]!.mentionHandles).toEqual([newbie.handle]);
    // The guide gets first name, handle, roles and the shown city; never an email address.
    expect(JSON.stringify(c.jobs[0])).not.toMatch(/@example\.test/);
    expect(await store(db, id, `Welcome @${newbie.handle}! Say hi in [the Lounge](/spaces/lounge).`, [1000, 200])).toBe('done');
    await db.asOwner();
    const p = await db.one<{ author_id: string; visibility: string; space_id: string }>('select author_id, visibility::text, space_id from public.posts where author_id = $1', [GUIDE]);
    expect(p).toEqual({ author_id: GUIDE, visibility: 'space', space_id: lounge });
    // Members see it; visitors don't.
    await db.as(null);
    expect(await db.rows('select id from public.posts where author_id = $1', [GUIDE])).toEqual([]);
    // Logged, with an estimated cost.
    await db.asOwner();
    expect((await db.rows<{ action: string }>("select action from public.guide_log where feature = 'guide'")).map((r) => r.action)).toEqual(['post']);
    const usage = await db.one<{ cost: string }>("select cost_usd::text cost from public.ai_usage where feature = 'guide'");
    expect(Number(usage.cost)).toBeCloseTo((1000 * 0.10 + 200 * 0.50) / 1e6, 8);
  }));

  it('refuses words with outside links or @mentions the rules didn’t pick', () => withDb(async (db) => {
    const lounge = await spaceId(db, 'lounge');
    const a = await person(db, 'Nia Brooks');
    const other = await person(db, 'Theo Marsh');
    await guideOn(db);
    const j1 = await job(db, 'starter', 's1', { space: lounge });
    const j2 = await job(db, 'starter', 's2', { space: lounge });
    const j3 = await job(db, 'welcome', 'w3', { target: a.id, space: lounge, data: { mentionIds: [a.id] } });
    await claim(db);
    expect(await store(db, j1, 'Big news at [this page](https://evil.example/win)')).toMatch(/^refused: Links may only go/);
    expect(await store(db, j2, `What are you shooting this week? See ${SITE}/events for ideas.`)).toBe('done');
    expect(await store(db, j3, `Welcome @${a.handle} and @${other.handle}!`)).toMatch(/^refused: The words mention someone/);
    expect([await status(db, j1), await status(db, j3)]).toEqual(['refused', 'refused']);
  }));

  it('follows each member’s switches and “Who can tag me”', () => withDb(async (db) => {
    const lounge = await spaceId(db, 'lounge');
    const quiet = await person(db, 'Quinn Hale');
    const shy = await person(db, 'Shy Lee');
    await db.asOwner();
    await db.query('update public.account_settings set guide_mention = false where profile_id = $1', [quiet.id]);
    await db.query("update public.account_settings set who_can_tag = 'nobody' where profile_id = $1", [shy.id]);
    await guideOn(db);
    const a = await job(db, 'welcome', 'wq', { target: quiet.id, space: lounge, data: { mentionIds: [quiet.id] } });
    const b = await job(db, 'welcome', 'ws', { target: shy.id, space: lounge, data: { mentionIds: [shy.id] } });
    expect((await claim(db)).jobs).toEqual([]);
    expect([await status(db, a), await status(db, b)]).toEqual(['skipped', 'skipped']);
    // A job outside the guide's Spaces is skipped too.
    const elsewhere = await makeSpace(db, 'not-guided', 'members');
    const c = await job(db, 'starter', 'elsewhere', { space: elsewhere });
    await claim(db);
    expect(await status(db, c)).toBe('skipped');
  }));

  it('keeps to the daily caps and the monthly spend limit', () => withDb(async (db) => {
    const lounge = await spaceId(db, 'lounge');
    await guideOn(db, 'daily_post_cap = 1');
    const a = await job(db, 'starter', 'cap1', { space: lounge });
    const b = await job(db, 'starter', 'cap2', { space: lounge });
    await claim(db);
    expect(await store(db, a, 'What did you watch this week?')).toBe('done');
    // b was claimed in the same batch, but storing it now meets the cap: back in the queue for tomorrow.
    expect(await store(db, b, 'Who needs a gaffer?')).toBe('waiting: daily_post_cap');
    expect(await status(db, b)).toBe('queued');
    expect((await claim(db)).waiting).toBe('daily_post_cap');
    await db.asOwner();
    await db.query('update public.guide_settings set daily_post_cap = 50, monthly_spend_limit_usd = 0');
    expect((await claim(db)).waiting).toBe('spend_limit');
  }));

  it('introduces two members by message only when both allow it, at most once a week each', () => withDb(async (db) => {
    const a = await person(db, 'Maya Okafor');
    const b = await person(db, 'Sam Rivera');
    const c = await person(db, 'Theo Marsh');
    await db.asOwner();
    await db.query('update public.account_settings set guide_introduce = false where profile_id = $1', [c.id]);
    await guideOn(db);
    const ok = await job(db, 'introduction', 'intro-ab', { target: a.id, other: b.id });
    const no = await job(db, 'introduction', 'intro-ac', { target: a.id, other: c.id });
    const claimed = await claim(db);
    expect(claimed.jobs.map((j) => j.jobId)).toEqual([ok]);
    expect(await status(db, no)).toBe('skipped');
    expect(await store(db, ok, 'Maya, meet Sam: you both direct shorts in Newark.')).toBe('done');
    await db.as(a.id);
    expect((await db.rows<{ sender_id: string }>('select sender_id from public.direct_messages')).map((r) => r.sender_id)).toEqual([GUIDE]);
    await db.as(b.id);
    expect(await db.rows('select id from public.direct_messages where sender_id = $1', [GUIDE])).toHaveLength(1);
    // A second introduction for Maya this week is skipped (one guide message per member a week).
    const again = await job(db, 'introduction', 'intro-ab2', { target: a.id, other: b.id });
    await claim(db);
    expect(await status(db, again)).toBe('skipped');
    // Members still can't message the AI back (milestone 9).
    await db.as(a.id);
    expect(await db.fails('select public.send_direct_message($1, $2)', [GUIDE, 'Thanks!'])).toMatch(/isn't taking messages/);
  }));

  it('queues guide emails under the email switch, 1 a week per member, and one-click unsubscribe turns them off', () => withDb(async (db) => {
    const m = await person(db, 'Nia Brooks');
    const off = await person(db, 'Quinn Hale');
    await db.asOwner();
    await db.query('update public.account_settings set guide_email = false where profile_id = $1', [off.id]);
    await guideOn(db);
    const w = await job(db, 'welcome_email', 'we1', { target: m.id });
    const x = await job(db, 'welcome_email', 'we2', { target: off.id });
    await claim(db);
    expect(await status(db, x)).toBe('skipped');
    expect(await store(db, w, 'Hi Nia, welcome to the Collective. The Lounge is a good first stop.')).toBe('done');
    await db.asOwner();
    const queued = await db.one<{ template: string; status: string }>('select template, status from public.email_outbox where profile_id = $1', [m.id]);
    expect(queued).toEqual({ template: 'guide_welcome', status: 'queued' });
    const second = await job(db, 'checkin_email', 'ck1', { target: m.id });
    await claim(db);
    expect(await status(db, second)).toBe('skipped');
    // Unsubscribe: a fresh link per email; anyone holding it may only turn guide emails off.
    await db.asService();
    const token = (await db.one<{ t: string }>('select public.issue_guide_unsubscribe($1) t', [m.id])).t;
    await db.as(null);
    expect((await db.one<{ ok: boolean }>('select public.unsubscribe_guide_emails($1) ok', ['nope'])).ok).toBe(false);
    expect((await db.one<{ ok: boolean }>('select public.unsubscribe_guide_emails($1) ok', [token])).ok).toBe(true);
    await db.asOwner();
    expect((await db.one<{ e: boolean }>('select guide_email e from public.account_settings where profile_id = $1', [m.id])).e).toBe(false);
    expect((await db.one<{ s: string }>('select status s from public.email_outbox where profile_id = $1', [m.id])).s).toBe('cancelled');
  }));

  it('the Super Admin can ask for a note, which respects the member’s email switch', () => withDb(async (db) => {
    const admin = await person(db, 'Joey Admin', { role: 'super_admin' });
    const m = await person(db, 'Nia Brooks');
    const off = await person(db, 'Quinn Hale');
    await db.asOwner();
    await db.query('update public.account_settings set guide_email = false where profile_id = $1', [off.id]);
    await db.as(admin.id);
    await db.query('select public.guide_request_note($1, $2)', [m.id, 'Thank her for the lighting workshop notes']);
    expect(await db.fails('select public.guide_request_note($1, $2)', [off.id, 'Hello there'])).toMatch(/turned off emails from the guide/);
    expect((await db.rows<{ action: string }>('select action from public.guide_log')).map((r) => r.action)).toEqual(['note_requested']);
  }));

  it('rules queue the work: a welcome for a newcomer, a reply when mentioned, a celebration of a first post', () => withDb(async (db) => {
    const lounge = await spaceId(db, 'lounge');
    await guideOn(db);
    const newbie = await person(db, 'Nia Brooks');
    await db.asOwner();
    await db.query("update public.profiles set created_at = now() - interval '2 hours' where id = $1", [newbie.id]);
    await db.asService();
    expect((await db.one<{ n: number }>('select public.guide_plan_jobs() n')).n).toBeGreaterThan(0);
    await db.asOwner();
    expect(await db.rows('select kind from public.guide_jobs where dedupe_key = $1', [`welcome:${newbie.id}`])).toEqual([{ kind: 'welcome' }]);
    // A first post in a guide Space, mentioning the guide.
    const author = await person(db, 'Theo Marsh');
    await post(db, author, 'Hi @guide, where do I find crew calls?', { spaceId: lounge });
    await db.asOwner();
    expect((await db.rows<{ kind: string }>('select kind from public.guide_jobs where target_profile_id = $1 order by kind', [author.id])).map((r) => r.kind)).toEqual(['milestone', 'reply']);
    // Nothing is planned while the guide is off.
    await db.query('update public.guide_settings set guide_on = false');
    await db.asService();
    expect((await db.one<{ n: number }>('select public.guide_plan_jobs() n')).n).toBe(0);
  }));

  it('logs the support helper’s answers, and deleting an account removes its guide log', () => withDb(async (db) => {
    const m = await person(db, 'Nia Brooks');
    await db.as(m.id);
    const convo = (await db.one<{ c: string }>("select public.start_support_conversation('How do I change my tier?') c")).c;
    await db.asService();
    await db.query("select public.add_helper_message($1, 'Open Settings, Membership.', 100, 20)", [convo]);
    await db.asOwner();
    expect((await db.rows<{ feature: string; action: string }>('select feature, action from public.guide_log where target_profile_id = $1', [m.id])))
      .toEqual([{ feature: 'support', action: 'support_reply' }]);
    await db.as(m.id);
    expect((await db.one<{ l: unknown[] }>('select public.my_guide_log() l')).l).toHaveLength(1);
    await db.query('select public.request_account_deletion($1)', [m.handle]);
    await db.asOwner();
    expect(await db.rows('select id from public.guide_log where target_profile_id = $1', [m.id])).toEqual([]);
  }));
});

describe('Live', () => {
  async function spaceWithMods(db: Db): Promise<{ space: string; host: Person; member: Person; other: string }> {
    const space = await makeSpace(db, `live-${Math.random().toString(36).slice(2, 8)}`, 'members');
    const other = await makeSpace(db, `other-${Math.random().toString(36).slice(2, 8)}`, 'members');
    const host = await person(db, 'Hana Host');
    const member = await person(db, 'Mia Member', { tier: 'storyteller' });
    await db.asOwner();
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3)', [space, host.id, member.id]);
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, host.id]);
    return { space, host, member, other };
  }

  it('only the Super Admin, community moderators and a Space’s own moderators go live', () => withDb(async (db) => {
    const { space, host, member, other } = await spaceWithMods(db);
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    const yt = 'https://youtu.be/aqz-KE-bpKQ';
    await db.as(member.id);
    expect(await db.fails("select public.start_live_session($1, 'link', $2, 'My stream')", [space, yt])).toMatch(/Only the Super Admin, community moderators/);
    await db.as(GUIDE);
    expect(await db.fails("select public.start_live_session($1, 'link', $2, 'AI stream')", [space, yt])).toMatch(/Only the Super Admin/);
    await db.as(host.id);
    expect(await db.fails("select public.start_live_session($1, 'link', $2, 'Not my Space')", [other, yt])).toMatch(/Only the Super Admin/);
    expect(await db.fails("select public.start_live_session($1, 'link', 'https://evil.example/live', 'Bad link')", [space])).toMatch(/Paste a YouTube/);
    const s = (await db.one<{ s: string }>("select public.start_live_session($1, 'link', $2, 'Lighting Q&A') s", [space, yt])).s;
    expect(await db.fails("select public.start_live_session($1, 'link', $2, 'Twice')", [space, yt])).toMatch(/already live/);
    await db.as(mod.id);
    await db.query("select public.start_live_session($1, 'link', 'https://www.twitch.tv/indiefilmco', 'Edit-along')", [other]);
    await db.asOwner();
    expect(await db.one('select kind, provider from public.live_sessions where id = $1', [s])).toEqual({ kind: 'embed', provider: 'youtube' });
    expect(await db.one('select url from public.live_session_links where session_id = $1', [s])).toEqual({ url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' });
  }));

  it('tells Space members under their settings; the link reaches only members with Live’s tier who can see the Space', () => withDb(async (db) => {
    const { space, host, member } = await spaceWithMods(db);
    const free = await person(db, 'Fay Free');
    const quiet = await person(db, 'Quinn Hale', { tier: 'storyteller' });
    await db.asOwner();
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3)', [space, free.id, quiet.id]);
    await db.query('update public.account_settings set notify_live = false where profile_id = $1', [quiet.id]);
    await db.as(host.id);
    const s = (await db.one<{ s: string }>("select public.start_live_session($1, 'link', 'https://zoom.us/j/12345678901?pwd=abc', 'Table read') s", [space])).s;
    await db.asOwner();
    const told = await db.rows<{ profile_id: string; link: string }>("select profile_id, link from public.notifications where kind = 'live_now'");
    expect(told.map((r) => r.profile_id).sort()).toEqual([member.id, free.id].sort());
    expect(told[0]!.link).toBe(`/live/${s}`);
    await db.as(member.id);
    expect(await db.rows('select url from public.live_session_links where session_id = $1', [s])).toEqual([{ url: 'https://zoom.us/j/12345678901?pwd=abc' }]);
    // Below Live's tier: sees that it's on, never the link.
    await db.as(free.id);
    expect(await db.rows('select id from public.live_sessions where id = $1', [s])).toHaveLength(1);
    expect(await db.rows('select url from public.live_session_links where session_id = $1', [s])).toEqual([]);
    expect(await db.fails("select public.post_live_message($1, 'chat', 'hi')", [s])).toMatch(/can't take part/);
    // Visitors can't read Live at all.
    await db.as(null);
    expect(await db.fails('select id from public.live_sessions where id = $1', [s])).toMatch(/permission denied/);
  }));

  it('in a private Space, only its members see the session', () => withDb(async (db) => {
    const space = await makeSpace(db, 'private-live', 'private');
    const host = await person(db, 'Hana Host');
    const outsider = await person(db, 'Otto Out', { tier: 'studio' });
    await db.asOwner();
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [space, host.id]);
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, host.id]);
    await db.as(host.id);
    const s = (await db.one<{ s: string }>("select public.start_live_session($1, 'link', 'https://meet.google.com/abc-defg-hij', 'Crew sync') s", [space])).s;
    await db.as(outsider.id);
    expect(await db.rows('select id from public.live_sessions where id = $1', [s])).toEqual([]);
    expect(await db.rows('select url from public.live_session_links where session_id = $1', [s])).toEqual([]);
  }));

  it('has a chat and questions box; the host marks questions answered; on end the replay goes into the Space’s library', () => withDb(async (db) => {
    const { space, host, member } = await spaceWithMods(db);
    await db.as(host.id);
    const s = (await db.one<{ s: string }>("select public.start_live_session($1, 'link', 'https://vimeo.com/123456789', 'Color grading') s", [space])).s;
    await db.as(member.id);
    const q = (await db.one<{ id: string }>("select public.post_live_message($1, 'question', 'Which LUT do you start from?') id", [s])).id;
    await db.query("select public.post_live_message($1, 'chat', 'Hello from Newark')", [s]);
    expect(await db.fails("select public.moderate_live_message($1, 'answered')", [q])).toMatch(/Only the host or a moderator/);
    await db.as(host.id);
    await db.query("select public.moderate_live_message($1, 'answered')", [q]);
    const res = (await db.one<{ r: string }>('select public.end_live_session($1) r', [s])).r;
    expect(res).toBeTruthy();
    await db.asOwner();
    expect(await db.one('select space_id, category_id from public.resources where id = $1', [res])).toEqual({ space_id: space, category_id: 'live-replays' });
    // The library entry opens the session's page (the replay with its chat and questions); Vimeo keeps the recording.
    expect(await db.one('select link_url from public.resource_versions where resource_id = $1', [res])).toEqual({ link_url: `${SITE}/live/${s}` });
    expect(await db.one('select replay_url from public.live_session_links where session_id = $1', [s])).toEqual({ replay_url: 'https://vimeo.com/123456789' });
    await db.as(member.id);
    expect(await db.fails("select public.post_live_message($1, 'chat', 'late')", [s])).toMatch(/has ended/);
  }));

  it('camera Live waits until it is switched on, follows its host setting and stops at the monthly ceiling', () => withDb(async (db) => {
    const { space, host } = await spaceWithMods(db);
    await db.asOwner();
    expect(await db.one('select camera_provider, camera_on from public.live_settings')).toEqual({ camera_provider: 'cloudflare_stream', camera_on: false });
    await db.as(host.id);
    expect(await db.fails("select public.start_live_session($1, 'camera', null, 'From my camera')", [space])).toMatch(/isn't connected yet/);
    await db.asOwner();
    await db.query("update public.live_settings set camera_on = true, camera_hosts = 'super_admin'");
    await db.as(host.id);
    expect(await db.fails("select public.start_live_session($1, 'camera', null, 'From my camera')", [space])).toMatch(/Only the Super Admin/);
    await db.asOwner();
    await db.query("update public.live_settings set camera_hosts = 'same_as_embedded', monthly_minute_ceiling = 100");
    await db.asService();
    await db.query('select public.add_camera_minutes(100)');
    await db.as(host.id);
    expect(await db.fails("select public.start_live_session($1, 'camera', null, 'From my camera')", [space])).toMatch(/minutes are used up/);
    await db.asOwner();
    await db.query('update public.live_settings set monthly_minute_ceiling = 1000');
    await db.as(host.id);
    const s = (await db.one<{ s: string }>("select public.start_live_session($1, 'camera', null, 'From my camera') s", [space])).s;
    expect((await db.one<{ r: string }>('select public.live_pass_role($1) r', [s])).r).toBe('host');
    await db.asOwner();
    expect(await db.one('select provider from public.live_sessions where id = $1', [s])).toEqual({ provider: 'cloudflare_stream' });
    await db.as(host.id);
    await db.query('select public.end_live_session($1)', [s]);
    await db.asOwner();
    expect((await db.one<{ m: number }>('select minutes m from public.camera_minutes')).m).toBe(101);
    // Replays are kept: nothing deletes them on its own.
    expect((await db.one<{ d: number | null }>('select replay_retention_days d from public.live_settings')).d).toBeNull();
  }));

  it('the Super Admin picks the camera provider (Agora here); nobody else can, and nothing off the list is accepted', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(mod.id);
    expect(await db.fails('select public.save_live_settings($1)', [{ cameraProvider: 'agora', cameraOn: true }])).toMatch(/Only the Super Admin/);
    await db.as(admin.id);
    expect(await db.fails('select public.save_live_settings($1)', [{ cameraProvider: 'mux' }])).toMatch(/camera_provider/);
    await db.query('select public.save_live_settings($1)', [{ cameraProvider: 'agora', cameraOn: true }]);
    const access = await db.one<{ a: { cameraConnected: boolean; cameraProvider: string } }>('select public.live_access() a');
    expect(access.a).toMatchObject({ cameraConnected: true, cameraProvider: 'agora' });
    const { space, host } = await spaceWithMods(db);
    await db.as(host.id);
    const s = (await db.one<{ s: string }>("select public.start_live_session($1, 'camera', null, 'On Agora') s", [space])).s;
    await db.asOwner();
    expect(await db.one('select provider from public.live_sessions where id = $1', [s])).toEqual({ provider: 'agora' });
  }));

  it('keeps the stream details server-side; the replay plays only for people who can watch the session', () => withDb(async (db) => {
    const { space, host, member } = await spaceWithMods(db);
    const free = await person(db, 'Fay Free');
    await db.asOwner();
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [space, free.id]);
    await db.query('update public.live_settings set camera_on = true');
    await db.as(host.id);
    const s = (await db.one<{ s: string }>("select public.start_live_session($1, 'camera', null, 'Camera night') s", [space])).s;
    const input = 'a'.repeat(32);
    const replay = 'b'.repeat(32);
    // Only the server (the live-pass function) writes and reads the provider's details.
    expect(await db.fails('insert into public.live_camera (session_id, input_uid) values ($1, $2)', [s, input])).toMatch(/permission denied/);
    await db.asService();
    await db.query('insert into public.live_camera (session_id, input_uid, replay_uid) values ($1, $2, $3)', [s, input, replay]);
    for (const who of [host.id, member.id, GUIDE]) {
      await db.as(who);
      expect(await db.fails('select input_uid from public.live_camera')).toMatch(/permission denied/);
    }
    // The pass role: the host broadcasts, a member with Live's tier who can see the Space watches, nobody else.
    await db.as(member.id);
    expect((await db.one<{ r: string }>('select public.live_pass_role($1) r', [s])).r).toBe('viewer');
    for (const who of [free.id, GUIDE]) {
      await db.as(who);
      expect((await db.one<{ r: string | null }>('select public.live_pass_role($1) r', [s])).r).toBeNull();
    }
    await db.as(host.id);
    const res = (await db.one<{ r: string }>('select public.end_live_session($1) r', [s])).r;
    await db.asOwner();
    expect(await db.one('select link_url from public.resource_versions where resource_id = $1', [res])).toEqual({ link_url: `${SITE}/live/${s}` });
    expect((await db.one<{ r: string | null }>('select public.live_pass_role($1) r', [s])).r).toBeNull(); // ended
    await db.as(member.id);
    expect((await db.one<{ r: string }>('select public.live_replay($1) r', [s])).r).toBe(replay);
    expect((await db.one<{ p: boolean }>('select public.can_play_video($1) p', [replay])).p).toBe(true);
    for (const who of [free.id, GUIDE]) {
      await db.as(who);
      expect((await db.one<{ r: string | null }>('select public.live_replay($1) r', [s])).r).toBeNull();
      expect((await db.one<{ p: boolean }>('select public.can_play_video($1) p', [replay])).p).toBe(false);
    }
  }));
});
