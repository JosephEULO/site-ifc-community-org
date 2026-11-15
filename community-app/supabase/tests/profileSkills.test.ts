/**
 * Skills, separate from roles (Joey, 2026-11-15). Members list what they can do; moderators and the Super Admin can
 * change them (logged); the directory filters and searches by skill, but only on profiles the searcher can see in full.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

describe('profile skills', () => {
  it('the member saves skills, tidied; everyone who sees the profile gets them; bad lists are refused', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    await db.as(maya.id);
    await db.query('select public.save_profile_skills($1, $2)', [maya.id, ['  Steadicam ', 'Color   grading', 'steadicam', '', 'Drone pilot (licensed)']]);
    await db.as(rosa.id);
    const page = await db.one<{ p: { profile: { skills: string[] } } }>('select public.profile_page($1) p', [maya.handle]);
    expect(page.p.profile.skills).toEqual(['Steadicam', 'Color grading', 'Drone pilot (licensed)']);
    expect(await db.fails('select public.save_profile_skills($1, $2)', [maya.id, ['Editing']])).toMatch(/only change your own skills/);
    await db.as(maya.id);
    expect(await db.fails('select public.save_profile_skills($1, $2)', [maya.id, Array.from({ length: 26 }, (_, i) => `Skill ${i}`)])).toMatch(/Up to 25 skills/);
    expect(await db.fails('select public.save_profile_skills($1, $2)', [maya.id, ['x'.repeat(41)]])).toMatch(/up to 40 characters/);
    expect(await db.fails("update public.profiles set skills = array['A', 'a'] where id = $1", [maya.id])).toMatch(/profiles_skills_valid/);
  }));

  it('moderators change a member’s skills, logged once per real change', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    await db.as(sam.id);
    await db.query('select public.save_profile_skills($1, $2)', [maya.id, ['Handheld']]);
    await db.query('select public.save_profile_skills($1, $2)', [maya.id, ['Handheld']]);
    await db.asOwner();
    const log = await db.rows<{ summary: string; detail: string; after: { skills: string[] } }>("select summary, detail, after from public.audit_log where detail = 'Changed their skills'");
    expect(log).toHaveLength(1);
    expect(log[0]!.summary).toBe("Edited Maya Okafor's profile");
    expect(log[0]!.after.skills).toEqual(['Handheld']);
  }));

  it('the directory filters and searches by skill', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado');
    await db.as(maya.id);
    await db.query('select public.save_profile_skills($1, $2)', [maya.id, ['Steadicam', 'Color grading']]);
    await db.as(rosa.id);
    await db.query('select public.save_profile_skills($1, $2)', [rosa.id, ['Color grading']]);
    const names = async (sql: string, args: unknown[]) => ((await db.one<{ r: { display_name: string }[] }>(sql, args)).r ?? []).map((m) => m.display_name).sort();
    expect(await names('select public.find_members(skill => $1) r', ['steadi'])).toEqual(['Maya Okafor']);
    expect(await names('select public.find_members(skill => $1) r', ['Color grading'])).toEqual(['Maya Okafor', 'Rosa Delgado']);
    expect(await names('select public.find_members(query => $1) r', ['steadicam'])).toEqual(['Maya Okafor']);
  }));
});
