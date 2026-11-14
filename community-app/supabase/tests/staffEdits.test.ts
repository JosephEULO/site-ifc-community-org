/**
 * Staff edits (Joey, 2026-11-14): moderators and the Super Admin change members' profiles and the words on casting
 * calls, jobs and films, and every edit to someone else's work goes in the Audit log. Sign-in changes are the Super
 * Admin's alone, checked and logged here; the change itself is made by the manage-sign-in server function.
 */
import { describe, expect, it } from 'vitest';
import { type Db, person, withDb } from './db';

const REEL = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const write = (handle: string, over: Record<string, unknown> = {}) => ({
  displayName: 'Maya Okafor', handle, pronouns: 'she/her', location: 'Newark, NJ', bio: 'Cinematographer.',
  openToCollaborate: true, roles: [{ roleId: 'cinematographer', rank: 1 }], ...over,
});
const audit = async (db: Db) => {
  await db.asOwner();
  return db.rows<{ summary: string; detail: string | null; target_kind: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; actor_id: string }>(
    'select summary, detail, target_kind, before, after, actor_id from public.audit_log order by at, id');
};

describe('profile links', () => {
  it('members add website, portfolio, IMDb and social links; each kind points at its own site; staff edits are logged', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const visitor = await person(db, 'Rosa Delgado');
    await db.as(maya.id);
    await db.query('select public.save_profile($1)', [write(maya.handle)]);
    const bad = await db.fails('select public.save_profile($1)', [write(maya.handle, { links: [
      { kind: 'imdb', url: 'https://example.com/me' }, { kind: 'website', url: 'http://maya.example' }, { kind: 'myspace', url: 'https://myspace.com/maya' },
    ] })]);
    expect(bad.split('\n')).toEqual(['The IMDb link needs to be on imdb.com.', 'Use a full address starting with https:// for Website.', 'Choose what each link is.']);
    expect(await db.fails('select public.save_profile($1)', [write(maya.handle, { links: Array.from({ length: 9 }, () => ({ kind: 'website', url: 'https://maya.example' })) })])).toMatch(/up to 8 links/);
    const links = [{ kind: 'website', url: ' https://maya.example ' }, { kind: 'imdb', url: 'https://www.imdb.com/name/nm0000001/' }, { kind: 'instagram', url: '' }];
    await db.query('select public.save_profile($1)', [write(maya.handle, { links })]);
    const kept = [{ kind: 'website', url: 'https://maya.example' }, { kind: 'imdb', url: 'https://www.imdb.com/name/nm0000001/' }];
    await db.as(visitor.id);
    expect((await db.one<{ p: { profile: { links: unknown } } }>('select public.profile_page($1) p', [maya.handle])).p.profile.links).toEqual(kept);
    // Saving without links leaves them as they are; a direct update is checked the same way.
    await db.as(maya.id);
    await db.query('select public.save_profile($1)', [{ ...write(maya.handle), links: undefined }]);
    expect(await db.fails("update public.profiles set links = '[{\"kind\":\"tiktok\",\"url\":\"https://vimeo.com/1\"}]' where id = $1", [maya.id])).toMatch(/TikTok link needs to be on tiktok.com/);
    await db.as(sam.id);
    await db.query('select public.save_profile($1, $2)', [write(maya.handle, { links: [kept[1]] }), maya.id]);
    const log = await audit(db);
    expect(log.map((l) => [l.summary, l.detail])).toEqual([["Edited Maya Okafor's profile", 'Changed the links']]);
    expect(log[0]!.before!.links).toEqual(kept);
  }));
});

