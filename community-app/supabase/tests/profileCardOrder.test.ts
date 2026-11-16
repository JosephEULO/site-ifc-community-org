/**
 * Profile card order (Joey, Nov 16: "Yes, draggable", file 57): the member, moderators and the Super Admin set the
 * order of the Overview cards; everyone who sees the full profile gets it; staff changes are logged.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

const order = { main: ['projects', 'about', 'work'], side: ['links', 'glance', 'roles'] };

describe('profile card order', () => {
  it('saves the member’s order, shows it to other members, and resets to the usual one', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    await db.as(maya.id);
    await db.query('select public.save_profile_card_order($1, $2)', [maya.id, order]);
    await db.as(theo.id);
    const page = (await db.one<{ p: { profile: { card_order: unknown } } }>('select public.profile_page($1) p', [maya.handle])).p;
    expect(page.profile.card_order).toEqual(order);
    await db.as(maya.id);
    await db.query("select public.save_profile_card_order($1, '{}'::jsonb)", [maya.id]);
    await db.asOwner();
    expect(await db.one('select card_order from public.profiles where id = $1', [maya.id])).toEqual({ card_order: {} });
  }));

  it('refuses another member, a card missing or repeated, and logs a moderator’s change', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(theo.id);
    expect(await db.fails('select public.save_profile_card_order($1, $2)', [maya.id, order])).toMatch(/only arrange your own/);
    await db.as(maya.id);
    expect(await db.fails('select public.save_profile_card_order($1, $2)', [maya.id, { main: ['about', 'about', 'work'], side: ['links', 'glance', 'roles'] }])).toMatch(/Every card has to appear once/);
    expect(await db.fails('select public.save_profile_card_order($1, $2)', [maya.id, { main: ['about', 'work'], side: ['links', 'glance', 'roles'] }])).toMatch(/Every card/);
    await db.as(mod.id);
    await db.query('select public.save_profile_card_order($1, $2)', [maya.id, order]);
    await db.asOwner();
    expect(await db.rows("select summary, detail from public.audit_log where target_id = $1 and detail = 'Changed the card order'", [maya.id]))
      .toEqual([{ summary: "Edited Maya Okafor's profile", detail: 'Changed the card order' }]);
  }));
});
