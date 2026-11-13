/**
 * API keys in the Super Admin dashboard (20261113150000_api_keys). Values go to Vault; only the last 4 characters ever
 * come back to a browser; only the Super Admin saves, replaces or removes; only the server role reads values. Visitors,
 * members, moderators and AI accounts can do none of it, and the audit log never holds a value.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, type Db, person, withDb } from './db';

afterAll(closePool);

const GUIDE = 'a1de0000-0000-4000-8000-000000000001';
const CLAUDE = 'sk-ant-api03-' + 'x'.repeat(40) + 'WXYZ';
const RESEND = 're_' + 'a'.repeat(20) + 'k9Lm';

type Status = { keys: { name: string; service: string; hint: string | null }[]; checks: Record<string, { ok: boolean; message: string }> };

async function status(db: Db): Promise<Status> {
  return (await db.one<{ s: Status }>('select public.api_keys_status() s')).s;
}

describe('API keys', () => {
  it('the Super Admin saves built-in keys; the browser only ever sees the last 4 characters', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    await db.as(admin.id);
    const s = (await db.one<{ s: Status }>("select public.save_api_key('ANTHROPIC_API_KEY', $1) s", [CLAUDE])).s;
    expect(s.keys).toEqual([{ name: 'ANTHROPIC_API_KEY', service: 'anthropic', hint: 'WXYZ', updatedAt: expect.any(String) }]);
    expect(JSON.stringify(s)).not.toContain(CLAUDE.slice(0, 20));
    await db.query("select public.save_api_key('resend_api_key', $1)", [RESEND]); // names are made capitals
    await db.query("select public.save_api_key('AGORA_APP_ID', $1)", ['970ca35de60c44645bbae8a215061b33']);
    const all = await status(db);
    expect(all.keys.map((k) => [k.name, k.hint])).toEqual([['AGORA_APP_ID', '1b33'], ['ANTHROPIC_API_KEY', 'WXYZ'], ['RESEND_API_KEY', 'k9Lm']]);
    // Each built-in key's shape is checked.
    expect(await db.fails("select public.save_api_key('ANTHROPIC_API_KEY', 'not-a-key')")).toMatch(/starts with sk-ant-/);
    expect(await db.fails("select public.save_api_key('CLOUDFLARE_ACCOUNT_ID', 'nope')")).toMatch(/32 letters/);
    expect(await db.fails("select public.save_api_key('SOMETHING_ELSE', 'value-of-it')")).toMatch(/Add it as a custom key/);
    // OpenAI and Gemini are built in (kept for future use), each with its own shape.
    await db.query("select public.save_api_key('OPENAI_API_KEY', $1)", ['sk-proj-' + 'a'.repeat(30) + 'Zz99']);
    await db.query("select public.save_api_key('GEMINI_API_KEY', $1)", ['AIza' + 'b'.repeat(31) + 'Qq77']);
    expect((await status(db)).keys.filter((k) => k.service === 'openai' || k.service === 'gemini').map((k) => [k.name, k.service, k.hint]))
      .toEqual([['GEMINI_API_KEY', 'gemini', 'Qq77'], ['OPENAI_API_KEY', 'openai', 'Zz99']]);
    expect(await db.fails("select public.save_api_key('OPENAI_API_KEY', 'pk-nope-nope-nope-nope-nope')")).toMatch(/starts with sk-/);
    expect(await db.fails("select public.save_api_key('GEMINI_API_KEY', 'AIzaTooShort')")).toMatch(/starts with AIza/);
    expect(await db.fails("select public.save_api_key('OPENAI_API_KEY', 'sk-proj-value-123456789012345', true)")).toMatch(/That name is taken/);
    // Replacing keeps one row and one Vault value; the value is stored encrypted in Vault, not in the table.
    await db.query("select public.save_api_key('ANTHROPIC_API_KEY', $1)", [CLAUDE.replace('WXYZ', 'ABCD')]);
    await db.asOwner();
    expect(await db.rows("select count(*)::int n from vault.secrets where name = 'ifc_key_anthropic_api_key'")).toEqual([{ n: 1 }]);
    const row = await db.one<Record<string, unknown>>("select * from public.api_keys where name = 'ANTHROPIC_API_KEY'");
    expect(JSON.stringify(row)).not.toContain('sk-ant-');
    expect(row.hint).toBe('ABCD');
    // The audit log names the key and its last 4 characters, never the value.
    const audit = await db.rows<{ summary: string; detail: string }>("select summary, detail from public.audit_log where summary like '%API key%' order by id");
    expect(audit.map((a) => a.summary)).toEqual(['Saved API key ANTHROPIC_API_KEY', 'Saved API key RESEND_API_KEY', 'Saved API key AGORA_APP_ID',
      'Saved API key OPENAI_API_KEY', 'Saved API key GEMINI_API_KEY', 'Replaced API key ANTHROPIC_API_KEY']);
    expect(JSON.stringify(audit)).not.toMatch(/sk-ant-|sk-proj-|AIzab|re_a{5}|970ca35de60c/);
  }));

  it('custom keys need an UPPER_SNAKE_CASE name that isn’t built in, Supabase’s or Stripe’s; short values show no hint', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    await db.as(admin.id);
    const s = (await db.one<{ s: Status }>("select public.save_api_key('MAPBOX_TOKEN', 'pk.abcdefghijklmnop1234', true) s")).s;
    expect(s.keys).toEqual([expect.objectContaining({ name: 'MAPBOX_TOKEN', service: 'custom', hint: '1234' })]);
    for (const bad of ['ANTHROPIC_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'STRIPE_SECRET_KEY', 'APP_ORIGIN']) {
      expect(await db.fails('select public.save_api_key($1, $2, true)', [bad, 'value-of-it-123'])).toMatch(/That name is taken/);
    }
    expect(await db.fails("select public.save_api_key('my key', 'value', true)")).toMatch(/capitals, digits and underscores/);
    expect(await db.fails("select public.save_api_key('X_TOKEN', '', true)")).toMatch(/Paste the key/);
    expect(await db.fails("select public.save_api_key('X_TOKEN', E'two\\nlines', true)")).toMatch(/line breaks/);
    await db.query("select public.save_api_key('SHORT_PIN', 'abc123', true)");
    expect((await status(db)).keys.find((k) => k.name === 'SHORT_PIN')?.hint).toBeNull();
    // Removing deletes the Vault value too.
    await db.query("select public.remove_api_key('MAPBOX_TOKEN')");
    expect((await status(db)).keys.map((k) => k.name)).toEqual(['SHORT_PIN']);
    await db.asOwner();
    expect(await db.rows("select 1 from vault.secrets where name = 'ifc_key_mapbox_token'")).toEqual([]);
  }));

  it('nobody else can read, save or remove keys: visitors, members, moderators or AI accounts', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const member = await person(db, 'Mia Member', { tier: 'studio' });
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    await db.as(admin.id);
    await db.query("select public.save_api_key('ANTHROPIC_API_KEY', $1)", [CLAUDE]);
    for (const who of [member.id, mod.id, GUIDE]) {
      await db.as(who);
      expect(await db.fails('select public.api_keys_status()')).toMatch(/Only the Super Admin/);
      expect(await db.fails("select public.save_api_key('ANTHROPIC_API_KEY', $1)", [CLAUDE])).toMatch(/Only the Super Admin/);
      expect(await db.fails("select public.save_api_key('MY_TOKEN', 'value-of-it-123', true)")).toMatch(/Only the Super Admin/);
      expect(await db.fails("select public.remove_api_key('ANTHROPIC_API_KEY')")).toMatch(/Only the Super Admin/);
      expect(await db.fails("select public.api_key_values(array['ANTHROPIC_API_KEY'])")).toMatch(/permission denied/);
      expect(await db.fails('select * from public.api_keys')).toMatch(/permission denied/);
      expect(await db.fails('select * from public.integration_checks')).toMatch(/permission denied/);
      expect(await db.fails("select public.record_integration_check('anthropic', true, 'ok')")).toMatch(/permission denied/);
      expect(await db.fails('select * from vault.decrypted_secrets')).toMatch(/permission denied/);
    }
    await db.as(null);
    for (const sql of ['select public.api_keys_status()', "select public.save_api_key('X_TOKEN', 'value-of-it-123', true)", "select public.api_key_values(array['ANTHROPIC_API_KEY'])", 'select * from public.api_keys']) {
      expect(await db.fails(sql)).toMatch(/permission denied/);
    }
    // Even the Super Admin's browser can't read a value back.
    await db.as(admin.id);
    expect(await db.fails("select public.api_key_values(array['ANTHROPIC_API_KEY'])")).toMatch(/permission denied/);
  }));

  it('the server role reads values (for the Edge Functions) and records connection checks', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    await db.as(admin.id);
    await db.query("select public.save_api_key('ANTHROPIC_API_KEY', $1)", [CLAUDE]);
    await db.query("select public.save_api_key('MY_TOOL_KEY', 'tool-value-123456', true)");
    await db.asService();
    expect((await db.one<{ v: Record<string, string> }>("select public.api_key_values(array['ANTHROPIC_API_KEY', 'MY_TOOL_KEY', 'RESEND_API_KEY']) v")).v)
      .toEqual({ ANTHROPIC_API_KEY: CLAUDE, MY_TOOL_KEY: 'tool-value-123456' });
    await db.query("select public.record_integration_check('anthropic', true, 'Claude accepted the key.')");
    await db.as(admin.id);
    expect((await status(db)).checks).toEqual({ anthropic: { checkedAt: expect.any(String), ok: true, message: 'Claude accepted the key.' } });
    // A new key clears the old check.
    await db.query("select public.save_api_key('ANTHROPIC_API_KEY', $1)", [CLAUDE.replace('WXYZ', 'QRST')]);
    expect((await status(db)).checks).toEqual({});
  }));
});

type AiStatus = { settings: Record<string, unknown>; current: { provider: string; model: string; inputPrice: number; outputPrice: number }; spendThisMonth: number };

describe('AI provider', () => {
  it('is Claude Haiku by default; the Super Admin switches to Gemini or OpenAI with a model checked per provider', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    await db.as(admin.id);
    const first = (await db.one<{ s: AiStatus }>('select public.ai_settings_status() s')).s;
    expect(first.current).toEqual({ provider: 'anthropic', model: 'claude-haiku-5-5', inputPrice: 0.1, outputPrice: 0.5 });
    expect(first.settings).toMatchObject({ openai_model: 'gpt-5.4-mini', gemini_model: 'gemini-3.1-flash-lite' });
    expect(await db.fails('select public.save_ai_settings($1)', [{ provider: 'mistral' }])).toMatch(/Choose Claude, Google Gemini or OpenAI/);
    expect(await db.fails('select public.save_ai_settings($1)', [{ geminiModel: 'gpt-5' }])).toMatch(/starts with gemini-/);
    expect(await db.fails('select public.save_ai_settings($1)', [{ openaiModel: 'claude-x' }])).toMatch(/starts with gpt-/);
    expect(await db.fails('select public.save_ai_settings($1)', [{ anthropicModel: 'gemini-x' }])).toMatch(/starts with claude-/);
    expect(await db.fails('select public.save_ai_settings($1)', [{ geminiInputPrice: -1 }])).toMatch(/gemini_input_price/);
    const s = (await db.one<{ s: AiStatus }>('select public.save_ai_settings($1) s', [{ provider: 'gemini', geminiModel: 'gemini-2.5-flash-lite', geminiInputPrice: 0.1, geminiOutputPrice: 0.4 }])).s;
    expect(s.current).toEqual({ provider: 'gemini', model: 'gemini-2.5-flash-lite', inputPrice: 0.1, outputPrice: 0.4 });
    await db.asService();
    expect((await db.one<{ c: Record<string, unknown> }>('select public.ai_provider_config() c')).c).toMatchObject({ provider: 'gemini', model: 'gemini-2.5-flash-lite', overLimit: false });
    await db.asOwner();
    expect((await db.one<{ summary: string }>("select summary from public.audit_log where summary = 'Changed the AI provider settings'")).summary).toBeTruthy();
  }));

  it('nobody else can see or change it, and members can’t read the provider config', () => withDb(async (db) => {
    const member = await person(db, 'Mia Member', { tier: 'studio' });
    const mod = await person(db, 'Mo Dee', { role: 'moderator' });
    for (const who of [member.id, mod.id, GUIDE]) {
      await db.as(who);
      expect(await db.fails('select public.ai_settings_status()')).toMatch(/Only the Super Admin/);
      expect(await db.fails('select public.save_ai_settings($1)', [{ provider: 'openai' }])).toMatch(/Only the Super Admin/);
      expect(await db.fails('select public.ai_provider_config()')).toMatch(/permission denied/);
      expect(await db.fails("select public.record_ai_usage('guide', 1, 1)")).toMatch(/permission denied/);
      expect(await db.fails('select * from public.ai_settings')).toMatch(/permission denied/);
    }
    await db.as(null);
    expect(await db.fails('select public.ai_settings_status()')).toMatch(/permission denied/);
  }));

  it('prices every call at the picked provider’s prices and stops the guide and the support helper at the monthly limit', () => withDb(async (db) => {
    const admin = await person(db, 'Ada Admin', { role: 'super_admin' });
    const ana = await person(db, 'Ana Writer');
    await db.as(admin.id);
    await db.query('select public.save_ai_settings($1)', [{ provider: 'openai', openaiInputPrice: 1, openaiOutputPrice: 10 }]);
    await db.query(`select public.save_support_settings('{"helperOn": true}')`);
    await db.query('select public.save_guide_settings($1)', [{ monthlySpendLimitUsd: 1 }]);
    await db.as(ana.id);
    const c = (await db.one<{ c: string }>("select public.start_support_conversation('Where do I change my tier?') c")).c;
    await db.asService();
    expect((await db.one<{ x: { allowed: boolean; model: string } }>('select public.support_helper_context($1) x', [c])).x).toMatchObject({ allowed: true, model: 'gpt-5.4-mini' });
    // 100,000 tokens in and 10,000 out at $1 and $10 per million: $0.20.
    await db.query("select public.record_ai_usage('guide', 100000, 10000)");
    await db.asOwner();
    expect(Number((await db.one<{ c: string }>("select cost_usd c from public.ai_usage where feature = 'guide' and day = current_date")).c)).toBeCloseTo(0.2, 6);
    // Switching to Gemini prices the next tokens at Gemini's rate; what was spent stays.
    await db.as(admin.id);
    await db.query('select public.save_ai_settings($1)', [{ provider: 'gemini', geminiInputPrice: 2, geminiOutputPrice: 20 }]);
    await db.asService();
    await db.query("select public.record_ai_usage('guide', 200000, 30000)"); // $0.40 + $0.60
    expect((await db.one<{ c: { overLimit: boolean; spendThisMonth: number } }>('select public.ai_provider_config() c')).c).toMatchObject({ overLimit: true, spendThisMonth: 1.2 });
    expect((await db.one<{ x: { allowed: boolean; reason: string } }>('select public.support_helper_context($1) x', [c])).x).toMatchObject({ allowed: false, reason: 'spend_limit' });
  }));
});