describe('portfolio on the server, and the TMDB key', () => {
  it('saves the portfolio by section, keeps sections not sent, drops extra fields and refuses bad shapes', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const visitor = await person(db, 'Rosa Delgado');
    await db.as(maya.id);
    const credits = [{ id: 'tmdb-c1', values: { title: 'Night Shift', role: 'Director of Photography', year: '2025', note: '' }, still: { from: '#000' } }];
    await db.query('select public.save_profile($1)', [write(maya.handle, { portfolio: { 'production-credits': credits, 'equipment': [{ id: 'e1', values: { item: 'FX6' } }] } })]);
    await db.query('select public.save_profile($1)', [write(maya.handle, { portfolio: { 'equipment': [{ id: 'e2', values: { item: 'Alexa Mini' } }] } })]);
    await db.as(visitor.id);
    const page = (await db.one<{ p: { profile: { portfolio: Record<string, unknown> } } }>('select public.profile_page($1) p', [maya.handle])).p.profile.portfolio;
    expect(page).toEqual({
      'production-credits': [{ id: 'tmdb-c1', values: { title: 'Night Shift', role: 'Director of Photography', year: '2025', note: '' } }],
      'equipment': [{ id: 'e2', values: { item: 'Alexa Mini' } }],
    });
    await db.as(maya.id);
    expect(await db.fails('select public.save_profile($1)', [write(maya.handle, { portfolio: { 'Bad Section': [] } })])).toMatch(/can't be read/);
    expect(await db.fails('select public.save_profile($1)', [write(maya.handle, { portfolio: { equipment: [{ id: 'e3', values: { item: 'x'.repeat(2001) } }] } })])).toMatch(/under 2,000 characters/);
    expect(await db.fails('select public.save_profile($1)', [write(maya.handle, { portfolio: { equipment: Array.from({ length: 31 }, (_, i) => ({ id: `e${i}`, values: { item: 'Lens' } })) } })])).toMatch(/up to 30 entries/);
  }));

  it('the import button shows only once a TMDB key is saved, and the key is checked for shape', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    expect((await db.one<{ on: boolean }>('select public.credit_import_on() "on"')).on).toBe(false);
    await db.asOwner();
    expect(await db.rows("select * from private.api_key_rule('TMDB_API_KEY')")).toHaveLength(1);
    expect((await db.one<{ ok: boolean }>("select 'abc' ~ (select pattern from private.api_key_rule('TMDB_API_KEY')) ok")).ok).toBe(false);
    expect((await db.one<{ ok: boolean }>(`select '${'a1'.repeat(16)}' ~ (select pattern from private.api_key_rule('TMDB_API_KEY')) ok`)).ok).toBe(true);
    await db.query("insert into public.api_keys (name, service, vault_id, hint, updated_by) values ('TMDB_API_KEY', 'tmdb', gen_random_uuid(), 'a1a1', $1)", [joey.id]);
    await db.as(maya.id);
    expect((await db.one<{ on: boolean }>('select public.credit_import_on() "on"')).on).toBe(true);
  }));
});

