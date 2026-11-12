/**
 * optimise-image (Supabase Edge Function, Deno). Milestone 4, plan section 2f. Not deployed anywhere yet.
 *
 * The app uploads an image into the private incoming bucket ({me}/post/…, {me}/portfolio/…,
 * {me}/poster/… or {me}/picture/{kind}/{owner}/{slot}/…), then calls this with { path }. This:
 *   1. checks the caller's sign-in, and asks the database with that same sign-in whether they may upload
 *      there (public.can_upload_media: the same rule as the incoming bucket's upload rule);
 *   2. reads the file and checks its bytes (images only, 10 MB, 50 megapixels);
 *   3. keeps the untouched original in originals (Super Admin only);
 *   4. writes the WebP (quality 90) and AVIF versions, upright, metadata removed, within the size cap for
 *      what it is, or keeps an animated GIF as it is (../_shared/media.ts);
 *   5. deletes the incoming file and answers with where the result is.
 * Only this function (with the service role) writes post-images, portfolio, pictures and originals, so a
 * modified app can't skip any of this.
 *
 * Environment: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (set by Supabase for every
 * function), APP_ORIGIN (the app's address, for browsers). No other secrets.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import { MediaError, optimiseUpload, type MediaStore } from '../_shared/media.ts';
import { codec } from './codecs.ts';

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in to upload.' }, 401, cors);
  const url = Deno.env.get('SUPABASE_URL')!;
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const asServer = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const { data: auth } = await asCaller.auth.getUser();
  if (!auth.user) return json({ error: 'Sign in to upload.' }, 401, cors);

  let path: string;
  try {
    path = String(((await req.json()) as { path?: unknown }).path ?? '');
  } catch {
    return json({ error: 'That request can’t be read.' }, 400, cors);
  }
  const { data: allowed, error: ruleError } = await asCaller.rpc('can_upload_media', { path });
  if (ruleError || allowed !== true) return json({ error: 'You can’t upload that here.' }, 403, cors);

  const removeIncoming = () => asServer.storage.from('incoming').remove([path]);
  const { data: file, error: readError } = await asServer.storage.from('incoming').download(path);
  if (readError || !file) return json({ error: 'The upload wasn’t found. Try again.' }, 404, cors);

  const store: MediaStore = {
    async put(bucket, target, bytes, contentType) {
      const { error } = await asServer.storage.from(bucket).upload(target, bytes, { contentType, upsert: false, cacheControl: bucket === 'pictures' ? '31536000' : '3600' });
      if (error) throw new MediaError('The image couldn’t be saved. Try again.', 500);
    },
  };

  try {
    const result = await optimiseUpload(path, new Uint8Array(await file.arrayBuffer()), auth.user.id, codec, store);
    await removeIncoming();
    return json(result, 200, cors);
  } catch (e) {
    await removeIncoming();
    if (e instanceof MediaError) return json({ error: e.message }, e.status, cors);
    console.error('optimise-image failed', e);
    return json({ error: 'The image couldn’t be processed. Try a JPG or PNG.' }, 500, cors);
  }
});
