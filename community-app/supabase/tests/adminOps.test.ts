/**
 * Milestone 7, admin and operations. The 30-day trash hides things for everyone at once and puts them back; the
 * audit log keeps before and after; members added by email invite get a 7-day link and nothing Lab related; the
 * data upkeep removes only what it should; site health is the Super Admin's alone; and the support chat keeps each
 * member's conversations private, steps the helper back when staff reply, and gives the helper no powers.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, type Db, makeSpace, type Person, person, post, spaceId, withDb } from './db';

afterAll(closePool);

async function admin(db: Db) {
  return person(db, 'Joey Admin', { role: 'super_admin' });
}

async function seesPost(db: Db, who: Person | null, postId: string): Promise<boolean> {
  await db.as(who?.id ?? null);
  return (await db.rows('select id from public.posts where id = $1', [postId])).length === 1;
}

async function trash(db: Db, by: Person, kind: string, id: string): Promise<string> {
  await db.as(by.id);
  return (await db.one<{ t: string }>('select public.trash_item($1, $2) t', [kind, id])).t;
}

async function makeEvent(db: Db, by: Person, spaceIdValue: string | null = null): Promise<string> {
  await db.as(by.id);
  return (await db.one<{ id: string }>(
    "insert into public.events (title, kind, starts_at, location, space_id, summary) values ('Table read night', 'workshop', now() + interval '3 days', 'Brooklyn', $1, 'A friendly table read for new scripts.') returning id",
    [spaceIdValue],
  )).id;
}

describe('the trash', () => {
  it('hides a post and its comments for everyone, and restoring brings them back', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const ana = await person(db, 'Ana Writer');
      const ben = await person(db, 'Ben Reader');
      const p = await post(db, ana, 'My first short is finished!');
      await db.as(ben.id);
      await db.query('insert into public.comments (post_id, author_id, body) values ($1, $2, $3)', [p, ben.id, 'Congratulations!']);

      const entry = await trash(db, joey, 'post', p);
      for (const who of [null, ana, ben, joey]) expect(await seesPost(db, who, p)).toBe(false);
      await db.as(ben.id);
      expect(await db.rows('select id from public.comments where post_id = $1', [p])).toHaveLength(0);
      // Nothing in the trash can be edited from the app.
      await db.as(ana.id);
      expect((await db.query('update public.posts set body = $2 where id = $1', [p, 'changed'])).rowCount).toBe(0);
      // The Super Admin sees it in the trash, with what it was.
      await db.as(joey.id);
      const listed = await db.one<{ label: string; snapshot: { body: string } }>('select label, snapshot from public.trash_items where id = $1', [entry]);
      expect(listed.label).toContain('Post by Ana Writer');
      expect(listed.snapshot.body).toBe('My first short is finished!');

      await db.query('select public.restore_item($1)', [entry]);
      for (const who of [null, ana, ben]) expect(await seesPost(db, who, p)).toBe(true);
      await db.as(ben.id);
      expect(await db.rows('select id from public.comments where post_id = $1', [p])).toHaveLength(1);
      await db.as(joey.id);
      expect(await db.fails('select public.restore_item($1)', [entry])).toMatch(/isn't in the trash/);
    });
  });

  it('only the Super Admin can trash, and never Indie Film Lab, The Lounge or a super-admin', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const mod = await person(db, 'Mo Moderator', { role: 'moderator' });
      const ana = await person(db, 'Ana Writer');
      const p = await post(db, ana, 'Hello');
      await db.as(mod.id);
      expect(await db.fails("select public.trash_item('post', $1)", [p])).toMatch(/Only the Super Admin/);
      await db.as(ana.id);
      expect(await db.fails("select public.trash_item('post', $1)", [p])).toMatch(/Only the Super Admin/);
      const lab = await spaceId(db, 'lab');
      const lounge = await spaceId(db, 'lounge');
      await db.as(joey.id);
      expect(await db.fails("select public.trash_item('space', $1)", [lab])).toMatch(/can't be moved to the trash/);
      expect(await db.fails("select public.trash_item('space', $1)", [lounge])).toMatch(/can't be moved to the trash/);
      expect(await db.fails("select public.trash_item('member', $1)", [joey.id])).toMatch(/your own account/);
      const other = await person(db, 'Second Admin', { role: 'super_admin' });
      await db.as(joey.id);
      expect(await db.fails("select public.trash_item('member', $1)", [other.id])).toMatch(/super-admin account/);
      await db.as(joey.id);
      expect(await db.fails("select public.trash_item('post', gen_random_uuid())")).toMatch(/Not found/);
    });
  });

  it('a trashed Space hides its posts (even public ones), events and joining', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const ana = await person(db, 'Ana Writer');
      const ben = await person(db, 'Ben Reader');
      const s = await makeSpace(db, 'screenwriters', 'public');
      await db.asOwner();
      await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [s, ana.id]);
      const p = await post(db, ana, 'Public post in a Space', { spaceId: s, visibility: 'public' });
      const e = await makeEvent(db, joey, s);
      await trash(db, joey, 'space', s);
      expect(await seesPost(db, ana, p)).toBe(false);
      expect(await seesPost(db, null, p)).toBe(false);
      await db.as(ben.id);
      expect(await db.rows('select id from public.spaces where id = $1', [s])).toHaveLength(0);
      expect(await db.rows('select id from public.events where id = $1', [e])).toHaveLength(0);
      expect(await db.fails('insert into public.space_members (space_id, profile_id) values ($1, $2)', [s, ben.id])).toMatch(/row-level security/);
      await db.as(ana.id);
      expect(await db.fails("insert into public.posts (author_id, space_id, visibility, body) values ($1, $2, 'space', 'x')", [ana.id, s])).toMatch(/row-level security/);
    });
  });

  it('a trashed member disappears from lists, mentions and their profile page, and can\'t post', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const ana = await person(db, 'Ana Writer');
      const ben = await person(db, 'Ben Reader');
      const p = await post(db, ana, 'Before the trash');
      await trash(db, joey, 'member', ana.id);
      await db.as(ben.id);
      expect(await db.rows('select id from public.profiles where id = $1', [ana.id])).toHaveLength(0);
      expect(((await db.one<{ m: { id: string }[] }>('select public.find_members() m')).m).map((m) => m.id)).not.toContain(ana.id);
      expect((await db.one<{ m: { id: string }[] }>("select public.mention_suggestions('ana') m")).m).toHaveLength(0);
      expect((await db.one<{ p: unknown }>('select public.profile_page($1) p', [ana.handle])).p).toBeNull();
      expect(await seesPost(db, ben, p)).toBe(false);
      // They can still read their own profile (so the app can explain), but can't post or react.
      await db.as(ana.id);
      expect(await db.rows('select id from public.profiles where id = $1', [ana.id])).toHaveLength(1);
      expect(await db.fails("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'hi')", [ana.id])).toMatch(/deleted|row-level/);
      expect(await db.fails('select public.start_support_conversation($1)', ['Why can\'t I post?'])).toMatch(/deleted/);
    });
  });

  it('removes things for good after 30 days, or at once with "Delete for good"', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const ana = await person(db, 'Ana Writer');
      const p1 = await post(db, ana, 'Old post');
      const p2 = await post(db, ana, 'Another post');
      const e1 = await trash(db, joey, 'post', p1);
      const e2 = await trash(db, joey, 'post', p2);
      await db.asOwner();
      await db.query("update public.trash_items set purge_after = now() - interval '1 minute' where id = $1", [e1]);
      await db.asService();
      const removed = await db.one<{ r: { trash: number } }>('select public.run_retention() r');
      expect(removed.r.trash).toBe(1);
      await db.asOwner();
      expect(await db.rows('select id from public.posts where id = $1', [p1])).toHaveLength(0);
      expect(await db.rows('select id from public.posts where id = $1', [p2])).toHaveLength(1);
      await db.as(ana.id);
      expect(await db.fails('select public.purge_item($1)', [e2])).toMatch(/Only the Super Admin/);
      await db.as(joey.id);
      await db.query('select public.purge_item($1)', [e2]);
      await db.asOwner();
      expect(await db.rows('select id from public.posts where id = $1', [p2])).toHaveLength(0);
    });
  });

  it('a member removed for good is wiped like a deleted account', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const ana = await person(db, 'Ana Writer');
      await post(db, ana, 'Mine');
      const e = await trash(db, joey, 'member', ana.id);
      await db.as(joey.id);
      await db.query('select public.purge_item($1)', [e]);
      await db.asOwner();
      const row = await db.one<{ display_name: string; deleted_at: string | null; trashed_at: string | null }>(
        'select display_name, deleted_at, trashed_at from public.profiles where id = $1', [ana.id]);
      expect(row).toMatchObject({ display_name: 'Deleted member', trashed_at: null });
      expect(row.deleted_at).not.toBeNull();
      expect(await db.rows('select id from public.posts where author_id = $1', [ana.id])).toHaveLength(0);
    });
  });
});

describe('before and after in the audit log', () => {
  it('keeps the old and new values of an edit', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const e = await makeEvent(db, joey);
      await db.as(joey.id);
      await db.query("update public.events set title = 'Table read and pizza' where id = $1", [e]);
      await db.asOwner();
      const line = await db.one<{ target_kind: string; target_id: string; before: Record<string, unknown>; after: Record<string, unknown> }>(
        "select target_kind, target_id, before, after from public.audit_log where target_id = $1 and summary like 'Edited%' order by id desc limit 1", [e]);
      expect(line).toMatchObject({ target_kind: 'event', target_id: e, before: { title: 'Table read night' }, after: { title: 'Table read and pizza' } });
      expect(line.after).not.toHaveProperty('updated_at');
    });
  });

  it('records the trash and restore with what the item was', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const ana = await person(db, 'Ana Writer');
      const p = await post(db, ana, 'Logged post');
      const e = await trash(db, joey, 'post', p);
      await db.as(joey.id);
      await db.query('select public.restore_item($1)', [e]);
      await db.asOwner();
      const lines = await db.rows<{ summary: string; before: { body?: string } | null; actor_id: string }>(
        "select summary, before, actor_id from public.audit_log where area = 'trash' and target_id = $1 order by id", [p]);
      expect(lines.map((l) => l.summary)).toEqual([expect.stringMatching(/^Moved to the trash: Post by Ana/), expect.stringMatching(/^Restored from the trash/)]);
      expect(lines[0]!.before?.body).toBe('Logged post');
      expect(lines[0]!.actor_id).toBe(joey.id);
    });
  });
});

async function invite(db: Db, joey: Person, opts: { name?: string; handle?: string; roles?: string[]; tier?: string; spaces?: string[] } = {}): Promise<string> {
  await db.asOwner();
  const user = await db.one<{ id: string }>(
    'insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), $1, $2) returning id',
    [`new.${Math.random().toString(36).slice(2, 10)}@example.test`, { display_name: opts.name ?? 'Nia Newcomer' }]);
  await db.asService();
  await db.query('select public.prepare_invited_member($1, $2, $3, $4, $5, $6, $7, $8)', [
    user.id, joey.id, opts.name ?? 'Nia Newcomer', opts.handle ?? '', 'Newark, NJ', opts.roles ?? ['actor'], opts.tier ?? 'community', opts.spaces ?? []]);
  return user.id;
}

describe('adding members by email invite', () => {
  it('checks the form first: roles on offer, and never Indie Film Lab', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const ana = await person(db, 'Ana Writer');
      const lab = await spaceId(db, 'lab');
      await db.as(ana.id);
      expect(await db.fails("select public.check_new_member('Nia', '', array['actor'], 'community', '{}')")).toMatch(/Only the Super Admin/);
      await db.as(joey.id);
      const bad = await db.one<{ r: { ok: boolean; problems: string[] } }>("select public.check_new_member('', 'x', array['nope'], 'community', array[$1]::uuid[]) r", [lab]);
      expect(bad.r.ok).toBe(false);
      expect(bad.r.problems.join(' ')).toMatch(/Add their name.*handle is 3 to 30.*isn't on offer.*Indie Film Lab can't be chosen/);
      const good = await db.one<{ r: { ok: boolean } }>("select public.check_new_member('Nia Newcomer', '', array['actor'], 'talent', '{}') r");
      expect(good.r.ok).toBe(true);
    });
  });

  it('fills in the profile, roles, tier and Spaces, queues the email, and keeps the address out of the log', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const s = await makeSpace(db, 'actors-room', 'private');
      const id = await invite(db, joey, { handle: 'nianew', roles: ['actor', 'director'], tier: 'talent', spaces: [s] });
      await db.asOwner();
      const p = await db.one<{ handle: string; display_name: string; location: string }>('select handle::text, display_name, location from public.profiles where id = $1', [id]);
      expect(p).toEqual({ handle: 'nianew', display_name: 'Nia Newcomer', location: 'Newark, NJ' });
      expect((await db.rows<{ role_id: string }>('select role_id from public.profile_roles where profile_id = $1 order by rank', [id])).map((r) => r.role_id)).toEqual(['actor', 'director']);
      expect((await db.one<{ t: string }>('select private.effective_tier($1)::text t', [id])).t).toBe('talent');
      expect(await db.rows('select 1 from public.space_members where space_id = $1 and profile_id = $2', [s, id])).toHaveLength(1);
      expect(await db.rows("select 1 from public.email_outbox where template = 'member_invite' and profile_id = $1 and status = 'queued'", [id])).toHaveLength(1);
      const log = await db.rows<{ t: string }>("select summary || coalesce(after::text, '') t from public.audit_log where target_id = $1", [id]);
      expect(log.map((l) => l.t).join(' ')).not.toContain('@example.test');
      expect(log.map((l) => l.t).join(' ')).toContain('Added Nia Newcomer');
    });
  });

  it('refuses Indie Film Lab, even from the server', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const lab = await spaceId(db, 'lab');
      await db.asOwner();
      const user = await db.one<{ id: string }>("insert into auth.users (id, email) values (gen_random_uuid(), 'lab.try@example.test') returning id");
      await db.asService();
      expect(await db.fails("select public.prepare_invited_member($1, $2, 'Lab Try', '', '', array['actor'], 'community', array[$3]::uuid[])", [user.id, joey.id, lab]))
        .toMatch(/Indie Film Lab can't be chosen/);
      await db.asOwner();
      expect(await db.rows('select 1 from public.space_members where space_id = $1 and profile_id = $2', [lab, user.id])).toHaveLength(0);
    });
  });

  it('only a super-admin can be the inviter, and browsers can\'t call the server step', async () => {
    await withDb(async (db) => {
      const ana = await person(db, 'Ana Writer');
      await db.asOwner();
      const user = await db.one<{ id: string }>("insert into auth.users (id, email) values (gen_random_uuid(), 'x@example.test') returning id");
      await db.asService();
      expect(await db.fails("select public.prepare_invited_member($1, $2, 'X', '', '', array['actor'], 'community', '{}')", [user.id, ana.id])).toMatch(/Only the Super Admin/);
      await db.as(ana.id);
      expect(await db.fails("select public.prepare_invited_member($1, $2, 'X', '', '', array['actor'], 'community', '{}')", [user.id, ana.id])).toMatch(/permission denied/);
      expect(await db.fails('select public.issue_member_invite_token($1)', [user.id])).toMatch(/permission denied/);
    });
  });

  it('the link works once, for 7 days; sending again replaces it; cancelling stops it and trashes the profile', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const id = await invite(db, joey);
      await db.asService();
      const code = (await db.one<{ c: string }>('select public.issue_member_invite_token($1) c', [id])).c;
      expect(code.length).toBeGreaterThan(40);
      await db.asOwner();
      expect((await db.one<{ h: string | null }>('select token_hash h from public.member_invites where profile_id = $1', [id])).h).not.toBe(code);
      // Expired.
      await db.query("update public.member_invites set expires_at = now() - interval '1 minute' where profile_id = $1", [id]);
      await db.asService();
      expect(await db.fails('select public.redeem_member_invite($1)', [code])).toMatch(/expired/);
      // A new code from sending again works, the old one doesn't.
      const fresh = (await db.one<{ c: string }>('select public.issue_member_invite_token($1) c', [id])).c;
      expect(await db.fails('select public.redeem_member_invite($1)', [code])).toMatch(/isn't valid/);
      expect((await db.one<{ m: string }>('select public.redeem_member_invite($1) m', [fresh])).m).toBe(id);
      expect(await db.fails('select public.redeem_member_invite($1)', [fresh])).toMatch(/isn't valid|already used/);
      await db.as(joey.id);
      expect(await db.fails('select public.resend_member_invite($1)', [id])).toMatch(/no invite waiting/);

      const id2 = await invite(db, joey, { name: 'Omar Other' });
      await db.as(joey.id);
      await db.query('select public.resend_member_invite($1)', [id2]);
      await db.asOwner();
      expect((await db.rows<{ status: string }>("select status from public.email_outbox where template = 'member_invite' and profile_id = $1 order by id", [id2])).map((r) => r.status))
        .toEqual(['cancelled', 'queued']);
      await db.as(joey.id);
      await db.query('select public.cancel_member_invite($1)', [id2]);
      await db.asService();
      expect(await db.one('select public.issue_member_invite_token($1) c', [id2])).toEqual({ c: null });
      await db.asOwner();
      expect((await db.one<{ t: string | null }>('select trashed_at t from public.profiles where id = $1', [id2])).t).not.toBeNull();
    });
  });
});

describe('data retention', () => {
  it('removes old notifications and sent emails, keeps recent ones, and only the Super Admin changes the rules', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const ana = await person(db, 'Ana Writer');
      const ben = await person(db, 'Ben Reader');
      const p = await post(db, ana, 'Note this');
      await db.asOwner();
      await db.query("insert into public.notifications (profile_id, actor_id, kind, post_id, read_at, created_at) values ($1, $2, 'reply', $3, now(), now() - interval '100 days'), ($1, $2, 'reply', $3, now(), now() - interval '10 days')",
        [ana.id, ben.id, p]);
      await db.as(ana.id);
      expect(await db.fails('select public.run_retention()')).toMatch(/Only the Super Admin/);
      expect(await db.fails("select public.save_retention_settings('{\"emailsDays\": 30}')")).toMatch(/Only the Super Admin/);
      await db.as(joey.id);
      expect(await db.fails("select public.save_retention_settings('{\"emailsDays\": 1}')")).toMatch(/outside what's allowed/);
      await db.query("select public.save_retention_settings('{\"notificationsReadDays\": 60}')");
      const r = await db.one<{ r: { notificationsRead: number } }>('select public.run_retention() r');
      expect(r.r.notificationsRead).toBe(1);
      await db.asOwner();
      expect(await db.rows('select 1 from public.notifications where profile_id = $1', [ana.id])).toHaveLength(1);
      expect(await db.rows("select 1 from public.audit_log where summary = 'Ran the data upkeep by hand'")).toHaveLength(1);
    });
  });
});

describe('site health', () => {
  it('anyone can report an error, repeats count up, and only the Super Admin reads them', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const ana = await person(db, 'Ana Writer');
      await db.as(null);
      await db.query("select public.report_client_error('TypeError: x is undefined', 'at foo', '/spaces/screenwriters?tab=about', 'Firefox', '1.0')");
      await db.as(ana.id);
      await db.query("select public.report_client_error('TypeError: x is undefined', null, '/spaces/screenwriters', 'Safari')");
      expect(await db.rows('select * from public.client_errors')).toHaveLength(0);
      expect(await db.fails('select public.site_health()')).toMatch(/Only the Super Admin/);
      await db.as(joey.id);
      const h = await db.one<{ h: { errors24h: number; recentErrors: { page: string; times: number }[]; alerts: string[] } }>('select public.site_health() h');
      expect(h.h.errors24h).toBe(2);
      expect(h.h.recentErrors[0]).toMatchObject({ page: '/spaces/screenwriters', times: 2 });
      expect(h.h.alerts.join(' ')).toMatch(/No nightly backup/);
    });
  });

  it('the upkeep emails the Super Admin about problems, at most once a day', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      await db.asService();
      const first = await db.one<{ r: { queued: boolean; alerts: string[] } }>('select public.queue_health_alert() r');
      expect(first.r.queued).toBe(true);
      const again = await db.one<{ r: { queued: boolean } }>('select public.queue_health_alert() r');
      expect(again.r.queued).toBe(false);
      await db.asOwner();
      expect(await db.rows("select 1 from public.email_outbox where template = 'health_alert' and profile_id = $1", [joey.id])).toHaveLength(1);
      await db.asService();
      await db.query('select public.record_backup(true)');
    });
  });
});

describe('support chat and bug reports', () => {
  it('keeps each member\'s chat private from other members and Space moderators; the support team sees all', async () => {
    await withDb(async (db) => {
      await admin(db);
      const ana = await person(db, 'Ana Writer');
      const ben = await person(db, 'Ben Reader');
      const mod = await person(db, 'Mo Moderator', { role: 'moderator' });
      const host = await person(db, 'Hana Host');
      const s = await makeSpace(db, 'hosts', 'public');
      await db.asOwner();
      await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [s, host.id]);
      await db.as(ana.id);
      const c = (await db.one<{ c: string }>("select public.start_support_conversation('How do I change my tier?') c")).c;
      for (const who of [ben, host]) {
        await db.as(who.id);
        expect(await db.rows('select id from public.support_conversations where id = $1', [c])).toHaveLength(0);
        expect(await db.rows('select id from public.support_messages where conversation_id = $1', [c])).toHaveLength(0);
        expect(await db.fails("select public.send_support_message($1, 'hi')", [c])).toMatch(/not found/);
      }
      await db.as(mod.id);
      expect(await db.rows('select id from public.support_messages where conversation_id = $1', [c])).toHaveLength(1);
      await db.as(null);
      expect(await db.fails("select public.start_support_conversation('hi')")).toMatch(/permission denied|Sign in/);
    });
  });

  it('the helper answers only when it\'s on, steps back once staff reply, and can be handed back', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const ana = await person(db, 'Ana Writer');
      const mod = await person(db, 'Mo Moderator', { role: 'moderator' });
      await db.as(ana.id);
      const c = (await db.one<{ c: string }>("select public.start_support_conversation('How do I change my tier?') c")).c;
      await db.asService();
      expect((await db.one<{ x: { allowed: boolean; reason: string } }>('select public.support_helper_context($1) x', [c])).x).toMatchObject({ allowed: false, reason: 'off' });
      await db.as(joey.id);
      await db.query(`select public.save_support_settings('{"helperOn": true, "helpText": "Change your tier in Settings, Membership."}')`);
      await db.asService();
      const ctx = (await db.one<{ x: { allowed: boolean; helpText: string; firstName: string; messages: { kind: string }[] } }>('select public.support_helper_context($1) x', [c])).x;
      expect(ctx).toMatchObject({ allowed: true, helpText: 'Change your tier in Settings, Membership.', firstName: 'Ana' });
      expect(JSON.stringify(ctx)).not.toContain('@example.test');
      await db.query("select public.add_helper_message($1, 'Open Settings, then Membership.', 120, 30)", [c]);
      expect((await db.one<{ x: { reason: string } }>('select public.support_helper_context($1) x', [c])).x.reason).toBe('nothing_new');

      await db.as(ana.id);
      expect((await db.one<{ r: { helperMayReply: boolean } }>("select public.send_support_message($1, 'Thanks, and refunds?') r", [c])).r.helperMayReply).toBe(true);
      await db.as(mod.id);
      await db.query("select public.send_support_message($1, 'I can help with refunds.')", [c]);
      await db.as(ana.id);
      expect((await db.one<{ r: { helperMayReply: boolean } }>("select public.send_support_message($1, 'Great') r", [c])).r.helperMayReply).toBe(false);
      await db.asService();
      expect((await db.one<{ x: { reason: string } }>('select public.support_helper_context($1) x', [c])).x.reason).toBe('paused');
      await db.as(ana.id);
      expect(await db.fails('select public.hand_back_to_helper($1)', [c])).toMatch(/support team/);
      await db.as(mod.id);
      await db.query('select public.hand_back_to_helper($1)', [c]);
      await db.asService();
      expect((await db.one<{ x: { allowed: boolean } }>('select public.support_helper_context($1) x', [c])).x.allowed).toBe(true);
      await db.asOwner();
      expect((await db.one<{ calls: number; input_tokens: string }>("select calls, input_tokens from public.ai_usage where feature = 'support'")).calls).toBe(1);
    });
  });

  it('asking for a person pauses the helper and emails the support team once', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const mod = await person(db, 'Mo Moderator', { role: 'moderator' });
      const ana = await person(db, 'Ana Writer');
      await db.as(ana.id);
      const c = (await db.one<{ c: string }>("select public.start_support_conversation('Something is wrong with my bill') c")).c;
      await db.query('select public.ask_for_person($1)', [c]);
      await db.query('select public.ask_for_person($1)', [c]);
      await db.asOwner();
      const sent = await db.rows<{ profile_id: string }>("select profile_id from public.email_outbox where template = 'support_person'");
      expect(sent.map((r) => r.profile_id).sort()).toEqual([joey.id, mod.id].sort());
      expect((await db.one<{ helper_paused: boolean }>('select helper_paused from public.support_conversations where id = $1', [c])).helper_paused).toBe(true);
    });
  });

  it('files bug reports from the form or by the helper, emails the team, and only the team changes their status', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const ana = await person(db, 'Ana Writer');
      const ben = await person(db, 'Ben Reader');
      await db.as(ana.id);
      const b1 = (await db.one<{ b: string }>("select public.file_bug_report('The save button does nothing', 'Settings', 'iPhone, Safari', 'Tap Save') b")).b;
      const c = (await db.one<{ c: string }>("select public.start_support_conversation('The feed is blank') c")).c;
      expect(await db.fails("select public.file_bug_report('x', '', '', '', $1, 'bug/00000000-0000-0000-0000-000000000000/00000000-0000-0000-0000-000000000000.webp')", [null]))
        .toMatch(/isn't yours/);
      await db.asService();
      const b2 = (await db.one<{ b: string }>("select public.file_bug_report('The feed is blank', 'Home', 'Android, Chrome', 'Open the app', $1) b", [c])).b;
      await db.asOwner();
      const r2 = await db.one<{ reporter_id: string; filed_by_helper: boolean }>('select reporter_id, filed_by_helper from public.bug_reports where id = $1', [b2]);
      expect(r2).toEqual({ reporter_id: ana.id, filed_by_helper: true });
      expect(await db.rows("select 1 from public.email_outbox where template = 'bug_report' and profile_id = $1", [joey.id])).toHaveLength(2);
      await db.as(ben.id);
      expect(await db.rows('select id from public.bug_reports')).toHaveLength(0);
      expect(await db.fails("select public.set_bug_report_status($1, 'fixed')", [b1])).toMatch(/support team/);
      await db.as(joey.id);
      await db.query("select public.set_bug_report_status($1, 'fixed', 'Fixed in the next release')", [b1]);
      await db.as(ana.id);
      expect((await db.one<{ status: string; staff_note: string }>('select status, staff_note from public.bug_reports where id = $1', [b1])))
        .toEqual({ status: 'fixed', staff_note: 'Fixed in the next release' });
    });
  });

  it('the helper has no powers: no Lab decisions, no settings, no trash', async () => {
    await withDb(async (db) => {
      await admin(db);
      const helper = await person(db, 'Support Helper');
      await db.asOwner();
      await db.query('update public.profiles set is_ai = true where id = $1', [helper.id]);
      const ana = await person(db, 'Ana Writer');
      const p = await post(db, ana, 'x');
      await db.as(helper.id);
      expect(await db.fails("select public.trash_item('post', $1)", [p])).toMatch(/Only the Super Admin/);
      expect(await db.fails(`select public.save_support_settings('{"helperOn": false}')`)).toMatch(/Only the Super Admin/);
      expect(await db.fails('select public.site_health()')).toMatch(/Only the Super Admin/);
      expect(await db.fails('select public.run_retention()')).toMatch(/Only the Super Admin/);
    });
  });
});

describe('the admin screens on the real backend (the writes supabaseAdmin.ts makes)', () => {
  it('the Super Admin switches modules, changes a Space and its moderators, and the log keeps before and after', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const sam = await person(db, 'Sam Mod');
      const space = await makeSpace(db, 'writers-room', 'members');
      await db.as(joey.id);
      expect((await db.query("update public.community_modules set enabled = false where id = 'events'")).rowCount).toBe(1);
      await db.query("insert into public.space_modules (space_id, module_id, enabled) values ($1, 'events', false) on conflict (space_id, module_id) do update set enabled = excluded.enabled", [space]);
      expect((await db.query("update public.spaces set tagline = 'Pages, notes and table reads' where id = $1", [space])).rowCount).toBe(1);
      await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, sam.id]);
      const log = await db.rows<{ area: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }>(
        "select area, before, after from public.audit_log where area in ('module', 'space') order by id",
      );
      expect(log.some((r) => r.area === 'space' && r.after?.tagline === 'Pages, notes and table reads')).toBe(true);

      // Nobody else can, and a member can't read the log.
      await db.as(sam.id);
      expect((await db.query("update public.community_modules set enabled = true where id = 'events'")).rowCount).toBe(0);
      expect(await db.rows('select id from public.audit_log')).toHaveLength(0);
      await expect(db.query("update public.spaces set tagline = 'nope' where id = $1", [space])).rejects.toThrow(/Only the super-admin/);
    });
  });

  it('the roles editor adds, renames and retires roles as the Super Admin only', async () => {
    await withDb(async (db) => {
      const joey = await admin(db);
      const ana = await person(db, 'Ana Writer');
      await db.as(joey.id);
      await db.query("insert into public.roles (id, label, category_id, custom) values ('foley-artist', 'Foley Artist', (select id from public.role_categories order by sort_order limit 1), true)");
      expect((await db.query("update public.roles set label = 'Foley Artist / Sound Designer' where id = 'foley-artist'")).rowCount).toBe(1);
      expect((await db.query("update public.roles set active = false where id = 'foley-artist'")).rowCount).toBe(1);
      await db.as(ana.id);
      expect((await db.query("update public.roles set active = true where id = 'foley-artist'")).rowCount).toBe(0);
    });
  });
});
