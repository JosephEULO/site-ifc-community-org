/**
 * Each guide's "AI" tag has an on/off switch (Joey, 2026-11-14): on for every guide by default, changed only by the
 * Super Admin through save_guide, and carried on every card that already says is_ai.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

describe('guide AI tag switch', () => {
  it('is on by default, the Super Admin can turn it off and on, and cards and the guide page follow it', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    await db.as(joey.id);
    const id = (await db.one<{ id: string }>('select public.save_guide(null, $1) id', [{ name: 'Reel Guide' }])).id;
    const profile = async () => { await db.asOwner(); return db.one<{ id: string; handle: string; ai_tag: boolean }>('select p.id, p.handle, p.ai_tag from public.profiles p join public.guides g on g.profile_id = p.id where g.id = $1', [id]); };
    expect((await profile()).ai_tag).toBe(true);
    await db.as(joey.id);
    const listed = async () => (await db.one<{ g: { id: string; aiTagOn: boolean }[] }>('select public.guides_admin() g')).g.find((x) => x.id === id)!;
    expect((await listed()).aiTagOn).toBe(true);
    await db.query('select public.save_guide($1, $2)', [id, { aiTagOn: false }]);
    expect((await profile()).ai_tag).toBe(false);
    await db.as(joey.id);
    expect((await listed()).aiTagOn).toBe(false);
    // Other changes leave it alone.
    await db.query('select public.save_guide($1, $2)', [id, { bio: 'An AI guide for the Collective.' }]);
    expect((await profile()).ai_tag).toBe(false);
    const { id: pid, handle } = await profile();
    // The card members see says it is still an AI account, with the tag off.
    await db.as(maya.id);
    const card = (await db.one<{ c: { is_ai: boolean; ai_tag: boolean } }>('select private.member_card(p) c from public.profiles p where p.id = $1', [pid])).c;
    expect(card).toMatchObject({ is_ai: true, ai_tag: false });
    expect((await db.one<{ g: { aiTagOn: boolean } | null }>('select public.guide_profile($1) g', [handle])).g?.aiTagOn).toBe(false);
    await db.as(joey.id);
    await db.query('select public.save_guide($1, $2)', [id, { aiTagOn: true }]);
    expect((await profile()).ai_tag).toBe(true);
  }));

  it('nobody else can change it, not even by writing to the profile', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { role: 'super_admin' });
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    await db.as(joey.id);
    const id = (await db.one<{ id: string }>('select public.save_guide(null, $1) id', [{ name: 'Reel Guide' }])).id;
    await db.as(sam.id);
    expect(await db.fails('select public.save_guide($1, $2)', [id, { aiTagOn: false }])).toMatch(/Only the Super Admin/);
    // A member writing to their own row can't flip it either (it means nothing there, but stays put).
    await db.query('update public.profiles set ai_tag = false where id = $1', [sam.id]);
    await db.asOwner();
    expect((await db.one<{ t: boolean }>('select ai_tag t from public.profiles where id = $1', [sam.id])).t).toBe(true);
    expect((await db.one<{ t: boolean }>('select p.ai_tag t from public.profiles p join public.guides g on g.profile_id = p.id where g.id = $1', [id])).t).toBe(true);
  }));
  it('a guide email carries the tag setting, so the email can drop the AI wording when it is off', () => withDb(async (db) => {
    const joey = await person(db, 'Joey Eulo', { role: 'super_admin' });
    const nia = await person(db, 'Nia Brooks');
    await db.asOwner();
    await db.query('update public.guide_settings set guide_on = true');
    const def = (await db.one<{ id: string }>('select id from public.guides where is_default')).id;
    await db.as(joey.id);
    await db.query('select public.save_guide($1, $2)', [def, { aiTagOn: false }]);
    await db.asOwner();
    const job = Number((await db.one<{ id: string }>("insert into public.guide_jobs (kind, dedupe_key, target_profile_id, data) values ('welcome_email', 'we-tag', $1, '{}') returning id", [nia.id])).id);
    await db.asService();
    await db.one('select public.guide_claim_jobs(5) r');
    expect((await db.one<{ r: string }>('select public.guide_store_output($1, $2, 0, 0) r', [job, 'Hi Nia, welcome to the Collective.'])).r).toBe('done');
    await db.asOwner();
    const data = (await db.one<{ d: { guideName: string; guideAiTag: boolean } }>('select data d from public.email_outbox where profile_id = $1', [nia.id])).d;
    expect(data).toMatchObject({ guideName: 'Community guide', guideAiTag: false });
  }));
});
