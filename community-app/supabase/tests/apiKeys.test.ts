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
