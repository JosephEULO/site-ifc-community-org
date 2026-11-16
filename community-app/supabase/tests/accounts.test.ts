/**
 * Milestone 2 (Accounts and onboarding): the database enforces the same account rules as the app's
 * forms. Handles (src/core/profile/handles.ts), profile saves (src/core/profile/schema.ts and the
 * taxonomy's role rules), guided onboarding, personal settings, account deletion and data export.
 * Throughout: none of these functions can give anyone Lab access, a tier or a platform role.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, goodAnswers, person, post, spaceId, withDb, type Db, type Person } from './db';

afterAll(closePool);

/** A sign-up the way Supabase Auth makes one, with whatever the sign-up form or Google sent. */
async function signUp(db: Db, meta: Record<string, string>, email = `${Math.random().toString(36).slice(2, 10)}@example.test`): Promise<Person> {
  await db.asOwner();
  const user = await db.one<{ id: string }>('insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), $1, $2) returning id', [email, meta]);
  const p = await db.one<{ handle: string }>('select handle::text from public.profiles where id = $1', [user.id]);
  return { id: user.id, handle: p.handle };
}

const profileWrite = (over: Record<string, unknown> = {}) => ({
  displayName: 'Maya Okafor', handle: 'mayaokafor', pronouns: 'she/her', location: 'Newark, NJ', bio: 'Cinematographer.',
  openToCollaborate: true, roles: [{ roleId: 'cinematographer', rank: 1 }, { roleId: 'editor', rank: 2 }], ...over,
});

/** What only the super-admin, billing or a Lab approval may change, read as the owner. */
async function powers(db: Db, who: Person) {
  await db.asOwner();
  return db.one(
    `select p.tier, p.platform_role, exists (select 1 from public.space_members m join public.spaces s on s.id = m.space_id
       where s.kind = 'lab' and m.profile_id = p.id) as in_lab from public.profiles p where p.id = $1`, [who.id]);
}
const plain = { tier: 'community', platform_role: 'member', in_lab: false };

describe('handles at sign-up', () => {
  it('come from the first and last name, lowercase, accents removed, numbered when taken', () => withDb(async (db) => {
    expect((await signUp(db, { first_name: 'José', last_name: 'Ñúñez-Eulo' })).handle).toBe('josenunezeulo');
    expect((await signUp(db, { first_name: 'Joseph', last_name: 'Eulo' })).handle).toBe('josepheulo');
    expect((await signUp(db, { first_name: 'Joseph', last_name: 'Eulo' })).handle).toBe('josepheulo2');
    expect((await signUp(db, { first_name: 'Joseph', last_name: 'Eulo' })).handle).toBe('josepheulo3');
    // Google and Facebook send given and family names, or a full name.
    expect((await signUp(db, { full_name: 'Ana María Ruiz' })).handle).toBe('anamariaruiz');
    expect((await signUp(db, { given_name: 'Kofi', family_name: 'Mensah', full_name: 'Kofi Mensah' })).handle).toBe('kofimensah');
    const named = await db.one('select display_name from public.profiles where handle = $1', ['kofimensah']);
    expect(named).toEqual({ display_name: 'Kofi Mensah' });
  }));

  it('never use a reserved word, or a handle someone is still holding', () => withDb(async (db) => {
    expect((await signUp(db, { first_name: 'Admin', last_name: '' })).handle).toBe('admin2');
    expect((await signUp(db, { first_name: 'The', last_name: 'Lounge' })).handle).toBe('thelounge2');
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    await db.query("select public.change_handle('mayashoots')");
    // @mayaokafor is held for Maya for 90 days, so a new Maya Okafor gets the next number.
    expect((await signUp(db, { first_name: 'Maya', last_name: 'Okafor' })).handle).toBe('mayaokafor2');
  }));

  it('come with a private settings row and Lounge membership, and nothing else', () => withDb(async (db) => {
    const kofi = await signUp(db, { first_name: 'Kofi', last_name: 'Mensah' });
    expect(await db.one('select theme, who_can_tag, email_digest from public.account_settings where profile_id = $1', [kofi.id]))
      .toEqual({ theme: 'dark', who_can_tag: 'everyone', email_digest: 'weekly' });
    expect(await powers(db, kofi)).toEqual(plain);
    // Even if someone stuffs extra fields into the sign-up form.
    const sneaky = await signUp(db, { first_name: 'Sneaky', last_name: 'Pete', tier: 'studio', platform_role: 'super_admin', role: 'super_admin' });
    expect(await powers(db, sneaky)).toEqual(plain);
  }));
});

