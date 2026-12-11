-- Undoes 20261117600000_languages.sql (file 60). Members' own writing is untouched; saved translations and each
-- member's language choice are removed.
do $$
declare t text;
begin
  foreach t in array array['posts', 'comments', 'direct_messages', 'lounge_messages', 'profiles', 'talent_listings', 'events', 'projects'] loop
    execute format('drop trigger if exists set_lang on public.%I', t);
    execute format('drop trigger if exists clear_translations_on_edit on public.%I', t);
    execute format('drop trigger if exists clear_translations_on_delete on public.%I', t);
    execute format('alter table public.%I drop column if exists lang', t);
  end loop;
  if to_regclass('public.push_outbox') is not null then
    drop trigger if exists push_in_member_language on public.push_outbox;
  end if;
  if to_regprocedure('private.grant_profile_columns()') is not null then perform private.grant_profile_columns(); end if;
end $$;
drop trigger if exists email_in_member_language on public.email_outbox;
drop function if exists private.push_in_member_language();
drop function if exists private.push_text_in(text, uuid, text);
drop function if exists private.email_in_member_language();
drop function if exists private.clear_translations();
drop function if exists private.set_content_lang();
drop function if exists private.detect_lang(text);
drop function if exists public.translation_usage_today();
drop function if exists public.translation_failed();
drop function if exists public.translation_take_budget(integer, uuid);
drop function if exists public.translation_take_budget(integer);
drop function if exists public.set_my_language(text, boolean);
drop function if exists public.my_language();
drop function if exists public.set_language_settings(text[], boolean, integer, integer);
drop function if exists public.set_language_settings(text[], boolean, integer);
drop function if exists public.translation_config();
drop function if exists public.language_config();
drop table if exists public.content_translations;
drop table if exists public.translation_member_usage;
drop table if exists public.translation_usage;
drop table if exists public.language_settings;
delete from public.community_modules where id = 'languages';
alter table public.account_settings drop column if exists auto_translate;
do $$ begin if to_regclass('public.newsletter_subscribers') is not null then alter table public.newsletter_subscribers drop column lang; end if; exception when undefined_column then null; end $$;
alter table public.account_settings drop column if exists language;
