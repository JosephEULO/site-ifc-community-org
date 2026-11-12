/**
 * Milestone 4 (media): storage buckets and their rules, pictures on posts, the Super Admin's Stream
 * videos and the allowed video sites. Storage rows are written the way Supabase Storage writes them:
 * as the signed-in user, so the rules on storage.objects decide. Files the Edge Function writes (with
 * the service role) are made as the database owner here.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, makeSpace, person, withDb, type Db, type Person } from './db';

afterAll(closePool);

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
const TEN_MB = 10 * 1024 * 1024;
let n = 0;
const fileId = () => `file${String(++n).padStart(6, '0')}x`;

/** On a Supabase stack, direct deletes from storage tables need this switch; plain PostgreSQL ignores it. */
async function allowDeletes(db: Db) {
  await db.query("select set_config('storage.allow_delete_query', 'true', true)");
}

/** Upload as whoever the connection is signed in as. */
function upload(db: Db, bucket: string, name: string, metadata: Record<string, unknown> | null = { size: 250_000, mimetype: 'image/jpeg' }) {
  return db.query('insert into storage.objects (bucket_id, name, metadata) values ($1, $2, $3)', [bucket, name, metadata]);
}

/** A file written by the Edge Function (service role). */
async function serverFile(db: Db, bucket: string, name: string) {
  await db.asOwner();
  await db.query("insert into storage.objects (bucket_id, name, metadata) values ($1, $2, '{\"size\": 120000, \"mimetype\": \"image/webp\"}')", [bucket, name]);
}

