/**
 * Languages module (file 60): each member's language, the Super Admin's settings, the language of what members write,
 * saved translations readable exactly like the original, the daily allowance, and emails/pushes in the member's language.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeSpace, person, post, withDb } from './db';
import { detectLanguage } from '../functions/_shared/translate';

const SAMPLES = [
  'Hola a todos, busco un director de fotografía para un cortometraje en Madrid. ¿Alguien disponible en enero?',
  'Bonjour à tous, nous cherchons un chef opérateur pour un court métrage. Merci de me contacter si vous êtes disponible.',
  'Olá pessoal, procuro uma diretora de fotografia para uma curta-metragem em São Paulo. Alguém disponível em janeiro?',
  'Hey everyone, we are looking for a cinematographer for a short film shooting in Brooklyn next month. Anyone free?',
  'Great shot!',
  'Gracias por compartir, me encanta la luz de esta escena y el trabajo de cámara.',
  "C'est magnifique, j'adore la lumière dans ce plan et le travail de la caméra.",
  'Que lindo trabalho, adorei a luz nessa cena e o trabalho de câmera também.',
  'Check out @maya-okafor and https://example.com/reel #indiefilm',
];

describe('languages (file 60)', () => {
  it('the database guesses the language of a text exactly as the app does', () => withDb(async (db) => {
    await db.asOwner();
    for (const text of SAMPLES) {
      const { lang } = await db.one<{ lang: string | null }>('select private.detect_lang($1) lang', [text]);
      expect(lang, text).toBe(detectLanguage(text));
    }
    expect(detectLanguage(SAMPLES[0]!)).toBe('es');
    expect(detectLanguage(SAMPLES[1]!)).toBe('fr');
    expect(detectLanguage(SAMPLES[2]!)).toBe('pt');
    expect(detectLanguage(SAMPLES[3]!)).toBe('en');
    expect(detectLanguage(SAMPLES[4]!)).toBeNull();
  }));

  it('a post records its language when written, and again when edited', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const id = await post(db, maya, SAMPLES[0]!);
    expect((await db.one<{ lang: string }>('select lang from public.posts where id = $1', [id])).lang).toBe('es');
    await db.query('update public.posts set body = $2 where id = $1', [id, SAMPLES[1]]);
    expect((await db.one<{ lang: string }>('select lang from public.posts where id = $1', [id])).lang).toBe('fr');
    await db.query('update public.profiles set bio = $2 where id = $1', [maya.id, SAMPLES[2]]);
    expect((await db.one<{ lang: string }>('select lang from public.profiles where id = $1', [maya.id])).lang).toBe('pt');
  }));

  it('a saved translation is readable exactly like the original, only the server writes it, and an edit clears it', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    const space = await makeSpace(db, 'night-shoots', 'private');
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [space, maya.id]);
    const open = await post(db, maya, SAMPLES[0]!);
    const closed = await post(db, maya, SAMPLES[0]!, { spaceId: space });
    await db.asService();
    for (const id of [open, closed]) {
      await db.query("insert into public.content_translations (kind, item_id, field, lang, source_lang, body) values ('post', $1, 'body', 'en', 'es', 'Hi all, looking for a DP')", [id]);
    }
    await db.as(luis.id);
    const seen = await db.rows<{ item_id: string }>('select item_id from public.content_translations');
    expect(seen.map((r) => r.item_id)).toEqual([open]);
    expect(await db.fails("insert into public.content_translations (kind, item_id, field, lang, body) values ('post', $1, 'body', 'fr', 'x')", [open])).toMatch(/permission denied/);
    await db.as(maya.id);
    expect(await db.rows('select 1 from public.content_translations')).toHaveLength(2);
    await db.as(null);
    expect(await db.rows('select 1 from public.content_translations where item_id = $1', [closed])).toHaveLength(0);
    await db.asOwner();
    await db.query('update public.posts set body = $2 where id = $1', [open, 'Hola a todos, buscamos una sonidista para el rodaje del sábado.']);
    expect(await db.rows('select 1 from public.content_translations where item_id = $1', [open])).toHaveLength(0);
    await db.query('update public.posts set pinned = true where id = $1', [closed]);
    expect(await db.rows('select 1 from public.content_translations where item_id = $1', [closed])).toHaveLength(1);
    await db.query('delete from public.posts where id = $1', [closed]);
    expect(await db.rows('select 1 from public.content_translations')).toHaveLength(0);
  }));

  it('a members-only profile keeps its translated bio from visitors, like the bio itself', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await db.asOwner();
    await db.query("insert into public.account_settings (profile_id, profile_visible_to) values ($1, 'members') on conflict (profile_id) do update set profile_visible_to = 'members'", [maya.id]);
    await db.asService();
    await db.query("insert into public.content_translations (kind, item_id, field, lang, source_lang, body) values ('profile', $1, 'bio', 'en', 'es', 'Cinematographer in Madrid')", [maya.id]);
    await db.as(null);
    expect(await db.rows("select 1 from public.content_translations where kind = 'profile' and item_id = $1", [maya.id])).toHaveLength(0);
    const luis = await person(db, 'Luis Ferreira');
    await db.as(luis.id);
    expect(await db.rows("select 1 from public.content_translations where kind = 'profile' and item_id = $1", [maya.id])).toHaveLength(1);
    await db.asOwner();
    await db.query("update public.account_settings set profile_visible_to = 'everyone' where profile_id = $1", [maya.id]);
    await db.as(null);
    expect(await db.rows("select 1 from public.content_translations where kind = 'profile' and item_id = $1", [maya.id])).toHaveLength(1);
  }));

  it('members save their own language; only offered languages; the Super Admin chooses what is offered', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const boss = await person(db, 'Joey Admin', { role: 'super_admin' });
    await db.as(maya.id);
    expect(await db.one('select public.my_language() v')).toEqual({ v: { language: null, autoTranslate: true } });
    expect((await db.one<{ v: unknown }>("select public.set_my_language('fr', false) v")).v).toEqual({ language: 'fr', autoTranslate: false });
    expect(await db.fails("select public.set_my_language('de')")).toMatch(/isn't offered/);
    expect(await db.fails("select public.set_language_settings(array['en','es'], true)")).toMatch(/Only the Super Admin/);
    await db.as(boss.id);
    expect(await db.fails("select public.set_language_settings(array['es'], true, 400000)")).toMatch(/free amount/);
    expect(await db.fails("select public.set_language_settings(array['es'], true, null, -1)")).toMatch(/Each member/);
    const cfg = (await db.one<{ v: { languages: string[]; translateOn: boolean } }>("select public.set_language_settings(array['es'], false) v")).v;
    expect(cfg.languages).toEqual(['en', 'es']);
    expect(cfg.translateOn).toBe(false);
    expect((await db.one<{ n: number }>("select count(*)::int n from public.audit_log where summary = 'Changed the site''s languages'")).n).toBe(1);
    await db.as(maya.id);
    expect(await db.fails("select public.set_my_language('fr')")).toMatch(/isn't offered/);
    await db.asOwner();
    await db.query("update public.community_modules set enabled = false where id = 'languages'");
    await db.as(null);
    expect((await db.one<{ v: { languages: string[]; module: boolean } }>('select public.language_config() v')).v).toMatchObject({ module: false, languages: ['en'] });
  }));

  it('the daily allowance stops translations once it is used up', () => withDb(async (db) => {
    await db.asOwner();
    await db.query('update public.language_settings set daily_token_cap = 1000');
    await db.asService();
    expect((await db.one<{ ok: boolean }>('select public.translation_take_budget(600) ok')).ok).toBe(true);
    expect((await db.one<{ ok: boolean }>('select public.translation_take_budget(600) ok')).ok).toBe(false);
    expect((await db.one<{ ok: boolean }>('select public.translation_take_budget(400) ok')).ok).toBe(true);
    await db.asOwner();
    expect(await db.fails('update public.language_settings set daily_token_cap = 400000')).toMatch(/check constraint/);
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    expect(await db.fails('select public.translation_take_budget(1)')).toMatch(/permission denied/);
    expect(await db.fails('select public.translation_usage_today()')).toMatch(/Only the Super Admin/);
  }));

  it('one member can only use their own daily share of the allowance', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    await db.asOwner();
    await db.query('update public.language_settings set daily_token_cap = 1000, member_daily_token_cap = 500');
    await db.asService();
    const take = async (n: number, who: string) => (await db.one<{ ok: boolean }>('select public.translation_take_budget($1, $2) ok', [n, who])).ok;
    expect(await take(400, maya.id)).toBe(true);
    expect(await take(200, maya.id)).toBe(false);
    expect(await take(400, luis.id)).toBe(true);
    // The site's allowance has 200 left: Luis's next 300 is refused and his share is given back.
    expect(await take(300, luis.id)).toBe(false);
    expect((await db.one<{ tokens: number }>('select tokens from public.translation_member_usage where profile_id = $1', [luis.id])).tokens).toBe(400);
    expect((await db.one<{ tokens: number }>('select tokens from public.translation_usage')).tokens).toBe(800);
  }));

  it('emails and phone notifications go out in the member’s language', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const luis = await person(db, 'Luis Ferreira');
    await db.as(maya.id);
    await db.query("select public.set_my_language('es')");
    await db.asOwner();
    await db.query("insert into public.email_outbox (template, profile_id) values ('lab_received', $1)", [maya.id]);
    await db.query("insert into public.email_outbox (template, profile_id) values ('lab_received', $1)", [luis.id]);
    const mails = await db.rows<{ profile_id: string; data: Record<string, unknown> }>('select profile_id, data from public.email_outbox order by id');
    expect(mails.find((m) => m.profile_id === maya.id)!.data.lang).toBe('es');
    expect(mails.find((m) => m.profile_id === luis.id)!.data.lang).toBeUndefined();
    const postId = await post(db, maya, 'A new cut is up for notes this week.');
    const n = await db.one<{ id: number }>("insert into public.notifications (profile_id, kind, actor_id, post_id) values ($1, 'reply', $2, $3) returning id", [maya.id, luis.id, postId]);
    await db.query("insert into public.push_outbox (profile_id, notification_id, heading, body) values ($1, $2, 'Indie Film Collective', 'Luis Ferreira replied to your post')", [maya.id, n.id]);
    expect((await db.one<{ body: string }>('select body from public.push_outbox where notification_id = $1', [n.id])).body).toBe('Luis Ferreira respondió a tu publicación');
    await db.query("update public.profiles set is_ai = true where id = $1", [luis.id]);
    await db.query("insert into public.push_outbox (profile_id, notification_id, heading, body) values ($1, $2, 'Indie Film Collective', 'x')", [maya.id, n.id]);
    expect((await db.rows<{ body: string }>('select body from public.push_outbox where notification_id = $1 order by id', [n.id]))[1]!.body).toBe('Luis Ferreira (IA) respondió a tu publicación');
  }));

  it('can be run again safely', () => withDb(async (db) => {
    await db.asOwner();
    const sql = readFileSync(join(import.meta.dirname, '../migrations/20261117600000_languages.sql'), 'utf8');
    await db.query(sql);
    await db.query(sql);
    expect((await db.one<{ n: number }>("select count(*)::int n from public.community_modules where id = 'languages'")).n).toBe(1);
  }));
});
