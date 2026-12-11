/** Card layouts (Joey, 2026-11-15): each member's order of cards is kept on their own account, and only theirs. */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

describe('card layouts', () => {
  it('a member saves and resets their own Home order; bad layouts are refused; others never see it', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    await db.as(maya.id);
    const order = { middle: ['your-spaces', 'featured-projects'], right: ['lab-card', 'featured-members'] };
    await db.query('select public.save_card_layout($1, $2)', ['home', JSON.stringify(order)]);
    expect((await db.one<{ c: unknown }>('select card_layouts c from public.account_settings where profile_id = $1', [maya.id])).c).toEqual({ home: order });
    expect(await db.fails('select public.save_card_layout($1, $2)', ['home', JSON.stringify({ sideways: ['x'] })])).toMatch(/can't be saved/);
    expect(await db.fails('select public.save_card_layout($1, $2)', ['home', JSON.stringify({ middle: ['<script>'] })])).toMatch(/can't be saved/);
    expect(await db.fails('select public.save_card_layout($1, $2)', ['profile', JSON.stringify({ middle: [] })])).toMatch(/can't be/);
    await db.as(luis.id);
    expect(await db.rows('select card_layouts from public.account_settings where profile_id = $1', [maya.id])).toHaveLength(0);
    await db.as(maya.id);
    await db.query('select public.save_card_layout($1, null)', ['home']);
    expect((await db.one<{ c: unknown }>('select card_layouts c from public.account_settings where profile_id = $1', [maya.id])).c).toEqual({});
  }));
});