describe('changing a handle', () => {
  it('follows the format and reserved-word rules, in the app\'s words', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await person(db, 'Luis Ferreira');
    await db.as(maya.id);
    expect(await db.fails("select public.change_handle('ab')")).toBe('Handles need at least 3 characters.');
    expect(await db.fails("select public.change_handle('Maya_O')")).toBe('Use lowercase letters, numbers and single hyphens.');
    expect(await db.fails("select public.change_handle('a-very-long-handle-that-goes-on-and-on')")).toBe('Keep your handle under 30 characters.');
    expect(await db.fails("select public.change_handle('support')")).toBe('That handle is reserved. Try another.');
    expect(await db.fails("select public.change_handle('the-lab')")).toBe('That handle is reserved. Try another.');
    expect(await db.fails("select public.change_handle('luisferreira')")).toBe('That handle is taken.');
    expect(await db.fails("select public.change_handle('mayaokafor')")).toBe('That is already your handle.');
    expect(await db.one("select handle::text from public.change_handle('@maya-shoots')")).toEqual({ handle: 'maya-shoots' });
  }));

  it('once every 30 days for members; the Super Admin can change anyone\'s any time; logged', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const joey = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    await db.as(maya.id);
    await db.query("select public.change_handle('mayashoots')");
    expect(await db.fails("select public.change_handle('mayadp')")).toMatch(/^You can change your handle again on [A-Z][a-z]+ \d{1,2}, \d{4}\.$/);
    expect(await db.fails("select public.change_handle('mayadp', $1)", [luis.id])).toBe('You can only change your own handle.');
    // Nor can she reset her own clock or skip the rules with a plain update.
    expect(await db.fails('update public.profiles set handle_changed_at = null where id = $1', [maya.id])).toMatch(/can't be changed/);
    expect(await db.fails("update public.profiles set handle = 'mayadp' where id = $1", [maya.id])).toMatch(/from Settings/);
    await db.asOwner();
    await db.query("update public.profiles set handle_changed_at = now() - interval '31 days' where id = $1", [maya.id]);
    await db.as(maya.id);
    await db.query("select public.change_handle('mayadp')");

    await db.as(joey.id);
    expect(await db.one("select handle::text from public.change_handle('maya', $1)", [maya.id])).toEqual({ handle: 'maya' });
    expect(await db.one("select handle::text from public.change_handle('mayaokafor', $1)", [maya.id])).toEqual({ handle: 'mayaokafor' });
    expect(await db.fails("select public.change_handle('admin', $1)", [maya.id])).toBe('That handle is reserved. Try another.');
    await db.asOwner();
    const log = await db.rows<{ summary: string; detail: string }>("select summary, detail from public.audit_log where area = 'member' order by id");
    expect(log.map((l) => l.detail)).toEqual(['@mayaokafor → @mayashoots', '@mayashoots → @mayadp', '@mayadp → @maya', '@maya → @mayaokafor']);
    expect(log[0]!.summary).toBe('Maya Okafor changed their handle');
    expect(log[2]!.summary).toBe("Changed Maya Okafor's handle");
  }));

  it('holds the old handle for 90 days: old links still find the profile, nobody else can take it', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    await db.as(maya.id);
    await db.query("select public.change_handle('mayashoots')");
    await db.as(null);
    expect(await db.one("select public.resolve_handle('mayaokafor') as h")).toEqual({ h: 'mayashoots' });
    expect(await db.one("select public.resolve_handle('nobody-here') as h")).toEqual({ h: null });
    await db.as(luis.id);
    expect(await db.fails("select public.change_handle('mayaokafor')")).toBe('That handle is taken.');
    await db.asOwner();
    await db.query("update private.handle_holds set held_until = now() - interval '1 day' where handle = 'mayaokafor'");
    await db.as(luis.id);
    await db.query("select public.change_handle('mayaokafor')");
    await db.as(null);
    expect(await db.one("select public.resolve_handle('mayaokafor') as h")).toEqual({ h: 'mayaokafor' });
  }));

  it('the owner can take back their own held handle', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const joey = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    await db.as(joey.id);
    await db.query("select public.change_handle('mayashoots', $1)", [maya.id]);
    await db.query("select public.change_handle('mayaokafor', $1)", [maya.id]);
    await db.as(null);
    expect(await db.one("select public.resolve_handle('mayashoots') as h")).toEqual({ h: 'mayaokafor' });
  }));
});

