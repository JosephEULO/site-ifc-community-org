/**
 * translate (Edge Function; on staging it runs on the Cloudflare functions Worker, which has the Workers AI binding).
 * Translates what members wrote into the reader's language, once per item and language, and keeps the result in
 * public.content_translations (file 60) so the next reader gets the saved copy for free.
 *
 * POST { to: 'es', items: [{ kind: 'post', id, field: 'body' }, ...] } (at most 20) with the member's Supabase sign-in.
 * Answers { items: [{ kind, id, field, status, text?, from? }] } where status is
 *   ok (text is the translation), same (already in that language), unknown (language can't be told),
 *   unavailable (the free daily allowance is used up, or the service is down: the page shows the original with a
 *   Translate button), off (the Languages module or its translation switch is off), missing (not found or not yours to read).
 *
 * The item is read with the member's own sign-in, so the database's own rules decide whether they may see it: nobody
 * gets a translation of something they can't read. Only the saved copy is written with the service key.
 *
 * Environment: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, APP_ORIGIN. Workers AI comes from the
 * Worker's AI binding (wrangler.jsonc); elsewhere CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_AI_TOKEN can stand in.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import {
  detectLanguage, estimateTokens, isTranslatable, translateText, TRANSLATABLE_LANGUAGES, workersAiTranslator,
  type TranslatableLanguage,
} from '../_shared/translate.ts';

// author: who wrote it, so their display name (and the reader's) is kept as written when it appears as plain text.
const SOURCE: Record<string, { table: string; key: string; author: string }> = {
  post: { table: 'posts', key: 'id', author: 'author_id' },
  comment: { table: 'comments', key: 'id', author: 'author_id' },
  message: { table: 'direct_messages', key: 'id', author: 'sender_id' },
  lounge: { table: 'lounge_messages', key: 'id', author: 'author_id' },
  profile: { table: 'profiles', key: 'id', author: 'id' },
  listing: { table: 'talent_listings', key: 'profile_id', author: 'profile_id' },
  event: { table: 'events', key: 'id', author: 'created_by' },
  project: { table: 'projects', key: 'id', author: 'owner_id' },
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isLang = (v: unknown): v is TranslatableLanguage => typeof v === 'string' && (TRANSLATABLE_LANGUAGES as readonly string[]).includes(v);

interface Item { kind: string; id: string; field: string }
interface Answer extends Item { status: 'ok' | 'same' | 'unknown' | 'unavailable' | 'off' | 'missing'; text?: string; from?: string }

/** The Worker's AI binding, when the function runs on Cloudflare (cloudflare/functions/src/registry.ts shares only this). */
function aiBinding(): unknown {
  return (globalThis as { __ifcWorkersAi?: unknown }).__ifcWorkersAi;
}

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const asMember = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth } = await asMember.auth.getUser();
  if (!auth.user) return json({ error: 'Sign in first.' }, 401, cors);

  let body: { to?: unknown; items?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  const to = body.to;
  if (!isLang(to) || !Array.isArray(body.items) || body.items.length === 0 || body.items.length > 20) {
    return json({ error: 'Send a language and 1 to 20 items.' }, 400, cors);
  }
  const items: Item[] = [];
  for (const raw of body.items as unknown[]) {
    const i = raw as Partial<Item> | null;
    if (!i || !isTranslatable(i.kind, i.field) || typeof i.id !== 'string' || !UUID.test(i.id)) return json({ error: 'One of the items can’t be translated.' }, 400, cors);
    items.push({ kind: i.kind!, id: i.id, field: i.field! });
  }

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: status } = await server.rpc('translation_config');
  const cfg = (status ?? {}) as { on?: boolean; languages?: string[] };
  if (!cfg.on || !(cfg.languages ?? []).includes(to)) return json({ items: items.map((i) => ({ ...i, status: 'off' })) }, 200, cors);

  const translator = workersAiTranslator({ binding: aiBinding(), accountId: Deno.env.get('CLOUDFLARE_ACCOUNT_ID'), token: Deno.env.get('CLOUDFLARE_AI_TOKEN') });

  const answers: Answer[] = [];
  for (const item of items) {
    const src = SOURCE[item.kind]!;
    // Read as the member: the database's own rules decide whether they may see it.
    const columns = [...new Set([item.field, 'lang', src.author])].join(', ');
    const { data: row } = await asMember.from(src.table).select(columns).eq(src.key, item.id).maybeSingle();
    const text = (row as Record<string, unknown> | null)?.[item.field];
    if (typeof text !== 'string') { answers.push({ ...item, status: 'missing' }); continue; }
    const stored = (row as { lang?: unknown }).lang;
    const from = isLang(stored) ? stored : detectLanguage(text);
    if (!from) { answers.push({ ...item, status: 'unknown' }); continue; }
    if (from === to) { answers.push({ ...item, status: 'same', from }); continue; }

    const { data: saved } = await server.from('content_translations').select('body')
      .eq('kind', item.kind).eq('item_id', item.id).eq('field', item.field).eq('lang', to).maybeSingle();
    if (typeof (saved as { body?: unknown } | null)?.body === 'string') { answers.push({ ...item, status: 'ok', text: (saved as { body: string }).body, from }); continue; }

    if (!translator) { answers.push({ ...item, status: 'unavailable', from }); continue; }
    // The free allowance: about twice the text's tokens (in and out) against today's budget and the reader's own daily share.
    const { data: allowed } = await server.rpc('translation_take_budget', { tokens: estimateTokens(text) * 2, member: auth.user.id });
    if (allowed !== true) { answers.push({ ...item, status: 'unavailable', from }); continue; }
    try {
      // Display names are never sent to translation: the author's and the reader's are kept wherever they appear.
      const authorId = (row as Record<string, unknown>)[src.author];
      const ids = [...new Set([auth.user.id, typeof authorId === 'string' ? authorId : null].filter((v): v is string => Boolean(v)))];
      const { data: people } = await server.from('profiles').select('display_name').in('id', ids);
      const names = ((people ?? []) as Array<{ display_name?: unknown }>).flatMap((p) => {
        const n = typeof p.display_name === 'string' ? p.display_name.trim() : '';
        return n ? [n, ...n.split(/\s+/).filter((w) => w.length >= 3)] : [];
      });
      const out = await translateText(text, from, to, translator, names);
      await server.from('content_translations').upsert({ kind: item.kind, item_id: item.id, field: item.field, lang: to, source_lang: from, body: out.slice(0, 12000) });
      answers.push({ ...item, status: 'ok', text: out, from });
    } catch (e) {
      console.error('translate failed', e);
      await server.rpc('translation_failed');
      answers.push({ ...item, status: 'unavailable', from });
    }
  }
  return json({ items: answers }, 200, cors);
});
