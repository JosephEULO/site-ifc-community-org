/**
 * The Community guide is on for everyone (Joey, 2026-11-15): members can't switch off the guide's mentions,
 * introductions or messages from the app. Guide emails still stop through the one-click unsubscribe link.
 */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

describe('Community guide always on', () => {
  it('members save their other settings but cannot change the guide columns', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    await db.query("update public.account_settings set theme = 'light', who_can_tag = 'nobody' where profile_id = $1", [maya.id]);
    for (const col of ['guide_mention', 'guide_introduce', 'guide_message', 'guide_email']) {
      expect(await db.fails(`update public.account_settings set ${col} = false where profile_id = $1`, [maya.id])).toMatch(/permission denied/);
    }
    await db.asOwner();
    const row = await db.one<{ theme: string; who_can_tag: string; guide_mention: boolean; guide_message: boolean }>(
      'select theme, who_can_tag, guide_mention, guide_message from public.account_settings where profile_id = $1', [maya.id]);
    expect(row).toEqual({ theme: 'light', who_can_tag: 'nobody', guide_mention: true, guide_message: true });
  }));
});