describe('saving a profile', () => {
  it('saves the basics and roles together, checked like the form', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    await db.query('select public.save_profile($1)', [profileWrite({ roles: [{ roleId: 'actor', rank: 1, displayLabel: 'Actress' }, { roleId: 'editor', rank: 2 }] })]);
    expect(await db.one('select display_name, pronouns, open_to_collaborate from public.profiles where id = $1', [maya.id]))
      .toEqual({ display_name: 'Maya Okafor', pronouns: 'she/her', open_to_collaborate: true });
    expect(await db.one('select location from public.profile_locations($1)', [[maya.id]])).toEqual({ location: 'Newark, NJ' });
    expect(await db.rows('select role_id, rank, display_label from public.profile_roles where profile_id = $1 order by rank', [maya.id]))
      .toEqual([{ role_id: 'actor', rank: 1, display_label: 'Actress' }, { role_id: 'editor', rank: 2, display_label: null }]);
  }));

  it('refuses what the form refuses, listing every problem once', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    const problems = (input: Record<string, unknown>) => db.fails('select public.save_profile($1)', [profileWrite(input)]).then((m) => m.split('\n'));
    expect(await problems({ displayName: 'M', location: '', bio: 'x'.repeat(2001) }))
      .toEqual(['Add your name (at least 2 characters).', 'Add a city or region.', 'Keep your bio under 2,000 characters.']);
    expect(await problems({ roles: [] })).toEqual(['Choose a primary role.']);
    expect(await problems({ roles: [{ roleId: 'editor', rank: 2 }] })).toEqual(['Roles must be filled in order: primary, then secondary, then third.']);
    expect(await problems({ roles: [{ roleId: 'editor', rank: 1 }, { roleId: 'editor', rank: 2 }] })).toEqual(['Each role can only be chosen once.']);
    expect(await problems({ roles: [{ roleId: 'editor', rank: 1 }, { roleId: 'actor', rank: 2 }, { roleId: 'writer', rank: 3 }, { roleId: 'composer', rank: 4 }] }))
      .toEqual(['Choose at most 3 roles.', 'Each role needs a role and a rank of 1, 2 or 3.']);
    expect(await problems({ roles: [{ roleId: 'actor', rank: 1, displayLabel: 'Leading Lady' }] })).toEqual(['Actor can\'t be shown as "Leading Lady".']);
    expect(await problems({ roles: [{ roleId: 'not-a-role', rank: 1 }] })).toEqual(['Unknown role: not-a-role']);
    expect(await problems({ handle: 'admin' })).toEqual(['That handle is reserved. Try another.']);
    // Formatting marks don't count towards the 2,000 characters.
    await db.query('select public.save_profile($1)', [profileWrite({ bio: `**${'a'.repeat(1990)}**` })]);
  }));

  it('only roles on offer can be newly chosen; a member keeps a retired role they already hold', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    await db.query('select public.save_profile($1)', [profileWrite({ roles: [{ roleId: 'editor', rank: 1 }] })]);
    await db.asOwner();
    await db.query("update public.roles set active = false where id in ('editor', 'colorist')");
    await db.as(maya.id);
    await db.query('select public.save_profile($1)', [profileWrite({ roles: [{ roleId: 'editor', rank: 1 }] })]);
    expect(await db.fails('select public.save_profile($1)', [profileWrite({ roles: [{ roleId: 'editor', rank: 1 }, { roleId: 'colorist', rank: 2 }] })]))
      .toMatch(/is no longer offered as a new choice\.$/);
    expect(await db.fails("insert into public.profile_roles (profile_id, role_id, rank) values ($1, 'colorist', 2)", [maya.id])).toMatch(/no longer offered/);
  }));

  it('the role rules hold for direct writes too', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    expect(await db.fails("insert into public.profile_roles (profile_id, role_id, rank) values ($1, 'editor', 2)", [maya.id])).toMatch(/filled in order/);
    expect(await db.fails("insert into public.profile_roles (profile_id, role_id, rank, display_label) values ($1, 'director', 1, 'Actress')", [maya.id])).toMatch(/can't be shown as/);
    await db.query("insert into public.profile_roles (profile_id, role_id, rank) values ($1, 'editor', 1), ($1, 'actor', 2)", [maya.id]);
    expect(await db.fails('delete from public.profile_roles where profile_id = $1 and rank = 1', [maya.id])).toMatch(/filled in order/);
    expect(await db.fails("update public.profiles set display_name = 'M' where id = $1", [maya.id])).toMatch(/Add your name/);
    expect(await db.fails('update public.profiles set avatar = $2 where id = $1', [maya.id, { path: '../secret', focusX: 50, focusY: 50, zoom: 1 }])).toMatch(/can’t be used/);
  }));

  it('you edit only your own; the Super Admin edits anyone\'s, and that is logged with what changed', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const joey = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    await db.as(luis.id);
    expect(await db.fails('select public.save_profile($1, $2)', [profileWrite(), maya.id])).toBe('You can only edit your own profile.');
    await db.as(joey.id);
    await db.query('select public.save_profile($1, $2)', [profileWrite({ location: 'Jersey City, NJ' }), maya.id]);
    await db.asOwner();
    expect(await db.one("select summary, detail from public.audit_log where area = 'member' order by id desc limit 1"))
      .toEqual({ summary: "Edited Maya Okafor's profile", detail: 'Changed the pronouns, location, bio, open to collaborate, roles' });
  }));
});

