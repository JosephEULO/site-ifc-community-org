/**
 * Milestone 5, "The Lab, for real". Joey's hard rule: "Indie Film Lab applications must NEVER automatically
 * grant membership. Only authorized administrator approval can activate access." These tests try every other
 * way in (moderators, Space moderators, the AI, members, direct writes, invite links, tiers) and check that
 * each step is in the history, the audit log and the email outbox.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, type Db, goodAnswers, LAB_DOOR_SHUT, labMember, makeSpace, type Person, person, post, spaceId, withDb } from './db';

afterAll(closePool);

async function inLab(db: Db, who: Person): Promise<boolean> {
  await db.asOwner();
  return (await db.rows("select 1 from public.space_members m join public.spaces s on s.id = m.space_id where s.kind = 'lab' and m.profile_id = $1", [who.id])).length === 1;
}

async function apply(db: Db, who: Person, invite?: string): Promise<string> {
  await db.as(who.id);
  const sql = invite ? 'select (public.submit_lab_application($1, $2)).id' : 'select (public.submit_lab_application($1)).id';
  return (await db.one<{ id: string }>(sql, invite ? [goodAnswers, invite] : [goodAnswers])).id;
}

async function decide(db: Db, admin: Person, app: string, decision: string, note = '', internal = '') {
  await db.as(admin.id);
  await db.query('select public.review_lab_application($1, $2, $3, $4)', [app, decision, note, internal]);
}

/** An account marked as AI by the server (the community guide), the only way one is marked. */
async function aiAccount(db: Db): Promise<Person> {
  const guide = await person(db, 'Community Guide');
  await db.asOwner();
  await db.query('update public.profiles set is_ai = true where id = $1', [guide.id]);
  return guide;
}

async function outbox(db: Db, app: string) {
  await db.asOwner();
  return db.rows<{ template: string; data: Record<string, unknown>; status: string }>(
    'select template, data, status from public.email_outbox where application_id = $1 order by id', [app]);
}

describe('who decides', () => {
  it('only a Super Admin: moderators, Space moderators (the Lab’s too), members, the applicant and the AI are all refused', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const rosa = await person(db, 'Rosa Delgado');
    const luis = await person(db, 'Luis Ferreira');
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const guide = await aiAccount(db);
    const crew = await makeSpace(db, 'crew-call', 'public');
    const lab = await spaceId(db, 'lab');
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2), ($3, $4)', [crew, rosa.id, lab, luis.id]);

    const app = await apply(db, theo);
    for (const [who, expected] of [[sam, /Only the community super-admin/], [rosa, /Only the community super-admin/], [luis, /Only the community super-admin/],
      [maya, /Only the community super-admin/], [theo, /Only the community super-admin/], [guide, /AI accounts can't decide/]] as const) {
      await db.as(who.id);
      for (const d of ['approve', 'decline', 'request_info', 'reopen']) {
        expect(await db.fails("select public.review_lab_application($1, $2, 'Looks good')", [app, d])).toMatch(expected);
      }
      expect(await db.fails("update public.lab_applications set status = 'approved' where id = $1", [app])).toMatch(/permission denied/);
    }
    expect(await inLab(db, theo)).toBe(false);
    await db.as(joseph.id);
    expect((await db.one<{ status: string }>("select status from public.lab_applications where id = $1", [app])).status).toBe('pending');
    await decide(db, joseph, app, 'approve');
    expect(await inLab(db, theo)).toBe(true);
  }));

  it('an AI account holds no platform role, only the server marks one, and it can’t apply or make Lab links', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    const guide = await aiAccount(db);
    await db.asOwner();
    expect(await db.fails("update public.profiles set platform_role = 'super_admin' where id = $1", [guide.id])).toMatch(/ai_accounts_hold_no_platform_role/);
    expect(await db.fails("update public.profiles set platform_role = 'moderator' where id = $1", [guide.id])).toMatch(/ai_accounts_hold_no_platform_role/);
    await db.as(joseph.id);
    expect(await db.fails('update public.profiles set is_ai = false where id = $1', [guide.id])).toMatch(/Only the server marks/);
    expect(await db.fails('update public.profiles set is_ai = true where id = $1', [maya.id])).toMatch(/Only the server marks/);
    await db.as(maya.id);
    expect(await db.fails('update public.profiles set is_ai = true where id = $1', [maya.id])).toMatch(/Only the server marks/);
    const lab = await spaceId(db, 'lab');
    await db.as(guide.id);
    expect(await db.fails('select public.submit_lab_application($1)', [goodAnswers])).toMatch(/AI accounts can't apply/);
    expect(await db.fails('select public.create_space_invite($1)', [lab])).toMatch(/AI accounts can't make invite links/);
  }));
});

