/**
 * Free services as modules (20261117300000_service_modules, 20261117310000_turnstile_human_pass,
 * 20261117320000_realtime_meetings). Each switch stays off until its keys are saved and goes off when one is removed;
 * the browser only ever gets the public values; posts and comments need a human pass while Turnstile is on; Realtime
 * meetings count usage, warn the Super Admin once and stop at the cap.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, type Db, person, post, spaceId, withDb } from './db';

afterAll(closePool);

const SITE = '0x4AAAAAAAB' + 'c'.repeat(12);
const SECRET = '0x4AAAAAAAB' + 's'.repeat(24);
const TOKEN = 'phc_' + 'A'.repeat(30) + 'b9';
const APP_ID = 'a'.repeat(32);
const APP_SECRET = 'S'.repeat(40);
const WA = 'f'.repeat(32);

async function saveKeys(db: Db, admin: string, keys: Record<string, string>) {
  await db.as(admin);
  for (const [name, value] of Object.entries(keys)) await db.query('select public.save_api_key($1, $2)', [name, value]);
}

type Config = { turnstile: { on: boolean; siteKey: string | null }; posthog: { on: boolean; token: string | null; region: string }; realtime: { on: boolean }; webAnalytics: { on: boolean; token: string | null } };
const config = async (db: Db) => (await db.one<{ c: Config }>('select public.service_config() c')).c;

describe('service modules', () => {
  it('start off, switch on only with their keys, and switch off when a key is removed', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    await db.as(admin.id);
    expect(await db.fails("update public.community_modules set enabled = true where id = 'turnstile'")).toMatch(/Save the Turnstile site key and secret key/);
    expect(await db.fails("update public.community_modules set enabled = true where id = 'posthog'")).toMatch(/Save the PostHog project token/);
    expect(await db.fails("update public.community_modules set enabled = true where id = 'realtime_video'")).toMatch(/Cloudflare Realtime app ID and app secret/);
    // Each key's shape is checked.
    expect(await db.fails("select public.save_api_key('TURNSTILE_SITE_KEY', 'nope')")).toMatch(/starts with 0x/);
    expect(await db.fails("select public.save_api_key('POSTHOG_PROJECT_TOKEN', 'phx_nope')")).toMatch(/starts with phc_/);
    expect(await db.fails("select public.save_api_key('POSTHOG_REGION', 'asia')")).toMatch(/US or EU/);
    expect(await db.fails("select public.save_api_key('CLOUDFLARE_REALTIME_APP_ID', 'short')")).toMatch(/32 letters/);
    await saveKeys(db, admin.id, { TURNSTILE_SITE_KEY: SITE });
    expect(await db.fails("update public.community_modules set enabled = true where id = 'turnstile'")).toMatch(/Save the Turnstile/);
    await saveKeys(db, admin.id, { TURNSTILE_SECRET_KEY: SECRET, POSTHOG_PROJECT_TOKEN: TOKEN, POSTHOG_REGION: 'eu', CLOUDFLARE_REALTIME_APP_ID: APP_ID, CLOUDFLARE_REALTIME_APP_SECRET: APP_SECRET });
    expect(await db.fails("update public.community_modules set enabled = true where id = 'web_analytics'")).toMatch(/Web Analytics site token/);
    await db.query("select public.save_api_key('CLOUDFLARE_WEB_ANALYTICS_TOKEN', $1)", [WA]);
    await db.query("update public.community_modules set enabled = true where id in ('turnstile', 'posthog', 'realtime_video', 'web_analytics')");
    // Visitors get the public values only, never a secret.
    await db.as(null);
    const c = await config(db);
    expect(c).toEqual({ turnstile: { on: true, siteKey: SITE }, posthog: { on: true, token: TOKEN, region: 'eu' }, realtime: { on: true }, webAnalytics: { on: true, token: WA } });
    expect(JSON.stringify(c)).not.toContain(SECRET);
    expect(JSON.stringify(c)).not.toContain(APP_SECRET);
    // Removing a key switches its module off; the others stay on.
    await db.as(admin.id);
    await db.query("select public.remove_api_key('TURNSTILE_SECRET_KEY')");
    await db.as(null);
    expect((await config(db)).turnstile).toEqual({ on: false, siteKey: null });
    expect((await config(db)).posthog.on).toBe(true);
    await db.asOwner();
    expect((await db.one<{ enabled: boolean }>("select enabled from public.community_modules where id = 'turnstile'")).enabled).toBe(false);
  }));

  it('only the Super Admin switches them', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const mod = await person(db, 'Mo Moderator', { role: 'moderator' });
    await saveKeys(db, admin.id, { POSTHOG_PROJECT_TOKEN: TOKEN });
    await db.as(mod.id);
    await db.query("update public.community_modules set enabled = true where id = 'posthog'");
    await db.as(null);
    expect((await config(db)).posthog.on).toBe(false);
  }));
});

describe('Turnstile on posts and comments', () => {
  it('needs a fresh human pass from members while it is on; the team, AI accounts and the server never need one', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const mod = await person(db, 'Mo Moderator', { role: 'moderator' });
    const maya = await person(db, 'Maya Member');
    // Off: nothing changes.
    await db.as(maya.id);
    const first = (await db.one<{ id: string }>("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Hello') returning id", [maya.id])).id;
    expect((await db.one<{ s: { required: boolean } }>('select public.human_check_status() s')).s.required).toBe(false);
    await saveKeys(db, admin.id, { TURNSTILE_SITE_KEY: SITE, TURNSTILE_SECRET_KEY: SECRET });
    await db.query("update public.community_modules set enabled = true where id = 'turnstile'");
    // On: a member needs a pass for posts and comments.
    await db.as(maya.id);
    expect((await db.one<{ s: { required: boolean; validUntil: string | null } }>('select public.human_check_status() s')).s).toEqual({ required: true, validUntil: null });
    expect(await db.fails("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Spam?')", [maya.id])).toMatch(/human_check_needed/);
    expect(await db.fails("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Spam?')", [first, maya.id])).toMatch(/human_check_needed/);
    // Members can't give themselves a pass: only the server can, after Cloudflare said yes.
    expect(await db.fails('select public.grant_human_pass($1)', [maya.id])).toMatch(/permission denied/);
    await db.asService();
    await db.query('select public.grant_human_pass($1, 30)', [maya.id]);
    await db.as(maya.id);
    await db.query("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Real post')", [maya.id]);
    await db.query("insert into public.comments (post_id, author_id, body) values ($1, $2, 'Real comment')", [first, maya.id]);
    expect((await db.one<{ s: { validUntil: string | null } }>('select public.human_check_status() s')).s.validUntil).not.toBeNull();
    // A pass that has run out doesn't count.
    await db.asOwner();
    await db.query("update private.human_passes set expires_at = now() - interval '1 minute' where profile_id = $1", [maya.id]);
    await db.as(maya.id);
    expect(await db.fails("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Later')", [maya.id])).toMatch(/human_check_needed/);
    // Moderators, the Super Admin and the server post as before.
    await db.as(mod.id);
    await db.query("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Team post')", [mod.id]);
    await db.as(admin.id);
    await db.query("insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Admin post')", [admin.id]);
    await post(db, maya, 'Made by the server');
  }));
});

describe('Cloudflare Realtime meetings', () => {
  async function setup(db: Db) {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const member = await person(db, 'Rio Realtime', { tier: 'storyteller' });
    const lounge = await spaceId(db, 'lounge');
    await db.asOwner();
    await db.query('update public.live_settings set meetings_on = true');
    return { admin, member, lounge };
  }

  it('meetings stay on Zoom until Realtime is picked and its module is on with keys', () => withDb(async (db) => {
    const { admin, member, lounge } = await setup(db);
    await db.as(member.id);
    expect((await db.one<{ a: { provider: string } }>('select public.meeting_access($1) a', [lounge])).a.provider).toBe('zoom');
    await db.as(admin.id);
    await db.query(`select public.save_live_settings('{"meetingProvider":"cloudflare_realtime","realtimeMonthlyGbCap":10,"realtimeWarnPercent":50}')`);
    await db.as(member.id);
    expect((await db.one<{ a: { provider: string } }>('select public.meeting_access($1) a', [lounge])).a.provider).toBe('zoom');
    await saveKeys(db, admin.id, { CLOUDFLARE_REALTIME_APP_ID: APP_ID, CLOUDFLARE_REALTIME_APP_SECRET: APP_SECRET });
    await db.query("update public.community_modules set enabled = true where id = 'realtime_video'");
    await db.as(member.id);
    expect((await db.one<{ a: { provider: string } }>('select public.meeting_access($1) a', [lounge])).a.provider).toBe('cloudflare_realtime');
    expect(await db.fails("select public.save_live_settings('{\"meetingProvider\":\"cloudflare_realtime\"}')")).toMatch(/Only the Super Admin/);
    expect(await db.fails('select public.realtime_allowance()')).toMatch(/permission denied/);
    expect(await db.fails('select * from public.meeting_rtc')).toMatch(/permission denied/);
  }));

  it('counts what the server connected, warns the Super Admin once, stops at the cap and only shows peers in the same meeting', () => withDb(async (db) => {
    const { admin, member, lounge } = await setup(db);
    await saveKeys(db, admin.id, { CLOUDFLARE_REALTIME_APP_ID: APP_ID, CLOUDFLARE_REALTIME_APP_SECRET: APP_SECRET });
    await db.query("update public.community_modules set enabled = true where id = 'realtime_video'");
    await db.query(`select public.save_live_settings('{"meetingProvider":"cloudflare_realtime","realtimeMonthlyGbCap":10,"realtimeWarnPercent":50}')`);
    const m = (await db.one<{ id: string }>("select public.schedule_meeting($1, 'Workshop') id", [lounge])).id;
    await db.query('select public.meeting_join($1)', [m]);
    await db.as(member.id);
    await db.query('select public.meeting_join($1)', [m]);
    await db.asService();
    await db.query("insert into public.meeting_rtc (meeting_id, profile_id, publish_session, receive_session, tracks, last_usage_at) values ($1, $2, 'pubAdmin0001', 'recAdmin0001', '{audio,video}', now() - interval '10 minutes'), ($1, $3, 'pubRio000001', 'recRio000001', '{audio,video}', now())", [m, admin.id, member.id]);
    // Each sees the other only.
    const peers = (await db.one<{ p: { profileId: string; sessionId: string; name: string }[] }>('select public.realtime_peers($1, $2) p', [m, member.id])).p;
    expect(peers.map((p) => [p.profileId, p.sessionId])).toEqual([[admin.id, 'pubAdmin0001']]);
    // Each tile is named after the member.
    expect(peers[0]!.name).toBe((await db.one<{ n: string }>('select display_name n from public.profiles where id = $1', [admin.id])).n);
    // Usage is counted on the server from what it connected; the browser's word plays no part.
    await db.query("update public.meeting_rtc set last_usage_at = now() - interval '10 minutes' where profile_id = $1", [admin.id]);
    let u = (await db.one<{ u: { gbUsed: number; atCap: boolean } }>('select public.realtime_settle($1, $2) u', [m, admin.id])).u;
    expect(Number(u.gbUsed)).toBe(0); // nothing connected yet, so 10 minutes in the call count nothing
    // The admin receives 2 video feeds (and their sound). 2 feeds x 60 minutes = 120 feed-minutes = 1.2 GB at 0.6 GB an hour.
    await db.query("select public.realtime_receiving($1, $2, '{0,1,2,3}', '{1,3}', '{}')", [m, admin.id]);
    await db.query("update public.meeting_rtc set last_usage_at = now() - interval '60 minutes' where profile_id = $1", [admin.id]);
    u = (await db.one<{ u: { gbUsed: number; atCap: boolean } }>('select public.realtime_settle($1, $2) u', [m, member.id])).u;
    expect(Number(u.gbUsed)).toBeCloseTo(1.2, 1);
    expect(u.atCap).toBe(false);
    // Closing one video feed: only the other keeps counting. 1 feed x 4 hours = 2.4 GB, 3.6 GB in all.
    await db.query("select public.realtime_receiving($1, $2, '{}', '{}', '{2,3}')", [m, admin.id]);
    await db.query("update public.meeting_rtc set last_usage_at = now() - interval '4 hours' where profile_id = $1", [admin.id]);
    u = (await db.one<{ u: { gbUsed: number; atCap: boolean } }>('select public.realtime_settle($1, $2) u', [m, member.id])).u;
    expect(Number(u.gbUsed)).toBeCloseTo(3.6, 1);
    // A browser that stopped checking in is listed for its feeds to be closed at Cloudflare.
    await db.query("update public.meeting_rtc set last_beat_at = now() - interval '2 minutes' where profile_id = $1", [admin.id]);
    const stale = (await db.one<{ u: { stale: { profileId: string; session: string; mids: string[] }[] } }>('select public.realtime_settle($1, $2) u', [m, member.id])).u.stale;
    expect(stale).toEqual([{ profileId: admin.id, session: 'recAdmin0001', mids: expect.arrayContaining(['0', '1']) }]);
    // Past half of the 10 GB cap: one notice to the Super Admin.
    await db.query("update public.meeting_rtc set last_usage_at = now() - interval '3 hours' where profile_id = $1", [admin.id]);
    await db.query('select public.realtime_settle($1, $2)', [m, member.id]);
    await db.query("update public.meeting_rtc set last_usage_at = now() - interval '1 hour' where profile_id = $1", [admin.id]);
    await db.query('select public.realtime_settle($1, $2)', [m, member.id]);
    await db.asOwner();
    expect(await db.rows("select kind, link from public.notifications where kind = 'usage_alert' and profile_id = $1", [admin.id])).toEqual([{ kind: 'usage_alert', link: '/admin' }]);
    // The cap never goes past the free 1,000 GB.
    await db.as(admin.id);
    await db.query(`select public.save_live_settings('{"realtimeMonthlyGbCap":5000}')`);
    expect(Number((await db.one<{ c: string }>('select realtime_monthly_gb_cap c from public.live_settings')).c)).toBe(1000);
    await db.query(`select public.save_live_settings('{"realtimeMonthlyGbCap":10}')`);
    await db.asService();
    // The cap.
    await db.query("update public.realtime_usage set stream_minutes = 1000");
    await db.asService();
    expect((await db.one<{ a: { atCap: boolean; on: boolean } }>('select public.realtime_allowance() a')).a).toMatchObject({ atCap: true, on: true });
    // Leaving forgets the member's sessions (counted up to then); ending the meeting forgets everyone's.
    await db.asOwner();
    const before = Number((await db.one<{ s: string }>('select stream_minutes s from public.realtime_usage')).s);
    await db.query("update public.meeting_rtc set last_usage_at = now() - interval '30 minutes' where profile_id = $1", [admin.id]);
    await db.as(member.id);
    await db.query('select public.meeting_leave($1)', [m]);
    await db.asOwner();
    expect((await db.rows('select profile_id from public.meeting_rtc where meeting_id = $1', [m])).length).toBe(1);
    expect(Number((await db.one<{ s: string }>('select stream_minutes s from public.realtime_usage')).s) - before).toBeCloseTo(30, 0);
    await db.as(admin.id);
    await db.query('select public.end_meeting($1)', [m]);
    await db.asOwner();
    expect((await db.rows('select 1 from public.meeting_rtc where meeting_id = $1', [m])).length).toBe(0);
    // The Super Admin sees the month's estimate in Admin, Live.
    await db.as(admin.id);
    const usage = (await db.one<{ u: { realtimeAtCap: boolean; realtimeGbThisMonth: number } }>('select public.live_usage() u')).u;
    expect(usage.realtimeAtCap).toBe(true);
  }));
});