describe('guided onboarding', () => {
  it('saves each step, lets any step be skipped, and resumes where they stopped', () => withDb(async (db) => {
    const kofi = await signUp(db, { first_name: 'Kofi', last_name: 'Mensah' });
    await db.as(kofi.id);
    const progress = async () => (await db.one<{ p: Record<string, unknown> }>('select public.get_onboarding() as p')).p;
    expect(await progress()).toMatchObject({ next: 'photo', done: [], skipped: [], finishedAt: null });

    const save = (step: string, data: unknown, skip = false) => db.one<{ p: Record<string, unknown> }>('select public.save_onboarding_step($1, $2, $3) as p', [step, data, skip]).then((r) => r.p);
    expect(await db.fails("select public.save_onboarding_step('photo', '{}')")).toBe('Choose a photo, or skip this step.');
    expect(await db.fails('select public.save_onboarding_step($1, $2)', ['photo', { avatar: { url: 'javascript:alert(1)', focusX: 50, focusY: 50, zoom: 1 } }])).toBe('That picture can’t be used.');
    expect(await db.fails('select public.save_onboarding_step($1, $2)', ['photo', { avatar: { path: 'avatars/kofi.webp', focusX: 50, focusY: 50, zoom: 9 } }])).toBe('That position can’t be used.');
    expect(await save('photo', { avatar: { path: 'avatars/kofi.webp', focusX: 50, focusY: 40, zoom: 1.2 } })).toMatchObject({ next: 'cover', done: ['photo'] });
    expect(await save('cover', null, true)).toMatchObject({ next: 'basics', skipped: ['cover'] });
    expect(await db.fails('select public.save_onboarding_step($1, $2)', ['basics', { displayName: 'Kofi Mensah', location: '' }])).toBe('Add a city or region.');
    expect(await save('basics', { displayName: 'Kofi Mensah', location: 'Philadelphia, PA' })).toMatchObject({ next: 'roles' });
    expect(await db.fails('select public.save_onboarding_step($1, $2)', ['roles', { roles: [{ roleId: 'editor', rank: 2 }] }])).toMatch(/filled in order/);
    expect(await save('roles', { roles: [{ roleId: 'editor', rank: 1 }] })).toMatchObject({ next: 'bio' });

    // Signing out and back in later picks up at the bio.
    expect(await progress()).toMatchObject({ next: 'bio', left: ['cover', 'bio'], finishedAt: null });
    const done = await save('bio', { bio: 'Editor in Philly.', openToCollaborate: true });
    expect(done).toMatchObject({ next: null, left: ['cover'], skipped: ['cover'] });
    expect(done.finishedAt).not.toBeNull();
    // The skipped cover can be finished later from the progress card.
    expect(await save('cover', { banner: { path: 'banners/kofi.webp', focusX: 50, focusY: 50, zoom: 1 } })).toMatchObject({ left: [], skipped: [] });

    await db.asOwner();
    expect(await db.one('select display_name, location, bio, open_to_collaborate from public.profiles where id = $1', [kofi.id]))
      .toEqual({ display_name: 'Kofi Mensah', location: 'Philadelphia, PA', bio: 'Editor in Philly.', open_to_collaborate: true });
    expect(await powers(db, kofi)).toEqual(plain);
  }));

  it('progress is recorded by the steps only, and unknown steps are refused', () => withDb(async (db) => {
    const kofi = await signUp(db, { first_name: 'Kofi', last_name: 'Mensah' });
    await db.as(kofi.id);
    expect(await db.fails("select public.save_onboarding_step('lab', '{}')")).toBe('That setup step doesn\'t exist.');
    expect(await db.fails("update public.profiles set onboarding_done = '{photo,cover,basics,roles,bio}' where id = $1", [kofi.id])).toMatch(/setup steps/);
    expect(await db.fails('update public.profiles set onboarding_finished_at = now() where id = $1', [kofi.id])).toMatch(/setup steps/);
  }));
});