describe('staff edits', () => {
  it('a moderator edits a member’s profile and handle, logged with old and new; never the Super Admin’s', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const joey = await person(db, 'Joey Eulo', { role: 'super_admin' });
    const rosa = await person(db, 'Rosa Delgado');
    await db.as(maya.id);
    await db.query('select public.save_profile($1)', [write(maya.handle)]);
    await db.as(rosa.id);
    expect(await db.fails('select public.save_profile($1, $2)', [write(maya.handle), maya.id])).toMatch(/only edit your own/);
    await db.as(sam.id);
    await db.query('select public.save_profile($1, $2)', [write(maya.handle, { bio: 'Cinematographer and colourist.' }), maya.id]);
    await db.query('select public.change_handle($1, $2)', ['maya-dp', maya.id]);
    // Staff aren't held to the member's 30-day handle limit.
    await db.query('select public.change_handle($1, $2)', ['maya-okafor-dp', maya.id]);
    expect(await db.fails('select public.save_profile($1, $2)', [write(joey.handle, { displayName: 'Hacked' }), joey.id])).toMatch(/only edit your own/);
    await db.asOwner();
    expect(await db.one('select bio, handle::text from public.profiles where id = $1', [maya.id])).toEqual({ bio: 'Cinematographer and colourist.', handle: 'maya-okafor-dp' });
    const log = await audit(db);
    expect(log.map((l) => l.summary)).toEqual(["Edited Maya Okafor's profile", "Changed Maya Okafor's handle", "Changed Maya Okafor's handle"]);
    expect(log[1]!.detail).toBe('@' + maya.handle + ' → @maya-dp');
    expect(log[0]).toMatchObject({ actor_id: sam.id, target_kind: 'member', detail: 'Changed the bio', before: { bio: 'Cinematographer.' }, after: { bio: 'Cinematographer and colourist.' } });
    // The Super Admin edits anyone's; a moderator still can't touch tiers or roles on the table.
    await db.as(joey.id);
    await db.query('select public.save_profile($1, $2)', [write('maya-okafor-dp', { location: 'Jersey City, NJ' }), maya.id]);
    await db.as(sam.id);
    expect(await db.fails("update public.profiles set tier = 'filmmaker' where id = $1", [maya.id])).toMatch(/Only the super-admin/);
    expect(await db.fails("update public.profiles set bio = 'x' where id = $1", [maya.id])).toMatch(/pictures only/);
  }));

  it('moderators edit anyone’s reel links (logged) but only the Super Admin uploads a reel file', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const rosa = await person(db, 'Rosa Delgado');
    await db.as(rosa.id);
    expect(await db.fails("insert into public.profile_reels (profile_id, section, position, video_url, title) values ($1, 'demo-reel', 1, $2, 'Demo reel')", [maya.id, REEL])).toMatch(/row-level security/);
    await db.as(sam.id);
    await db.query("insert into public.profile_reels (profile_id, section, position, video_url, title) values ($1, 'demo-reel', 1, $2, 'Demo reel')", [maya.id, REEL]);
    await db.query("update public.profile_reels set title = 'Demo reel 2026' where profile_id = $1", [maya.id]);
    expect(await db.fails("update public.profile_reels set upload_path = 'reels/x.mp4' where profile_id = $1", [maya.id])).toMatch(/Only Super Admins can upload/);
    expect((await audit(db)).map((l) => l.summary)).toEqual(["Added a reel to Maya Okafor's profile", "Changed a reel on Maya Okafor's profile"]);
  }));

  it('casting calls, jobs and films: the poster, moderators and the Super Admin; staff edits are logged', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { tier: 'filmmaker' });
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const rosa = await person(db, 'Rosa Delgado', { tier: 'filmmaker' });
    await db.as(joey.id);
    const call = { title: 'Lead for Tráfico', roleName: 'Marisol, 30s', description: 'A tired toll collector who sees everything.', paid: true, pay: '$200 a day' };
    const callId = (await db.one<{ id: string }>('select public.save_casting_call(null, $1) id', [call])).id;
    const job = { title: 'Gaffer for Tráfico', kind: 'gig', rate: '$300 a day', description: 'Two nights in Newark, small crew.' };
    const jobId = (await db.one<{ id: string }>('select public.save_job(null, $1) id', [job])).id;
    const filmId = (await db.one<{ id: string }>('select public.submit_insight_film($1) id', [{
      title: 'Tráfico (rough cut)', logline: 'A toll collector sees one car too many.', videoUrl: REEL, runtimeMinutes: 12,
      consentRights: true, consentPeople: true, genre: 'Thriller', format: 'Short', stage: 'Rough cut', director: 'Joey Eulo', versionLabel: 'V1',
      categories: [{ key: 'pacing', rating: true }], questions: [],
    }])).id;
    const edit = { title: 'Tráfico', logline: 'A toll collector sees one car too many.', runtimeMinutes: 13, credits: 'Written and directed by Joey Eulo', feedbackWanted: '', genre: 'Thriller', format: 'Short', stage: 'Fine cut', director: 'Joey Eulo', statement: '' };

    await db.as(rosa.id);
    expect(await db.fails('select public.save_casting_call($1, $2)', [callId, call])).toMatch(/isn't yours/);
    expect(await db.fails('select public.save_job($1, $2)', [jobId, job])).toMatch(/isn't yours/);
    expect(await db.fails('select public.update_film($1, $2)', [filmId, edit])).toMatch(/Only the filmmaker/);

    await db.as(sam.id);
    await db.query('select public.save_casting_call($1, $2)', [callId, { ...call, pay: '$250 a day' }]);
    await db.query('select public.save_job($1, $2)', [jobId, { ...job, rate: '$350 a day' }]);
    await db.query('select public.update_film($1, $2)', [filmId, edit]);
    expect(await db.fails('select public.update_film($1, $2)', [filmId, { ...edit, title: 'T' }])).toMatch(/Give the film a title/);

    await db.as(joey.id);
    await db.query('select public.update_film($1, $2)', [filmId, { ...edit, statement: 'For my mother.' }]);
    await db.asOwner();
    expect(await db.one('select title, runtime_minutes, stage, statement from public.films where id = $1', [filmId])).toEqual({ title: 'Tráfico', runtime_minutes: 13, stage: 'Fine cut', statement: 'For my mother.' });
    const log = await audit(db);
    // The owner's own edit isn't logged; the three staff edits are, with only what changed.
    expect(log.map((l) => [l.summary, l.target_kind])).toEqual([
      ['Edited the casting call Lead for Tráfico', 'casting_call'], ['Edited the job Gaffer for Tráfico', 'job'], ['Edited the film Tráfico (rough cut)', 'film'],
    ]);
    expect(log[0]).toMatchObject({ before: { pay: '$200 a day' }, after: { pay: '$250 a day' }, detail: 'Changed the pay' });
    expect(Object.keys(log[2]!.after!).sort()).toEqual(['credits', 'runtime_minutes', 'stage', 'title']);
  }));

  it('only the Super Admin passes the sign-in check, never for themselves or an AI guide, and each change is logged', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const joey = await person(db, 'Joey Eulo', { role: 'super_admin' });
    await db.as(sam.id);
    expect(await db.fails('select public.check_sign_in_change($1)', [maya.id])).toMatch(/Only the Super Admin/);
    expect(await db.fails("select public.note_sign_in_change($1, 'reset_link')", [maya.id])).toMatch(/Only the Super Admin/);
    await db.as(joey.id);
    expect(await db.fails('select public.check_sign_in_change($1)', [joey.id])).toMatch(/in Settings/);
    await db.query('select public.check_sign_in_change($1)', [maya.id]);
    await db.query("select public.note_sign_in_change($1, 'email', 'maya@old.test', 'Maya@New.test')", [maya.id]);
    await db.query("select public.note_sign_in_change($1, 'reset_link')", [maya.id]);
    const log = await audit(db);
    expect(log.map((l) => l.summary)).toEqual(["Changed Maya Okafor's sign-in email", 'Sent Maya Okafor a password reset link']);
    expect(log[0]).toMatchObject({ before: { email: 'maya@old.test' }, after: { email: 'maya@new.test' }, detail: 'No email was sent to the old address.' });
    await db.as(maya.id);
    expect(await db.fails('select public.check_sign_in_change($1)', [sam.id])).toMatch(/Only the Super Admin/);
  }));
});
