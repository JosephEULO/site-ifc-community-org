-- Undo 20261117900000_onboarding_signups: the sign-up cards, their limits and the Onboarding switch go away, and
-- Brevo's day goes back to newsletters and confirm emails only. The cards are deleted with the table.
drop trigger if exists forget_onboarding_card on public.profiles;
drop trigger if exists forget_onboarding_card_on_delete on public.profiles;
drop function if exists private.forget_onboarding_card();
drop function if exists public.remove_onboarding_signup(uuid);
drop function if exists public.claim_my_onboarding_signup(text);
drop function if exists public.claim_my_onboarding_signup();
drop function if exists private.onboarding_country_code(text);
drop function if exists public.onboarding_invite_preview(text);
drop function if exists public.onboarding_invite_room();
drop function if exists public.mark_onboarding_invited(uuid);
drop function if exists public.onboarding_invite_link(uuid, boolean);
drop function if exists public.onboarding_signup_config();
drop function if exists public.onboarding_signup_checked(text, text, text, text, text, text, text, text, text, text[], text);
drop function if exists private.onboarding_take_card(text, text, text, text, text, text, text, text, text, text[], bytea);
drop function if exists public.onboarding_signup(text, text, text, text, text, text, text, text, text, text[]);
drop function if exists private.onboarding_text(text);
drop function if exists private.onboarding_ip_hash();
create or replace function private.newsletter_brevo_room() returns integer
language sql stable security definer set search_path = '' as $$
  select 300 - coalesce((select d.sent + d.confirms from public.newsletter_daily d where d.day = private.newsletter_today()), 0)
$$;
alter table public.newsletter_daily drop column if exists invites;
drop table if exists public.onboarding_signup_attempts;
drop table if exists public.onboarding_signups;
delete from public.community_modules where id = 'onboarding';
