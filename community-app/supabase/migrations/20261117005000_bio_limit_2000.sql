-- Bios can now be up to 2,000 characters for everyone (Joey, 2026-11-16: "Raise to 2,000 for all").
-- Visible characters count, as before (formatting marks don't); the stored text with its marks can be up to 6,000.
-- Changes the three places that held the old 400: the column check, private.bio_problems (used by save_profile, staff
-- edits and the profile guards) and the rich text trigger on profiles. The app's form and onboarding match.
-- Undo: supabase/rollbacks/20261117005000_bio_limit_2000.down.sql

alter table public.profiles drop constraint profiles_bio_check;
alter table public.profiles add constraint profiles_bio_check check (char_length(bio) <= 6000);

create or replace function private.bio_problems(bio text) returns text[]
language sql immutable set search_path = '' as $$
  select case when char_length(btrim(coalesce(bio, ''))) > 6000 or private.plain_length(bio) > 2000
    then array['Keep your bio under 2,000 characters.'] else '{}'::text[] end
$$;

drop trigger check_rich_text on public.profiles;
create trigger check_rich_text before update of bio on public.profiles
  for each row execute function private.check_rich_text('bio', '2000', 'Bios');
