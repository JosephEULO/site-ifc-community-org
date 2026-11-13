-- Undo the API keys change (20261113150000_api_keys). Removes the saved keys, their Vault values and the connection
-- checks; the Edge Functions go back to reading only their Supabase secrets. Audit log lines stay.
-- The AI provider setting goes; pricing and the support helper's checks go back to milestone 9b and 7.
drop function if exists public.record_ai_usage(text, int, int);
drop function if exists public.ai_provider_config();
drop function if exists public.save_ai_settings(jsonb);
drop function if exists public.ai_settings_status();
-- Milestone 9b's pricing (Claude models by name).
create or replace function private.price_ai_usage() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m text; p numeric[]; din bigint; dout bigint;
begin
  m := case new.feature when 'guide' then (select g.model from public.guide_settings g) else (select s.model from public.support_settings s) end;
  p := private.model_price(coalesce(m, ''));
  din := new.input_tokens - case when tg_op = 'UPDATE' then old.input_tokens else 0 end;
  dout := new.output_tokens - case when tg_op = 'UPDATE' then old.output_tokens else 0 end;
  new.cost_usd := case when tg_op = 'UPDATE' then old.cost_usd else 0 end + (greatest(din, 0) * p[1] + greatest(dout, 0) * p[2]) / 1000000.0;
  return new;
end $$;
-- Milestone 7's support helper checks (no spend limit).
create or replace function public.support_helper_context(conversation uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.support_conversations;
  s public.support_settings;
  reason text;
begin
  select * into c from public.support_conversations x where x.id = conversation;
  select * into s from public.support_settings;
  if c.id is null then return jsonb_build_object('allowed', false, 'reason', 'missing'); end if;
  reason := case
    when not s.helper_on then 'off'
    when c.helper_paused then 'paused'
    when c.status <> 'open' then 'closed'
    when coalesce((select u.calls from public.ai_usage u where u.day = current_date and u.feature = 'support'), 0) >= s.daily_reply_cap then 'daily_cap'
    when coalesce((select sum(u.calls) from public.ai_usage u where u.feature = 'support' and u.day >= date_trunc('month', current_date)), 0) >= s.monthly_reply_cap then 'monthly_cap'
    when (select count(*) from public.support_messages m join public.support_conversations x on x.id = m.conversation_id
      where x.member_id = c.member_id and m.author_kind = 'helper' and m.created_at > now() - interval '1 day') >= s.member_daily_cap then 'member_cap'
    when (select m.author_kind from public.support_messages m where m.conversation_id = c.id order by m.id desc limit 1) <> 'member' then 'nothing_new'
  end;
  return jsonb_build_object(
    'allowed', reason is null, 'reason', reason,
    'memberId', c.member_id,
    'firstName', (select coalesce(nullif(split_part(btrim(p.display_name), ' ', 1), ''), 'there') from public.profiles p where p.id = c.member_id),
    'helperName', s.helper_name, 'helpText', s.help_text, 'model', s.model,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('kind', m.author_kind, 'body', m.body) order by m.id) from (
      select * from public.support_messages m where m.conversation_id = c.id order by m.id desc limit 30) m), '[]'::jsonb));
end $$;

drop function if exists private.ai_settings_json();
drop function if exists private.ai_current();
drop table if exists public.ai_settings;
delete from vault.secrets s where s.id in (select k.vault_id from public.api_keys k) or s.name like 'ifc\_key\_%';
drop function if exists public.record_integration_check(text, boolean, text);
drop function if exists public.api_key_values(text[]);
drop function if exists public.remove_api_key(text);
drop function if exists public.save_api_key(text, text, boolean);
drop function if exists public.api_keys_status();
drop function if exists private.api_keys_status_json();
drop table if exists public.integration_checks, public.api_keys;
drop function if exists private.api_key_name_reserved(text);
drop function if exists private.api_key_rule(text);
