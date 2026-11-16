-- Undo 20261117021000_safe_remove_demo: "Remove demo content" deletes demo items without moving real members' posts,
-- resources and casting calls out first (the earlier behaviour; demo challenges still go when that module is installed).
create or replace function public.remove_demo_content() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare people uuid[]; n_people int; n_projects int; n_spaces int; n_events int; n_calls int; n_challenges int := 0;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can remove demo content.'; end if;
  select coalesce(array_agg(p.id), '{}') into people from public.profiles p where p.is_demo;
  n_people := cardinality(people);
  delete from public.conversations c where exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.profile_id = any (people));
  delete from public.casting_calls where is_demo or created_by = any (people);
  get diagnostics n_calls = row_count;
  if to_regclass('public.challenges') is not null then
    execute 'delete from public.challenges where is_demo';
    get diagnostics n_challenges = row_count;
  end if;
  delete from public.events where is_demo;
  get diagnostics n_events = row_count;
  delete from public.projects where is_demo;
  get diagnostics n_projects = row_count;
  delete from public.spaces where is_demo;
  get diagnostics n_spaces = row_count;
  delete from auth.users where id = any (people);
  update public.community_modules set enabled = false, updated_at = now() where id = 'demo_content';
  perform private.write_audit('module', 'Removed demo content', n_people || ' people, ' || n_projects || ' projects, ' || n_spaces || ' Spaces, ' || n_events || ' events, ' || n_calls || ' casting calls, ' || n_challenges || ' challenges');
  return jsonb_build_object('people', n_people, 'projects', n_projects, 'spaces', n_spaces, 'events', n_events, 'castingCalls', n_calls, 'challenges', n_challenges);
end $$;