describe('personal settings', () => {
  it('are private to their owner', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const joey = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    await db.as(maya.id);
    await db.query("update public.account_settings set theme = 'light', who_can_tag = 'shared', email_digest = 'off' where profile_id = $1", [maya.id]);
    expect(await db.one('select theme, who_can_tag, email_digest from public.account_settings')).toEqual({ theme: 'light', who_can_tag: 'shared', email_digest: 'off' });
    expect(await db.fails("update public.account_settings set theme = 'neon' where profile_id = $1", [maya.id])).toMatch(/check constraint/);
    expect(await db.fails('update public.account_settings set profile_id = $2 where profile_id = $1', [maya.id, luis.id])).toMatch(/can't be changed|row-level security|permission denied/);
    for (const other of [luis, joey]) {
      await db.as(other.id);
      expect(await db.rows('select 1 from public.account_settings where profile_id = $1', [maya.id])).toHaveLength(0);
      expect((await db.query("update public.account_settings set theme = 'dark' where profile_id = $1", [maya.id])).rowCount).toBe(0);
    }
    expect(await db.fails('insert into public.account_settings (profile_id) values (gen_random_uuid())')).toMatch(/permission denied/);
    expect(await db.fails('delete from public.account_settings')).toMatch(/permission denied/);
    await db.as(null);
    expect(await db.fails('select 1 from public.account_settings')).toMatch(/permission denied/);
  }));

  it('"Who can tag me" decides who may tag: any member, people in a shared Space (not the Lounge), or nobody', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const crew = (await db.one<{ id: string }>("insert into public.spaces (slug, name, visibility) values ('night-crew', 'Night Crew', 'members') returning id")).id;
    const canTag = async (who: Person, target: Person) => { await db.as(who.id); return (await db.one<{ ok: boolean }>('select public.can_tag_member($1) as ok', [target.id])).ok; };
    expect(await canTag(luis, maya)).toBe(true);
    expect(await canTag(maya, maya)).toBe(false);
    await db.as(maya.id);
    await db.query("update public.account_settings set who_can_tag = 'shared' where profile_id = $1", [maya.id]);
    expect(await canTag(luis, maya)).toBe(false); // both in the Lounge, which doesn't count
    await db.asOwner();
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3)', [crew, maya.id, luis.id]);
    expect(await canTag(luis, maya)).toBe(true);
    await db.as(maya.id);
    await db.query("update public.account_settings set who_can_tag = 'nobody' where profile_id = $1", [maya.id]);
    expect(await canTag(luis, maya)).toBe(false);
    await db.as(null);
    expect(await db.fails('select public.can_tag_member($1)', [maya.id])).toMatch(/permission denied/);
  }));
});