async function canRead(db: Db, who: string | null, bucket: string, name: string): Promise<boolean> {
  await db.as(who);
  return (await db.rows('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, name])).length === 1;
}

async function deletes(db: Db, who: string, bucket: string, name: string): Promise<boolean> {
  await db.as(who);
  await allowDeletes(db);
  return ((await db.query('delete from storage.objects where bucket_id = $1 and name = $2', [bucket, name])).rowCount ?? 0) === 1;
}

describe('storage buckets', () => {
  it('are images only, 10 MB each, and only banners and pictures are public', () => withDb(async (db) => {
    const buckets = await db.rows<{ id: string; public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      "select id, public, file_size_limit::text, allowed_mime_types from storage.buckets where id in ('incoming', 'post-images', 'portfolio', 'pictures', 'originals') order by id");
    expect(buckets.map((b) => [b.id, b.public])).toEqual([['incoming', false], ['originals', false], ['pictures', true], ['portfolio', false], ['post-images', false]]);
    for (const b of buckets) {
      expect(Number(b.file_size_limit)).toBe(TEN_MB);
      expect([...b.allowed_mime_types].sort()).toEqual([...IMAGE_TYPES].sort());
      expect(b.allowed_mime_types.some((t) => t.startsWith('audio/') || t.startsWith('video/'))).toBe(false);
    }
  }));
});

describe('uploading (plan 2f)', () => {
  it('members upload their own images into their own folder, and nowhere else', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');

    await db.as(maya.id);
    await upload(db, 'incoming', `${maya.id}/post/${fileId()}.jpg`);
    await upload(db, 'incoming', `${maya.id}/portfolio/${fileId()}.png`);
    await upload(db, 'incoming', `${maya.id}/picture/profile/${maya.id}/avatar/${fileId()}.webp`);
    await upload(db, 'incoming', `${maya.id}/picture/profile/${maya.id}/banner/${fileId()}.avif`);

    // Someone else's folder, someone else's profile, made-up purposes and odd names are all refused.
    expect(await db.fails('insert into storage.objects (bucket_id, name) values ($1, $2)', ['incoming', `${luis.id}/post/${fileId()}.jpg`])).toMatch(/row-level security/);
    expect(await db.fails('insert into storage.objects (bucket_id, name) values ($1, $2)', ['incoming', `${maya.id}/picture/profile/${luis.id}/avatar/${fileId()}.jpg`])).toMatch(/row-level security/);
    expect(await db.fails('insert into storage.objects (bucket_id, name) values ($1, $2)', ['incoming', `${maya.id}/reel/${fileId()}.jpg`])).toMatch(/row-level security/);
    // Video stills are for the Super Admin, who alone posts video.
    expect(await db.fails('insert into storage.objects (bucket_id, name) values ($1, $2)', ['incoming', `${maya.id}/poster/${fileId()}.jpg`])).toMatch(/row-level security/);
    expect(await db.fails('insert into storage.objects (bucket_id, name) values ($1, $2)', ['incoming', `${maya.id}/post/../${fileId()}.jpg`])).toMatch(/row-level security/);
    expect(await db.fails('insert into storage.objects (bucket_id, name) values ($1, $2)', ['incoming', `${maya.id}/picture/profile/${maya.id}/cover/${fileId()}.jpg`])).toMatch(/row-level security/);

    // The buckets people read from are written only by the Edge Function.
    for (const [bucket, name] of [['post-images', `${maya.id}/${fileId()}.webp`], ['portfolio', `${maya.id}/${fileId()}.webp`],
      ['pictures', `profile/${maya.id}/avatar/800/${fileId()}.webp`], ['originals', `post-images/${maya.id}/${fileId()}.jpg`]] as const) {
      expect(await db.fails('insert into storage.objects (bucket_id, name) values ($1, $2)', [bucket, name])).toMatch(/row-level security/);
    }

    // Signed-out visitors upload nothing.
    await db.as(null);
    expect(await db.fails('insert into storage.objects (bucket_id, name) values ($1, $2)', ['incoming', `${maya.id}/post/${fileId()}.jpg`])).toMatch(/row-level security|permission denied/);
  }));

  it('banners and pictures follow who may change them: moderators, Space moderators and the Super Admin', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Diaz');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const space = await makeSpace(db, 'crew-call', 'members');
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, rosa.id]);
    const event = (await db.one<{ id: string }>(
      "insert into public.events (title, kind, starts_at, location, summary, space_id, created_by) values ('Night shoot', 'workshop', now() + interval '3 days', 'Newark', 'Lighting a night exterior on a budget.', null, $1) returning id",
      [maya.id])).id;

    const may = async (who: Person, kind: string, owner: string, slot = 'banner') => {
      await db.as(who.id);
      const name = `${who.id}/picture/${kind}/${owner}/${slot}/${fileId()}.jpg`;
      await db.query('savepoint up');
      try { await upload(db, 'incoming', name); await db.query('release savepoint up'); return true; } catch { await db.query('rollback to savepoint up'); return false; }
    };

    expect(await may(maya, 'space', space)).toBe(false);
    expect(await may(rosa, 'space', space)).toBe(true); // the Space's own moderator
    expect(await may(sam, 'space', space, 'avatar')).toBe(true); // community moderator
    expect(await may(maya, 'event', event)).toBe(true); // the event's creator
    expect(await may(rosa, 'event', event)).toBe(false);
    expect(await may(sam, 'profile', maya.id, 'avatar')).toBe(true); // moderators can change any member's picture
    expect(await may(rosa, 'profile', maya.id, 'avatar')).toBe(false);
    expect(await may(sam, 'site', 'home_banner')).toBe(false); // the site's own banners: Super Admin only
    expect(await may(joseph, 'site', 'home_banner')).toBe(true);
    expect(await may(joseph, 'site', 'somewhere_else')).toBe(false);
  }));

  it('refuse anything over 10 MB and anything that isn’t an image, video included, even from the Super Admin', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });

    await db.as(maya.id);
    await upload(db, 'incoming', `${maya.id}/post/${fileId()}.jpg`, { size: TEN_MB, mimetype: 'image/jpeg' }); // exactly 10 MB is fine
    expect(await db.fails('insert into storage.objects (bucket_id, name, metadata) values ($1, $2, $3)',
      ['incoming', `${maya.id}/post/${fileId()}.jpg`, { size: TEN_MB + 1, mimetype: 'image/jpeg' }])).toMatch(/row-level security/);
    expect(await db.fails('insert into storage.objects (bucket_id, name, metadata) values ($1, $2, $3)',
      ['incoming', `${maya.id}/post/${fileId()}.jpg`, { size: 1000, mimetype: 'audio/mpeg' }])).toMatch(/row-level security/);
    for (const ext of ['mp3', 'wav', 'mp4', 'mov', 'webm', 'pdf', 'svg', 'html']) {
      expect(await db.fails('insert into storage.objects (bucket_id, name, metadata) values ($1, $2, null)', ['incoming', `${maya.id}/post/${fileId()}.${ext}`])).toMatch(/row-level security/);
    }

    // Video files never go into storage, not even the Super Admin's: they go to Cloudflare Stream.
    await db.as(joseph.id);
    await upload(db, 'incoming', `${joseph.id}/poster/${fileId()}.jpg`); // a still for a video is fine
    expect(await db.fails('insert into storage.objects (bucket_id, name, metadata) values ($1, $2, $3)',
      ['incoming', `${joseph.id}/post/${fileId()}.mp4`, { size: 5_000_000, mimetype: 'video/mp4' }])).toMatch(/row-level security/);
    expect(await db.fails('insert into storage.objects (bucket_id, name, metadata) values ($1, $2, $3)',
      ['incoming', `${joseph.id}/post/${fileId()}.jpg`, { size: 5_000_000, mimetype: 'video/mp4' }])).toMatch(/row-level security/);
  }));

  it('members can’t add a Stream video; the Super Admin can, and it is logged', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const uid = 'a'.repeat(32);

    for (const who of [maya, sam]) {
      await db.as(who.id);
      expect((await db.one<{ ok: boolean }>('select public.can_upload_video() as ok')).ok).toBe(false);
      expect(await db.fails("insert into public.stream_videos (uid, title) values ($1, 'My clip')", [uid])).toMatch(/row-level security/);
    }
    await db.as(null);
    expect(await db.fails('select public.can_upload_video()')).toMatch(/permission denied/);

    await db.as(joseph.id);
    expect((await db.one<{ ok: boolean }>('select public.can_upload_video() as ok')).ok).toBe(true);
    await db.query("insert into public.stream_videos (uid, title, captions) values ($1, 'Rough Cuts recap', '[{\"language\": \"en\", \"label\": \"English\"}]')", [uid]);
    expect(await db.fails("insert into public.stream_videos (uid, title) values ('not-a-stream-id', 'Bad')")).toMatch(/check constraint/);
    const log = await db.rows<{ summary: string }>("select summary from public.audit_log where area = 'content' and actor_id = $1", [joseph.id]);
    expect(log.map((l) => l.summary)).toContain('Uploaded the video Rough Cuts recap');

    // Only the Super Admin sees a video until a post shows it.
    await db.as(maya.id);
    expect(await db.rows('select 1 from public.stream_videos')).toHaveLength(0);
    expect((await db.one<{ ok: boolean }>('select public.can_play_video($1) as ok', [uid])).ok).toBe(false);
    await db.as(joseph.id);
    await db.query("insert into public.posts (author_id, visibility, body, media) values ($1, 'members', 'Recap', $2)",
      [joseph.id, { kind: 'video', still: { from: '#111', to: '#000', alt: 'Recap' }, durationSec: 90, captions: true, alt: 'Recap', streamUid: uid }]);
    await db.as(maya.id);
    expect((await db.one<{ ok: boolean }>('select public.can_play_video($1) as ok', [uid])).ok).toBe(true);
    await db.as(null);
    expect((await db.one<{ ok: boolean }>('select public.can_play_video($1) as ok', [uid])).ok).toBe(false); // members-only post
  }));
});