describe('access follows the decision, and only the decision', () => {
  it('approval grants it; declining or moving an approved one back removes it straight away; a declined one can be approved', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const theo = await person(db, 'Theo Marsh');
    const rosa = await person(db, 'Rosa Delgado');
    await labMember(db, rosa, joseph);
    const lab = await spaceId(db, 'lab');
    const labPost = await post(db, rosa, 'Night exterior tests are up.', { spaceId: lab });
    const canRead = async () => { await db.as(theo.id); return (await db.rows('select 1 from public.posts where id = $1', [labPost])).length === 1; };

    const app = await apply(db, theo);
    expect(await canRead()).toBe(false);
    await decide(db, joseph, app, 'decline', 'Not this round, thank you for applying.');
    expect(await inLab(db, theo)).toBe(false);
    await decide(db, joseph, app, 'approve', 'On second look, yes. Welcome.');
    expect(await inLab(db, theo)).toBe(true);
    expect(await canRead()).toBe(true);
    await decide(db, joseph, app, 'reopen');
    expect(await inLab(db, theo)).toBe(false);
    expect(await canRead()).toBe(false);
    await decide(db, joseph, app, 'approve');
    expect(await inLab(db, theo)).toBe(true);
    await decide(db, joseph, app, 'decline');
    expect(await inLab(db, theo)).toBe(false);
    expect(await canRead()).toBe(false);

    await db.as(joseph.id);
    expect(await db.fails("select public.review_lab_application($1, 'decline')", [app])).toMatch(/isn't possible for an application that is declined/);
    expect(await db.fails("select public.review_lab_application($1, 'reopen', 'Hello')", [app])).toMatch(/sends no message/);
  }));

  it('nothing else adds Lab members: direct writes, server jobs, a forged flag, moving a membership, tiers, Space moderators', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const luis = await person(db, 'Luis Ferreira');
    const theo = await person(db, 'Theo Marsh');
    const lab = await spaceId(db, 'lab');
    const crew = await makeSpace(db, 'crew-call', 'public');
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [lab, luis.id]);
    const insert = 'insert into public.space_members (space_id, profile_id) values ($1, $2)';

    for (const who of [joseph, luis, theo]) {
      await db.as(who.id);
      expect(await db.fails(insert, [lab, theo.id])).toMatch(LAB_DOOR_SHUT);
    }
    // A server job (the database owner, like the service role) meets the guard too.
    await db.asOwner();
    expect(await db.fails(insert, [lab, theo.id])).toMatch(/Only the Super Admin's approval/);
    // The decision function's flag alone isn't enough without an approved application.
    await db.query("select set_config('ifc.lab_decision', 'approve', true)");
    expect(await db.fails(insert, [lab, theo.id])).toMatch(/Only the Super Admin's approval/);
    await db.query("select set_config('ifc.lab_decision', '', true)");
    // Moving an existing membership into the Lab.
    await db.query(insert, [crew, theo.id]);
    expect(await db.fails('update public.space_members set space_id = $1 where space_id = $2 and profile_id = $3', [lab, crew, theo.id])).toMatch(/Only the Super Admin's approval/);
    // A pending application can't be written as approved, or made approved, outside the decision function.
    const app = await apply(db, theo);
    await db.asOwner();
    expect(await db.fails("update public.lab_applications set status = 'approved' where id = $1", [app])).toMatch(/Only the Super Admin's decision/);
    const maya = await person(db, 'Maya Okafor');
    expect(await db.fails("insert into public.lab_applications (profile_id, answers, status) values ($1, $2, 'approved')", [maya.id, goodAnswers])).toMatch(/starts as pending/);
    // Tiers: the Super Admin's tier change and a server's both leave the Lab shut.
    await db.as(joseph.id);
    await db.query("update public.profiles set tier = 'studio' where id = $1", [theo.id]);
    await db.asOwner();
    await db.query("update public.profiles set tier = 'filmmaker' where id = $1", [maya.id]);
    expect(await inLab(db, theo)).toBe(false);
    expect(await inLab(db, maya)).toBe(false);
  }));

  it('nobody removes Lab members through the API: access ends only through a decision', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const luis = await person(db, 'Luis Ferreira');
    const theo = await person(db, 'Theo Marsh');
    const lab = await spaceId(db, 'lab');
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [lab, luis.id]);
    await labMember(db, theo, joseph);
    for (const who of [joseph, luis, theo]) {
      await db.as(who.id);
      expect((await db.query('delete from public.space_members where space_id = $1 and profile_id = $2', [lab, theo.id])).rowCount).toBe(0);
    }
    expect(await inLab(db, theo)).toBe(true);
  }));
});