describe('no new function grants Lab access, a tier or a platform role', () => {
  it('extra fields are ignored by every account function, and a plain update is still refused', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const extras = { tier: 'studio', platformRole: 'super_admin', platform_role: 'super_admin', lab: true, spaceIds: ['lab'], labApplication: 'approved' };
    await db.as(maya.id);
    await db.query('select public.save_profile($1)', [{ ...profileWrite(), ...extras }]);
    for (const step of ['basics', 'bio']) {
      await db.query('select public.save_onboarding_step($1, $2)', [step, { displayName: 'Maya Okafor', location: 'Newark, NJ', bio: 'Hi.', ...extras }]);
    }
    await db.query("select public.change_handle('mayashoots')");
    await db.query('select public.export_my_data()');
    await db.query("update public.account_settings set theme = 'light' where profile_id = $1", [maya.id]);
    expect(await db.fails("update public.profiles set tier = 'studio' where id = $1", [maya.id])).toMatch(/Only the super-admin/);
    expect(await powers(db, maya)).toEqual(plain);

    // A pending applicant who saves their profile and settings is still only an applicant.
    await db.as(maya.id);
    await db.query('select public.submit_lab_application($1)', [goodAnswers]);
    await db.query('select public.save_profile($1)', [{ ...profileWrite({ handle: 'mayashoots' }), ...extras }]);
    expect(await powers(db, maya)).toEqual(plain);
    expect(await db.one('select status from public.lab_applications where profile_id = $1', [maya.id])).toEqual({ status: 'pending' });
  }));

  it('signed-out visitors can call none of them except the old-handle lookup', () => withDb(async (db) => {
    await db.as(null);
    for (const call of [
      "select public.change_handle('someone')", "select public.save_profile('{}')", 'select public.get_onboarding()',
      "select public.save_onboarding_step('photo', '{}')", "select public.request_account_deletion('x')", 'select public.export_my_data()',
    ]) expect(await db.fails(call)).toMatch(/permission denied/);
    expect(await db.rows("select public.resolve_handle('x')")).toHaveLength(1);
  }));
});

