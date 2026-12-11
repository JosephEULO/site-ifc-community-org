-- Undo 20261117100000_challenges.sql. This removes the Challenges module with every challenge, entry and uploaded-script
-- record in it, and the kickoff and screening events it made, so only run it if you mean to. The older Challenges
-- (Projects marked "Challenge") are not touched.
delete from public.events e where e.id in (select c.kickoff_event_id from public.challenges c union select c.screening_event_id from public.challenges c);
drop function if exists public.challenge_entries_for(uuid);
drop function if exists public.challenges_list();
drop function if exists private.has_challenge_entry(uuid);
drop function if exists private.challenge_entry_count(uuid);
drop function if exists public.publish_challenge_results(uuid, boolean);
drop function if exists public.set_challenge_entry_hidden(uuid, boolean, text);
drop function if exists public.set_challenge_entry_award(uuid, text, int);
drop function if exists public.withdraw_challenge_entry(uuid);
drop function if exists public.submit_challenge_entry(uuid, jsonb);
drop function if exists public.delete_challenge(uuid);
drop function if exists public.save_challenge(uuid, jsonb);
drop function if exists private.sync_challenge_events(uuid);
drop function if exists private.challenges_space();
drop policy if exists "writers and the team read challenge scripts" on storage.objects;
drop policy if exists "members upload their own challenge script" on storage.objects;
drop function if exists private.can_read_challenge_script(text);
drop function if exists private.can_upload_challenge_script(text);
delete from storage.objects where bucket_id = 'challenge-scripts';
delete from storage.buckets where id = 'challenge-scripts';
drop table if exists public.challenge_entries;
drop table if exists public.challenges;
drop function if exists private.challenges_staff();
drop function if exists private.challenges_on();
delete from public.community_modules where id = 'challenges';

-- remove_demo_content() as it was before (20261116160000_demo_content.sql).
create or replace function public.remove_demo_content() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare people uuid[]; n_people int; n_projects int; n_spaces int; n_events int; n_calls int;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can remove demo content.'; end if;
  select coalesce(array_agg(p.id), '{}') into people from public.profiles p where p.is_demo;
  n_people := cardinality(people);
  -- Chats with demo people go first, whole conversations included.
  delete from public.conversations c where exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.profile_id = any (people));
  delete from public.casting_calls where is_demo or created_by = any (people);
  get diagnostics n_calls = row_count;
  delete from public.events where is_demo;
  get diagnostics n_events = row_count;
  delete from public.projects where is_demo;
  get diagnostics n_projects = row_count;
  delete from public.spaces where is_demo;
  get diagnostics n_spaces = row_count;
  delete from auth.users where id = any (people);
  update public.community_modules set enabled = false, updated_at = now() where id = 'demo_content';
  perform private.write_audit('module', 'Removed demo content', n_people || ' people, ' || n_projects || ' projects, ' || n_spaces || ' Spaces, ' || n_events || ' events, ' || n_calls || ' casting calls');
  return jsonb_build_object('people', n_people, 'projects', n_projects, 'spaces', n_spaces, 'events', n_events, 'castingCalls', n_calls);
end $$;
-- The audit log keeps its entries, so its list of kinds keeps the challenge ones.