describe('applying again', () => {
  it('a declined applicant can’t send a new application from the app; a request for more information lets them update and resend', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const theo = await person(db, 'Theo Marsh');
    const nia = await person(db, 'Nia Brooks');

    const declined = await apply(db, theo);
    await decide(db, joseph, declined, 'decline');
    await db.as(theo.id);
    expect(await db.fails('select public.submit_lab_application($1)', [goodAnswers])).toMatch(/declined application can't be sent again/);

    const asked = await apply(db, nia);
    await db.as(nia.id);
    expect(await db.fails('select public.submit_lab_application($1)', [goodAnswers])).toMatch(/already applied/);
    await decide(db, joseph, asked, 'request_info', 'Could you add a link to something you shot?', 'Promising. Check the reel.');
    await db.as(nia.id);
    const mine = await db.one<{ status: string; reviewer_message: string }>('select status, reviewer_message from public.lab_applications where id = $1', [asked]);
    expect(mine).toEqual({ status: 'more_information_requested', reviewer_message: 'Could you add a link to something you shot?' });
    const again = await db.one<{ status: string; reviewer_message: string | null }>(
      'select (r).status, (r).reviewer_message from (select public.submit_lab_application($1) as r) x', [{ ...goodAnswers, workLink: 'https://vimeo.com/123456' }]);
    expect(again).toEqual({ status: 'pending', reviewer_message: null });
    expect(await inLab(db, nia)).toBe(false);
  }));
});