describe('reading private media through signed links', () => {
  it('originals: only the Super Admin', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const original = `post-images/${maya.id}/${fileId()}.jpg`;
    await serverFile(db, 'originals', original);

    expect(await canRead(db, joseph.id, 'originals', original)).toBe(true);
    expect(await canRead(db, maya.id, 'originals', original)).toBe(false); // not even the member who uploaded it
    expect(await canRead(db, sam.id, 'originals', original)).toBe(false);
    expect(await canRead(db, null, 'originals', original)).toBe(false);
    expect(await deletes(db, maya.id, 'originals', original)).toBe(false);
    expect(await deletes(db, joseph.id, 'originals', original)).toBe(true);
  }));

  it('post pictures: the author, then whoever can see a post that shows them', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const rosa = await person(db, 'Rosa Diaz');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const id = fileId();
    const webp = `${maya.id}/${id}.webp`;
    const avif = `${maya.id}/${id}.avif`;
    await serverFile(db, 'post-images', webp);
    await serverFile(db, 'post-images', avif);

    // Before any post shows it: only its author.
    expect(await canRead(db, maya.id, 'post-images', webp)).toBe(true);
    expect(await canRead(db, luis.id, 'post-images', webp)).toBe(false);
    expect(await canRead(db, null, 'post-images', webp)).toBe(false);

    // A members-only post: members can get a link (WebP and its AVIF copy), visitors can't.
    await db.as(maya.id);
    const media = { kind: 'images', items: [{ still: { from: '#111', to: '#000', alt: 'Set' }, path: webp, alt: 'The set at night' }] };
    const p = (await db.one<{ id: string }>("insert into public.posts (author_id, visibility, body, media) values ($1, 'members', 'Night shoot', $2) returning id", [maya.id, media])).id;
    expect(await canRead(db, luis.id, 'post-images', webp)).toBe(true);
    expect(await canRead(db, luis.id, 'post-images', avif)).toBe(true);
    expect(await canRead(db, null, 'post-images', webp)).toBe(false);

    // Hidden: only those who can moderate it (and its author).
    await db.as(sam.id);
    await db.query("update public.posts set hidden_at = now() where id = $1", [p]);
    expect(await canRead(db, luis.id, 'post-images', webp)).toBe(false);
    expect(await canRead(db, sam.id, 'post-images', webp)).toBe(true);
    expect(await canRead(db, maya.id, 'post-images', webp)).toBe(true);

    // In a private Space: its members only.
    const priv = await makeSpace(db, 'writers-room', 'private');
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2), ($1, $3)', [priv, maya.id, rosa.id]);
    const id2 = fileId();
    await serverFile(db, 'post-images', `${maya.id}/${id2}.webp`);
    await db.as(maya.id);
    await db.query("insert into public.posts (author_id, space_id, visibility, body, media) values ($1, $2, 'space', 'Pages', $3)",
      [maya.id, priv, { kind: 'images', items: [{ path: `${maya.id}/${id2}.webp`, alt: 'Script pages' }] }]);
    expect(await canRead(db, rosa.id, 'post-images', `${maya.id}/${id2}.webp`)).toBe(true);
    expect(await canRead(db, luis.id, 'post-images', `${maya.id}/${id2}.webp`)).toBe(false);

    // A picture on a post stays until the post goes; one on no post can be deleted by its author.
    expect(await deletes(db, maya.id, 'post-images', webp)).toBe(false);
    const spare = `${maya.id}/${fileId()}.webp`;
    await serverFile(db, 'post-images', spare);
    expect(await deletes(db, luis.id, 'post-images', spare)).toBe(false);
    expect(await deletes(db, maya.id, 'post-images', spare)).toBe(true);
  }));

  it('posts can only show the author’s own uploads, never outside addresses', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const theirs = `${luis.id}/${fileId()}.webp`;
    await serverFile(db, 'post-images', theirs);
    await db.as(maya.id);
    const insert = (media: unknown) => db.fails("insert into public.posts (author_id, visibility, body, media) values ($1, 'public', 'Look', $2)", [maya.id, media]);
    expect(await insert({ kind: 'images', items: [{ path: theirs, alt: 'Not mine' }] })).toMatch(/one you uploaded/);
    expect(await insert({ kind: 'images', items: [{ src: 'https://tracker.example/pixel.gif', alt: 'Pixel' }] })).toMatch(/uploaded here/);
    expect(await insert({ kind: 'project', projectTitle: 'Short', stage: 'Production', still: { from: '#111', to: '#000', alt: 'x' }, src: 'https://evil.example/clip.mp4' })).toMatch(/uploaded here/);
    expect(await insert({ kind: 'images', items: [] })).toMatch(/1 to 4 images/);
    expect(await insert({ kind: 'embed', url: 'https://evil.example' })).toMatch(/can’t be used/);
    // Linking someone else's private picture would leak it, so the rules above matter: Luis's file stays his.
    expect(await canRead(db, maya.id, 'post-images', theirs)).toBe(false);
  }));

  it('portfolio stills: whoever may see the member’s full profile', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const still = `${maya.id}/${fileId()}.webp`;
    await serverFile(db, 'portfolio', still);

    expect(await canRead(db, maya.id, 'portfolio', still)).toBe(true);
    expect(await canRead(db, luis.id, 'portfolio', still)).toBe(true); // profiles are for members by default
    expect(await canRead(db, null, 'portfolio', still)).toBe(false);
    await db.asOwner();
    await db.query("update public.account_settings set profile_visible_to = 'everyone' where profile_id = $1", [maya.id]);
    expect(await canRead(db, null, 'portfolio', still)).toBe(true);
    expect(await deletes(db, luis.id, 'portfolio', still)).toBe(false);
    expect(await deletes(db, maya.id, 'portfolio', still)).toBe(true);
  }));
});