describe('deleting your account', () => {
  it('needs your handle typed, and is refused for the Super Admin', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const joey = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    await db.as(maya.id);
    expect(await db.fails("select public.request_account_deletion('luisferreira')")).toBe('Type your handle to confirm.');
    await db.as(joey.id);
    expect(await db.fails("select public.request_account_deletion('josepheulo')")).toBe('The super-admin account can\'t be deleted here.');
  }));

  it('removes your words, pictures and memberships, keeps Lab decisions and the audit log, and touches no one else', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor', { role: 'moderator' });
    const luis = await person(db, 'Luis Ferreira');
    const joey = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const lounge = await spaceId(db, 'lounge');
    await db.as(maya.id);
    await db.query('select public.save_profile($1)', [profileWrite()]);
    await db.query('select public.submit_lab_application($1)', [goodAnswers]);
    await db.as(joey.id);
    await db.query("select public.review_lab_application((select id from public.lab_applications where profile_id = $1), 'decline', 'Not this round, sorry.')", [maya.id]);
    const hers = await post(db, maya, 'My night exterior test.');
    const his = await post(db, luis, 'Gaffer available this weekend.');
    await db.query("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Nice')", [his, maya.id]);
    await db.query("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Lovely')", [hers, luis.id]);

    await db.as(maya.id);
    await db.query("select public.request_account_deletion('@mayaokafor')");

    await db.asOwner();
    const p = await db.one<Record<string, unknown>>('select handle::text, display_name, bio, location, avatar, platform_role, tier, deleted_at from public.profiles where id = $1', [maya.id]);
    expect(p).toMatchObject({ display_name: 'Deleted member', bio: '', location: '', avatar: null, platform_role: 'member', tier: 'community' });
    expect(p.handle).toMatch(/^deleted-[0-9a-f]{12}$/);
    expect(p.deleted_at).not.toBeNull();
    expect(await db.rows('select 1 from public.posts where author_id = $1', [maya.id])).toHaveLength(0);
    expect(await db.rows('select 1 from public.comments where author_id = $1', [maya.id])).toHaveLength(0);
    expect(await db.rows('select 1 from public.profile_roles where profile_id = $1', [maya.id])).toHaveLength(0);
    expect(await db.rows('select 1 from public.account_settings where profile_id = $1', [maya.id])).toHaveLength(0);
    expect(await db.rows('select 1 from public.space_members where profile_id = $1 and space_id = $2', [maya.id, lounge])).toHaveLength(0);
    // Lab: the decision and its history stay; her answers and the notes on them go.
    const app = await db.one<{ status: string; answers: unknown; id: string }>('select id, status, answers from public.lab_applications where profile_id = $1', [maya.id]);
    expect(app).toMatchObject({ status: 'declined', answers: { removed: 'Deleted with the account' } });
    expect(await db.rows('select action, note from public.lab_application_events where application_id = $1 order by at', [app.id]))
      .toEqual([{ action: 'submitted', note: null }, { action: 'declined', note: null }]);
    expect(await db.rows("select 1 from public.audit_log where summary = 'Declined a Lab application'")).toHaveLength(1);
    expect(await db.one("select actor_id from public.audit_log where summary = 'A member deleted their account'")).toEqual({ actor_id: maya.id });
    expect(await db.rows('select 1 from public.account_deletions where profile_id = $1', [maya.id])).toHaveLength(1);
    // Luis keeps his post and his account; only Maya's comment on it went.
    expect(await db.rows('select 1 from public.posts where id = $1', [his])).toHaveLength(1);
    expect(await db.rows('select 1 from public.comments where post_id = $1', [his])).toHaveLength(0);
    expect(await db.one('select display_name from public.profiles where id = $1', [luis.id])).toEqual({ display_name: 'Luis Ferreira' });

    // Her old handle is held, so nobody can pose as her; and the deleted account can't do anything.
    await db.as(luis.id);
    expect(await db.fails("select public.change_handle('mayaokafor')")).toBe('That handle is taken.');
    expect(await db.one("select public.resolve_handle('mayaokafor') as h")).toEqual({ h: null });
    await db.as(maya.id);
    expect(await db.fails("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Back?')", [maya.id])).toMatch(/deleted/);
    expect(await db.fails("update public.profiles set bio = 'Back' where id = $1", [maya.id])).toMatch(/deleted/);
    expect(await db.fails("select public.request_account_deletion('x')")).toBe('This account is already deleted.');
    expect(await db.fails('select public.save_profile($1)', [profileWrite()])).toBe('Profile not found.');
    expect(await db.fails('select 1 from public.account_deletions')).toMatch(/permission denied/);
    await db.as(joey.id);
    expect(await db.fails('insert into public.space_members (space_id, profile_id) values ((select id from public.spaces where kind = $2), $1)', [maya.id, 'lounge'])).toMatch(/deleted/);
  }));
});

describe('downloading your data', () => {
  it('gives you everything about you, and nothing about anyone else', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    await db.as(maya.id);
    await db.query('select public.save_profile($1)', [profileWrite()]);
    await db.query('select public.submit_lab_application($1)', [goodAnswers]);
    await post(db, maya, 'Mine.');
    await post(db, luis, 'His.');
    await db.as(maya.id);
    const { data } = await db.one<{ data: Record<string, any> }>('select public.export_my_data() as data');
    expect(data.account.email).toMatch(/@example\.test$/);
    expect(data.profile).toMatchObject({ id: maya.id, display_name: 'Maya Okafor' });
    expect(data.roles.map((r: { roleId: string }) => r.roleId)).toEqual(['cinematographer', 'editor']);
    expect(data.posts.map((x: { body: string }) => x.body)).toEqual(['Mine.']);
    expect(data.settings).toMatchObject({ theme: 'dark' });
    expect(data.labApplication).toMatchObject({ status: 'pending', answers: goodAnswers });
    expect(data.spaces.map((s: { slug: string }) => s.slug)).toEqual(['lounge']);
    expect(JSON.stringify(data)).not.toContain(luis.id);
  }));
});