describe('the decision log', () => {
  it('records every step with who, when, before and after and the message; internal notes stay with the Super Admin; the audit log mirrors it', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const theo = await person(db, 'Theo Marsh');
    const app = await apply(db, theo);
    await decide(db, joseph, app, 'request_info', 'Tell us a little more about your goals.', 'Strong writing sample.');
    await db.as(theo.id);
    await db.query('select public.submit_lab_application($1)', [goodAnswers]);
    await decide(db, joseph, app, 'approve', 'Welcome in.');
    await decide(db, joseph, app, 'decline', '', 'Asked to step back for now.');
    await decide(db, joseph, app, 'reopen', '', 'Talked it through; back to pending.');

    await db.as(joseph.id);
    const history = await db.rows<{ action: string; actor_id: string; from_status: string | null; to_status: string; note: string | null; at: Date }>(
      'select action, actor_id, from_status, to_status, note, at from public.lab_application_events where application_id = $1 order by id', [app]);
    expect(history.map((h) => [h.action, h.from_status, h.to_status, h.actor_id === joseph.id ? 'joseph' : 'theo', h.note])).toEqual([
      ['submitted', null, 'pending', 'theo', null],
      ['info_requested', 'pending', 'more_information_requested', 'joseph', 'Tell us a little more about your goals.'],
      ['resubmitted', 'more_information_requested', 'pending', 'theo', null],
      ['approved', 'pending', 'approved', 'joseph', 'Welcome in.'],
      ['declined', 'approved', 'declined', 'joseph', null],
      ['reopened', 'declined', 'pending', 'joseph', null],
    ]);
    expect(history.every((h) => h.at instanceof Date)).toBe(true);
    const notes = await db.rows<{ note: string }>('select n.note from public.lab_application_notes n join public.lab_application_events e on e.id = n.event_id where e.application_id = $1 order by e.id', [app]);
    expect(notes.map((n) => n.note)).toEqual(['Strong writing sample.', 'Asked to step back for now.', 'Talked it through; back to pending.']);

    // The applicant sees their own history and the message to them, never the internal notes or the outbox.
    await db.as(theo.id);
    expect(await db.rows('select 1 from public.lab_application_events where application_id = $1', [app])).toHaveLength(6);
    expect(await db.rows('select * from public.lab_application_notes')).toHaveLength(0);
    expect(await db.rows('select * from public.email_outbox')).toHaveLength(0);
    expect(await db.fails('insert into public.lab_application_notes (event_id, note) values (1, $1)', ['x'])).toMatch(/permission denied/);

    await db.as(joseph.id);
    const log = await db.rows<{ summary: string; detail: string; actor_id: string }>("select summary, detail, actor_id from public.audit_log where area = 'lab' order by id");
    expect(log.map((l) => l.summary)).toEqual([
      'Lab application sent', 'Asked for more information on a Lab application', 'Lab application sent again',
      'Approved a Lab application', 'Declined a Lab application', 'Moved a Lab application back to pending',
    ]);
    expect(log[1]!.detail).toContain('pending → more_information_requested');
    expect(log[3]!.detail).toContain('Lab access granted');
    expect(log[4]!.detail).toMatch(/approved → declined\. Lab access removed\..*Internal note: "Asked to step back for now\."/);
    expect(log.every((l) => l.actor_id)).toBe(true);
  }));
});

describe('emails', () => {
  it('each step writes its email to the outbox, always on whatever the settings; moving back to pending sends none', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const theo = await person(db, 'Theo Marsh');
    await db.asOwner();
    await db.query("update public.account_settings set notify_mentions = false, notify_comments = false, notify_events = false, notify_space_activity = false, email_digest = 'off' where profile_id = $1", [theo.id]);

    const app = await apply(db, theo);
    await decide(db, joseph, app, 'request_info', 'Could you add a link to your work?');
    await db.as(theo.id);
    await db.query('select public.submit_lab_application($1)', [goodAnswers]);
    await decide(db, joseph, app, 'approve', 'Welcome to the Lab.');
    await decide(db, joseph, app, 'reopen');
    await decide(db, joseph, app, 'approve');
    await decide(db, joseph, app, 'decline', 'We need to pause your place for now.');

    const rows = await outbox(db, app);
    expect(rows.map((r) => [r.template, r.status])).toEqual([
      ['lab_received', 'queued'], ['lab_info_requested', 'queued'], ['lab_received', 'queued'],
      ['lab_approved', 'queued'], ['lab_approved', 'queued'], ['lab_declined', 'queued'],
    ]);
    expect(rows[0]!.data).toEqual({ firstName: 'Theo', again: false });
    expect(rows[1]!.data).toEqual({ firstName: 'Theo', message: 'Could you add a link to your work?' });
    expect(rows[2]!.data).toEqual({ firstName: 'Theo', again: true });
    expect(rows[3]!.data).toEqual({ firstName: 'Theo', message: 'Welcome to the Lab.' });
    expect(rows[5]!.data).toEqual({ firstName: 'Theo', message: 'We need to pause your place for now.', wasApproved: true });
    // Only the Super Admin reads the outbox; no one writes to it through the API.
    await db.as(joseph.id);
    expect(await db.rows('select 1 from public.email_outbox where application_id = $1', [app])).toHaveLength(6);
    expect(await db.fails("update public.email_outbox set status = 'sent'")).toMatch(/permission denied/);
    expect(await db.fails('select private.queue_email($1, $2, null, $3)', ['lab_approved', theo.id, {}])).toMatch(/permission denied/);
  }));

  it('a deleted account’s unsent emails are cancelled', () => withDb(async (db) => {
    const theo = await person(db, 'Theo Marsh');
    const app = await apply(db, theo);
    await db.as(theo.id);
    await db.query('select public.request_account_deletion($1)', [theo.handle]);
    expect((await outbox(db, app)).map((r) => r.status)).toEqual(['cancelled']);
  }));
});

