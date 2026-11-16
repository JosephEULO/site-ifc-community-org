/**
 * Rich text on the server (plan, section 2e): the database cleans what is saved, refuses links the app
 * would never make, counts length on the words people see, and knows the same players as the app.
 */
import { describe, expect, it } from 'vitest';
import { makeSpace, person, post, withDb } from './db';

describe('rich text saved through the API', () => {
  it('strips invisible and control characters and normalises line endings', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    const row = await db.one<{ body: string }>(
      "insert into public.posts (author_id, visibility, body) values ($1, 'public', $2) returning body",
      [maya.id, '  Hello​ there\r\nsee [the ‮site](https://example.com)\u0007\tnow  '],
    );
    expect(row.body).toBe('Hello there\nsee [the site](https://example.com) now');
  }));

  it('refuses links that are not web or email addresses, or carry a password', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const id = await post(db, maya, 'First words');
    await db.as(maya.id);
    for (const bad of ['[x](javascript:alert(1))', '[x](data:text/html,hi)', '[x](https://user:pw@evil.example)', '[x](ftp://files.example)']) {
      expect(await db.fails("insert into public.posts (author_id, visibility, body) values ($1, 'public', $2)", [maya.id, bad])).toMatch(/Links must be web addresses/);
      expect(await db.fails('update public.posts set body = $2 where id = $1', [id, bad])).toMatch(/Links must be web addresses/);
      expect(await db.fails('insert into public.comments (post_id, author_id, body) values ($1, $2, $3)', [id, maya.id, bad])).toMatch(/Links must be web addresses/);
    }
    // What the app sends for those: escaped, so plain text. And safe links pass.
    for (const ok of ['\\[x\\](javascript:alert(1))', '[the call sheet](https://example.com/a) and [me](mailto:maya@example.com)', '<script>alert(1)</script>']) {
      await db.query("insert into public.posts (author_id, visibility, body) values ($1, 'public', $2)", [maya.id, ok]);
    }
  }));

  it('counts length on the words people see, with the app’s limits', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const id = await post(db, maya, 'First words');
    await db.as(maya.id);
    const bold = (n: number) => `**${'a'.repeat(n)}**`;
    await db.query("insert into public.posts (author_id, visibility, body) values ($1, 'public', $2)", [maya.id, bold(2000)]);
    expect(await db.fails("insert into public.posts (author_id, visibility, body) values ($1, 'public', $2)", [maya.id, bold(2001)])).toBe('Posts can be up to 2000 characters.');
    await db.query('insert into public.comments (post_id, author_id, body) values ($1, $2, $3)', [id, maya.id, bold(1000)]);
    expect(await db.fails('insert into public.comments (post_id, author_id, body) values ($1, $2, $3)', [id, maya.id, bold(1001)])).toBe('Comments can be up to 1000 characters.');
    await db.query('update public.profiles set bio = $2 where id = $1', [maya.id, bold(2000)]);
    expect(await db.fails('update public.profiles set bio = $2 where id = $1', [maya.id, bold(2001)])).toMatch(/2,?000 characters/);
  }));

  it('checks Space descriptions and event details too', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const space = await makeSpace(db, 'night-shoots', 'members');
    await db.as(joseph.id);
    expect(await db.fails('update public.spaces set description = $2 where id = $1', [space, 'x'.repeat(601)])).toBe('Descriptions can be up to 600 characters.');
    expect(await db.fails('update public.spaces set description = $2 where id = $1', [space, '[x](javascript:go)'])).toMatch(/Links must be web addresses/);
    const row = await db.one<{ description: string }>(
      "insert into public.events (title, kind, starts_at, location, summary, description, created_by) values ('Night shoot', 'meetup', now() + interval '3 days', 'Newark', 'Shooting at night together.', $2, $1) returning description",
      [joseph.id, 'Bring ​gloves'],
    );
    expect(row.description).toBe('Bring gloves');
  }));

  it('leaves server jobs alone apart from cleaning', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.asOwner();
    const row = await db.one<{ body: string }>("insert into public.posts (author_id, visibility, body) values ($1, 'public', $2) returning body", [maya.id, '[x](javascript:go)​']);
    expect(row.body).toBe('[x](javascript:go)');
  }));
});

describe('players from links', () => {
  it('knows the same sites and forms as the app, and nothing else', () => withDb(async (db) => {
    const site = async (url: string) => (await db.one<{ s: string | null }>('select private.player_site($1) as s', [url])).s;
    expect(await site('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s')).toBe('YouTube');
    expect(await site('https://youtu.be/dQw4w9WgXcQ')).toBe('YouTube');
    expect(await site('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('YouTube');
    expect(await site('https://vimeo.com/76979871')).toBe('Vimeo');
    expect(await site('https://soundcloud.com/artist/track-name')).toBe('SoundCloud');
    expect(await site('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC')).toBe('Spotify');
    expect(await site('https://artist.bandcamp.com/album/first-light')).toBe('Bandcamp');
    expect(await site('https://cdn.example.com/score.mp3')).toBe('Media file');
    expect(await site('https://cdn.example.com/cut.webm')).toBe('Media file');
    for (const bad of ['http://cdn.example.com/a.mp3', 'https://example.com/page', 'https://www.youtube.com/watch?v=bad"onload', 'javascript:alert(1)',
      'https://evil.com/youtube.com/watch?v=dQw4w9WgXcQ', 'https://notyoutube.com/watch?v=dQw4w9WgXcQ', 'https://user:pw@vimeo.com/76979871']) {
      expect(await site(bad)).toBeNull();
    }
  }));

  it('only a link alone on its own line, at the top level, becomes a player', () => withDb(async (db) => {
    const players = async (body: string) => (await db.one<{ p: string[] }>('select private.rich_text_players($1) as p', [body])).p;
    expect(await players('Watch:\nhttps://vimeo.com/76979871')).toEqual(['https://vimeo.com/76979871']);
    expect(await players('Watch https://vimeo.com/76979871 now')).toEqual([]);
    expect(await players('> https://vimeo.com/76979871\n- https://vimeo.com/76979871')).toEqual([]);
    expect(await players('https://example.com/page')).toEqual([]);
  }));
});