describe('banners and pictures (public bucket)', () => {
  it('anyone can see them; only who may change a picture deletes it', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const rosa = await person(db, 'Rosa Diaz');
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const space = await makeSpace(db, 'crew-call', 'members');
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [space, rosa.id]);
    const avatar = `profile/${maya.id}/avatar/800/${fileId()}.webp`;
    const banner = `space/${space}/banner/2400/${fileId()}.webp`;
    await serverFile(db, 'pictures', avatar);
    await serverFile(db, 'pictures', banner);

    expect(await canRead(db, null, 'pictures', avatar)).toBe(true);
    expect(await deletes(db, luis.id, 'pictures', avatar)).toBe(false);
    expect(await deletes(db, rosa.id, 'pictures', avatar)).toBe(false);
    expect(await deletes(db, luis.id, 'pictures', banner)).toBe(false);
    expect(await deletes(db, rosa.id, 'pictures', banner)).toBe(true);
    expect(await deletes(db, sam.id, 'pictures', avatar)).toBe(true);
  }));
});

describe('video and audio links', () => {
  const fixture = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/video-links.json'), 'utf8')) as { allowed: [string, string][]; refused: string[] };

  it('the database knows the same allowed sites as the app', () => withDb(async (db) => {
    await db.as(null);
    for (const [url, site] of fixture.allowed) {
      expect((await db.one<{ site: string | null }>('select public.video_link_site($1) as site', [url])).site, url).toBe(site);
    }
    for (const url of fixture.refused) {
      expect((await db.one<{ site: string | null }>('select public.video_link_site($1) as site', [url])).site, url).toBeNull();
    }
  }));
});

describe('undo', () => {
  it('leaves files alone: a bucket with files in it is kept', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await serverFile(db, 'pictures', `profile/${maya.id}/avatar/800/${fileId()}.webp`);
    await db.query(readFileSync(join(import.meta.dirname, '../rollbacks/20261112101800_media_storage.down.sql'), 'utf8'));
    const left = await db.rows<{ id: string }>("select id from storage.buckets where id in ('incoming', 'post-images', 'portfolio', 'pictures', 'originals') order by id");
    expect(left.map((b) => b.id)).toEqual(['pictures']);
  }));
});
