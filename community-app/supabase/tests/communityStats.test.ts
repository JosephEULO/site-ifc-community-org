/** Community at a Glance counts (Joey, 2026-11-15): real members, projects and upcoming events, readable by anyone. */
import { describe, expect, it } from 'vitest';
import { person, withDb } from './db';

describe('community stats', () => {
  it('counts members (not deleted, trashed or AI), projects and upcoming scheduled events', () => withDb(async (db) => {
    await person(db, 'Maya Okafor');
    const gone = await person(db, 'Gone Member');
    await db.asOwner();
    const before = await db.one<{ s: { members: number; projects: number; upcomingEvents: number } }>('select public.community_stats() s');
    await db.query('update public.profiles set deleted_at = now() where id = $1', [gone.id]);
    await db.query("insert into public.events (title, kind, starts_at, location, summary) values ('Future meetup', (select enum_range(null::public.event_kind))[1], now() + interval '3 days', 'Brooklyn', 'A meetup for the whole community'), ('Old meetup', (select enum_range(null::public.event_kind))[1], now() - interval '3 days', 'Brooklyn', 'A meetup that already happened')");
    await db.as(null);
    const after = await db.one<{ s: { members: number; projects: number; upcomingEvents: number } }>('select public.community_stats() s');
    expect(after.s.members).toBe(before.s.members - 1);
    expect(after.s.upcomingEvents).toBe(before.s.upcomingEvents + 1);
    expect(after.s.projects).toBe(before.s.projects);
  }));
});
