-- Undo 20261117005000_bio_limit_2000: bios back to 400 visible characters. Bios already longer stay as they are
-- (the column check is added without checking old rows) until their owner next edits them.
drop trigger check_rich_text on public.profiles;
create trigger check_rich_text before update of bio on public.profiles
  for each row execute function private.check_rich_text('bio', '400', 'Bios');

create or replace function private.bio_problems(bio text) returns text[]
language sql immutable set search_path = '' as $$
  select case when char_length(btrim(coalesce(bio, ''))) > 1200 or private.plain_length(bio) > 400
    then array['Keep your bio under 400 characters.'] else '{}'::text[] end
$$;

alter table public.profiles drop constraint profiles_bio_check;
alter table public.profiles add constraint profiles_bio_check check (char_length(bio) <= 2000) not valid;
