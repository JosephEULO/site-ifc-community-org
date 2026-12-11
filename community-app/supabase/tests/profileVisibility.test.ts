/**
 * Decision 1 (Joey, 2026-11-12): profile pages are for members unless the member chooses "Everyone".
 * Visitors (signed out) always see a profile card (name, handle, picture, roles) wherever a member
 * appears, such as on a public post; the full profile only when its owner made it public. Signed-in
 * members see full profiles. See supabase/migrations/20261112100800_profile_visibility.sql.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, person, post, withDb, type Db, type Person } from './db';

afterAll(closePool);

async function fillProfile(db: Db, who: Person) {
  await db.asOwner();
  await db.query(
    `update public.profiles set pronouns = 'she/her', location = 'Newark, NJ', bio = 'Cinematographer.', open_to_collaborate = true,
       avatar = '{"url": "https://cdn.example/a.webp"}', banner = '{"url": "https://cdn.example/b.webp"}' where id = $1`, [who.id]);
  await db.query("insert into public.profile_roles (profile_id, role_id, rank) values ($1, 'cinematographer', 1)", [who.id]);
}

async function setVisibleTo(db: Db, who: Person, to: 'members' | 'everyone') {
  await db.as(who.id);
  await db.query('update public.account_settings set profile_visible_to = $2 where profile_id = $1', [who.id, to]);
}

const page = async (db: Db, handle: string) => (await db.one<{ page: Record<string, any> | null }>('select public.profile_page($1) as page', [handle])).page;

describe('profile visibility for visitors', () => {
  it('is members-only by default: a visitor reads the card columns and nothing else', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await fillProfile(db, maya);
    await db.as(null);
    expect(await db.one('select id, handle::text, display_name, avatar, platform_role from public.profiles where id = $1', [maya.id]))
      .toEqual({ id: maya.id, handle: maya.handle, display_name: 'Maya Okafor', avatar: { url: 'https://cdn.example/a.webp' }, platform_role: 'member' });
    expect(await db.rows('select role_id from public.profile_roles where profile_id = $1', [maya.id])).toEqual([{ role_id: 'cinematographer' }]);
    for (const column of ['bio', 'location', 'pronouns', 'banner', 'open_to_collaborate', 'tier', 'created_at', 'deleted_at']) {
      expect(await db.fails(`select ${column} from public.profiles where id = $1`, [maya.id])).toMatch(/permission denied/);
    }
    expect(await db.fails('select * from public.profiles')).toMatch(/permission denied/);
  }));

  it('still shows who wrote a public post, by name, handle, picture and roles', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await fillProfile(db, maya);
    await post(db, maya, 'Night shoot this Friday.');
    await db.as(null);
    // The same shape the app's feed asks for: the post with its author's card and roles.
    const rows = await db.rows(
      `select x.body, a.display_name, a.handle::text, a.avatar, (select json_agg(r.role_id) from public.profile_roles r where r.profile_id = a.id) as roles
       from public.posts x join public.profiles a on a.id = x.author_id where x.author_id = $1`, [maya.id]);
    expect(rows).toEqual([{ body: 'Night shoot this Friday.', display_name: 'Maya Okafor', handle: maya.handle, avatar: { url: 'https://cdn.example/a.webp' }, roles: ['cinematographer'] }]);
  }));

  it('gives a visitor the card from profile_page, and says the profile is for members', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await fillProfile(db, maya);
    await db.as(null);
    const seen = await page(db, maya.handle);
    expect(seen).toMatchObject({ full: false, membersOnly: true });
    expect(seen!.profile).toEqual({
      id: maya.id, handle: maya.handle, display_name: 'Maya Okafor', avatar: { url: 'https://cdn.example/a.webp' }, platform_role: 'member',
      profile_roles: [{ role_id: 'cinematographer', rank: 1, display_label: null }],
    });
    expect(await page(db, 'nobody-by-this-name')).toBeNull();
  }));

  it('shows the full profile to visitors once its owner chooses "Everyone", and hides it again when they change back', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await fillProfile(db, maya);
    await setVisibleTo(db, maya, 'everyone');
    await db.as(null);
    const seen = await page(db, maya.handle);
    expect(seen).toMatchObject({ full: true, membersOnly: false });
    expect(seen!.profile).toMatchObject({ bio: 'Cinematographer.', location: 'Newark, NJ', pronouns: 'she/her', banner: { url: 'https://cdn.example/b.webp' }, open_to_collaborate: true });
    // The table itself still gives visitors only the card columns.
    expect(await db.fails('select bio from public.profiles where id = $1', [maya.id])).toMatch(/permission denied/);
    await setVisibleTo(db, maya, 'members');
    await db.as(null);
    expect((await page(db, maya.handle))!.full).toBe(false);
    expect((await page(db, maya.handle))!.profile.bio).toBeUndefined();
  }));

  it('lets a visitor follow an old handle, with the same rule', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await fillProfile(db, maya);
    await db.as(maya.id);
    await db.query("select public.change_handle('mayashoots')");
    await db.as(null);
    const seen = await page(db, maya.handle);
    expect(seen).toMatchObject({ full: false, profile: { handle: 'mayashoots' } });
  }));

  it('never shows a deleted account, even if it had been public', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await fillProfile(db, maya);
    await setVisibleTo(db, maya, 'everyone');
    await db.as(maya.id);
    await db.query('select public.request_account_deletion($1)', [maya.handle]);
    await db.as(null);
    expect(await page(db, maya.handle)).toBeNull();
  }));
});

describe('profile visibility for members', () => {
  it('signed-in members see full profiles, whatever the setting', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    await fillProfile(db, maya);
    await db.as(luis.id);
    expect(await db.one('select bio from public.profiles where id = $1', [maya.id])).toEqual({ bio: 'Cinematographer.' });
    expect(await db.one('select location from public.profile_locations($1)', [[maya.id]])).toEqual({ location: 'Newark, NJ' });
    const seen = await page(db, maya.handle);
    expect(seen).toMatchObject({ full: true, membersOnly: true, profile: { bio: 'Cinematographer.', pronouns: 'she/her' } });
  }));

  it('only the owner changes the setting, and it opens nothing else', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    await db.as(luis.id);
    expect((await db.query("update public.account_settings set profile_visible_to = 'everyone' where profile_id = $1", [maya.id])).rowCount).toBe(0);
    await db.as(null);
    expect((await page(db, maya.handle))!.full).toBe(false);
    expect(await db.fails("update public.account_settings set profile_visible_to = 'everyone' where profile_id = $1", [maya.id])).toMatch(/permission denied/);
    expect(await db.fails('select profile_visible_to from public.account_settings')).toMatch(/permission denied/);
  }));
});