describe('Lab invite links', () => {
  async function labLink(db: Db, maker: Person): Promise<string> {
    const lab = await spaceId(db, 'lab');
    await db.as(maker.id);
    const made = await db.one<{ link: { token: string } }>('select public.create_space_invite($1) as link', [lab]);
    return made.link.token;
  }

  it('Super Admins and the Lab’s Space moderators make them; a link opens the application, marked “invited by”, and never the Lab', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const luis = await person(db, 'Luis Ferreira');
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const lab = await spaceId(db, 'lab');
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [lab, luis.id]);
    for (const who of [sam, maya]) {
      await db.as(who.id);
      expect(await db.fails('select public.create_space_invite($1)', [lab])).toMatch(/Only this Space's moderators/);
    }
    await labLink(db, joseph);
    const token = await labLink(db, luis);

    await db.as(null);
    const preview = await db.one<{ p: Record<string, unknown> }>('select public.space_invite_preview($1) as p', [token]);
    expect(preview.p).toMatchObject({ status: 'active', kind: 'lab', invitedBy: 'Luis Ferreira', visibility: 'application' });

    await db.as(theo.id);
    expect(await db.fails('select public.accept_space_invite($1)', [token])).toMatch(/can't be used to join Indie Film Lab/);
    expect(await inLab(db, theo)).toBe(false);

    const app = await apply(db, theo, token);
    await db.as(theo.id);
    const mine = await db.one<{ status: string; invited_by: string }>('select status, invited_by from public.lab_applications where id = $1', [app]);
    expect(mine).toEqual({ status: 'pending', invited_by: luis.id });
    expect(await inLab(db, theo)).toBe(false);
    await db.asOwner();
    expect((await db.one<{ use_count: number }>('select use_count from public.space_invites where token_hash = sha256(convert_to($1, \'UTF8\'))', [token])).use_count).toBe(1);
    expect(await db.rows("select 1 from public.audit_log where summary = 'Theo Marsh applied to Indie Film Lab through an invite link'")).toHaveLength(1);
    expect(await db.rows("select 1 from public.audit_log where summary = 'Made an invite link to apply to Indie Film Lab'")).toHaveLength(2);
  }));

  it('a turned-off or wrong link can’t mark an application; applying still works without it', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const theo = await person(db, 'Theo Marsh');
    const token = await labLink(db, joseph);
    const crew = await makeSpace(db, 'crew-call', 'public');
    await db.as(joseph.id);
    const crewToken = (await db.one<{ link: { token: string } }>('select public.create_space_invite($1) as link', [crew])).link.token;
    await db.query('select public.revoke_space_invite(id) from public.space_invites where token_hint = $1', [token.slice(-4)]);
    await db.as(theo.id);
    expect(await db.fails('select public.submit_lab_application($1, $2)', [goodAnswers, token])).toMatch(/turned off/);
    expect(await db.fails('select public.submit_lab_application($1, $2)', [goodAnswers, crewToken])).toMatch(/isn't for Indie Film Lab/);
    const app = await apply(db, theo);
    await db.as(theo.id);
    expect((await db.one<{ invited_by: string | null }>('select invited_by from public.lab_applications where id = $1', [app])).invited_by).toBeNull();
  }));
});
