/**
 * support-helper (Supabase Edge Function, Deno). Writes the AI support helper's answer in a member's Support chat
 * (Phase 2 plan, section 2l). Not deployed anywhere yet.
 *
 * POST { conversationId } with the member's Supabase sign-in, right after they send a message. The database decides
 * whether the helper may answer (public.support_helper_context: it's on, staff haven't stepped in, under the caps)
 * and what it may know (the help text, the member's first name and this chat, nothing else). Claude writes text; this
 * function checks it (plain text, links only to the site) and stores it. Its tools can only file a bug report for this
 * member or hand the chat to a person.
 *
 * The AI provider is the one the Super Admin picked for the guide (Claude by default, or Google Gemini or OpenAI;
 * public.ai_provider_config); the monthly spend limit stops it too (support_helper_context's 'spend_limit').
 *
 * NOT CONNECTED YET: until the picked provider's key (ANTHROPIC_API_KEY shown here) is saved in Admin, API keys (or set as a server secret;
 * Joey's Anthropic account, separate keys for dev, staging and production, never in the app or GitHub) and the Super
 * Admin turns the helper on
 * in Admin > Support, the chat gets one note that a person will reply, and the team is emailed.
 *
 * Environment: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (set by Supabase), APP_ORIGIN, and later
 * ANTHROPIC_API_KEY.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import Anthropic from 'npm:@anthropic-ai/sdk@1.3.0';
import { corsHeaders, json } from '../_shared/http.ts';
import {
  HANDOFF_NOTE, type HelperContext, MAX_HELPER_TOKENS, readHelperResult, SUPPORT_AI_TOOLS, supportNotConnected, systemPrompt, toClaudeTurns,
  unavailableNote,
} from '../_shared/support.ts';
import { AI_KEY_NAME, AiError, type AiProvider, generate, isAiProvider } from '../_shared/ai.ts';
import { keyReader } from '../_shared/keys.ts';

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const asMember = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth } = await asMember.auth.getUser();
  if (!auth.user) return json({ error: 'Sign in first.' }, 401, cors);

  let body: { conversationId?: string };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  const conversation = String(body.conversationId ?? '');
  // The member's own chats only: the reading rules show them nothing else.
  const { data: mine } = await asMember.from('support_conversations').select('id, member_id').eq('id', conversation).maybeSingle();
  if (!mine || mine.member_id !== auth.user.id) return json({ error: 'Chat not found.' }, 404, cors);

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: ctxData, error: ctxError } = await server.rpc('support_helper_context', { conversation });
  if (ctxError || !ctxData) return json({ error: 'The chat couldn’t be read.' }, 500, cors);
  const ctx = ctxData as HelperContext;
  // The provider the Super Admin picked (shared with the guide), and its key: saved in Admin, API keys first, then the
  // server secret.
  const { data: config } = await server.rpc('ai_provider_config');
  const provider: AiProvider = isAiProvider(config?.provider) ? config.provider : 'anthropic';
  const model = String(config?.model ?? ctx.model);
  const apiKey = (await keyReader(server, [AI_KEY_NAME[provider]], (name) => Deno.env.get(name)))(AI_KEY_NAME[provider]);

  if (!ctx.allowed || !apiKey) {
    const note = unavailableNote(ctx.reason, Boolean(apiKey));
    if (note && (ctx.reason !== 'paused' && ctx.reason !== 'closed' && ctx.reason !== 'nothing_new')) {
      await server.rpc('helper_unavailable', { conversation, note });
    }
    return json({ answered: false, reason: apiKey ? ctx.reason : 'not_connected', ...(apiKey ? {} : { error: supportNotConnected(provider) }) }, 200, cors);
  }

  const siteUrl = Deno.env.get('APP_ORIGIN')?.split(',')[0]?.trim() ?? 'https://community.theindiefilmcollective.org';
  const turns = toClaudeTurns(ctx.messages);
  if (!turns.length) return json({ answered: false, reason: 'nothing_new' }, 200, cors);

  const deps = { fetch, anthropic: (key: string) => { const client = new Anthropic({ apiKey: key }); return (p: Record<string, unknown>) => client.messages.create(p as never) as never; } };
  let result;
  try {
    result = await generate(provider, model, apiKey, { system: systemPrompt(ctx, siteUrl), messages: turns, maxTokens: MAX_HELPER_TOKENS, tools: SUPPORT_AI_TOOLS }, deps);
  } catch (e) {
    const status = e instanceof AiError ? e.status : undefined;
    await server.rpc('helper_unavailable', { conversation, note: 'The support helper couldn’t answer just now, so a person from the team will reply here.' });
    return json({ answered: false, reason: 'api_error', status }, 502, cors);
  }

  const reply = readHelperResult(result, siteUrl);
  if (reply.bug) {
    await server.rpc('file_bug_report', { what_happened: reply.bug.what_happened, where_seen: reply.bug.where_seen, device: reply.bug.device, steps: reply.bug.steps, conversation });
  }
  if (reply.text) {
    await server.rpc('add_helper_message', { conversation, body: reply.text, input_tokens: result.usage.inputTokens, output_tokens: result.usage.outputTokens });
  } else {
    // Nothing to show, but the tokens still count against the spend limit.
    await server.rpc('record_ai_usage', { feature: 'support', input_tokens: result.usage.inputTokens, output_tokens: result.usage.outputTokens });
  }
  if (reply.wantsPerson) await server.rpc('helper_unavailable', { conversation, note: HANDOFF_NOTE });
  return json({ answered: Boolean(reply.text), filedBug: Boolean(reply.bug), handedToPerson: reply.wantsPerson }, 200, cors);
});
