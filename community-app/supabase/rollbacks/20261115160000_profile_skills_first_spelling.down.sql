-- Undoes 20261115160000_profile_skills_first_spelling.sql: back to 20261115120000's save_profile_skills.
create or replace function public.save_profile_skills(member uuid, skills text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  old public.profiles;
  tidy text[];
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into old from public.profiles p where p.id = member and p.deleted_at is null;
  if old.id is null then raise exception 'Profile not found.'; end if;
  if not private.can_edit_profile(member) then raise exception 'You can only change your own skills.'; end if;
  -- Trim each one, squeeze spaces, drop empties and repeats (ignoring case), keep the order given.
  select coalesce(array_agg(s order by first_at), '{}') into tidy from (
    select min(s) as s, min(n) as first_at from (
      select regexp_replace(btrim(x), '\s+', ' ', 'g') as s, n from unnest(coalesce(skills, '{}')) with ordinality as t(x, n)
    ) a where s <> '' group by lower(s)
  ) b;
  if cardinality(tidy) > 25 then raise exception 'Up to 25 skills.'; end if;
  if exists (select 1 from unnest(tidy) s where char_length(s) > 40) then raise exception 'Each skill can be up to 40 characters.'; end if;
  if old.skills = tidy then return; end if;
  update public.profiles p set skills = tidy where p.id = member;
  if member <> auth.uid() then
    perform private.write_audit_about('member', 'Edited ' || old.display_name || '''s profile', 'member', member::text,
      jsonb_build_object('skills', old.skills), jsonb_build_object('skills', tidy), 'Changed their skills');
  end if;
end $$;
