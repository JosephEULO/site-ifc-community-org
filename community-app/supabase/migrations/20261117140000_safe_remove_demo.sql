-- "Remove demo content" no longer takes real members' work with it (code check H2, Nov 16). Deleting demo Spaces,
-- projects, events and casting calls cascades into rows real members own. Now, before anything is deleted:
--   - real members' posts in demo Spaces move to the members-only feed (with their comments and reactions),
--   - real members' resources in demo Spaces stay in the library, no longer tied to a Space,
--   - real members' casting calls under a demo project stay, no longer tied to the project.
--   - moderation reports and real members' notices tied to a demo Space stay, no longer tied to the Space.
-- What still goes is only activity that means nothing without the demo item: RSVPs to demo events, applications to
-- demo casting calls, join requests to demo projects, saves and follows of demo items, live rooms and meetings held in
-- demo Spaces, and chats with demo people (the member's own messages in those chats included).
-- The result counts what was kept and what went, and the audit log records both.
-- Built on file 32's version: it also removes demo challenges when the Challenges module is installed.
create or replace function public.remove_demo_content() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  people uuid[]; demo_spaces uuid[]; demo_projects uuid[]; demo_events uuid[]; demo_calls uuid[];
  n_people int; n_projects int; n_spaces int; n_events int; n_calls int; n_challenges int := 0;
  kept_posts int; kept_resources int; kept_calls int; gone_chats int; gone_rsvps int; gone_apps int;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can remove demo content.'; end if;
  select coalesce(array_agg(p.id), '{}') into people from public.profiles p where p.is_demo;
  select coalesce(array_agg(s.id), '{}') into demo_spaces from public.spaces s where s.is_demo;
  select coalesce(array_agg(x.id), '{}') into demo_projects from public.projects x where x.is_demo;
  select coalesce(array_agg(e.id), '{}') into demo_events from public.events e where e.is_demo;
  select coalesce(array_agg(c.id), '{}') into demo_calls from public.casting_calls c where c.is_demo or c.created_by = any (people);
  n_people := cardinality(people);

  -- Keep real members' work.
  -- A discussion needs a Space (check_discussion), so a moved discussion becomes an ordinary post.
  update public.posts set space_id = null, category_id = null, visibility = 'members',
      kind = case when kind = 'discussion' then 'post' else kind end
    where space_id = any (demo_spaces) and not (author_id = any (people));
  get diagnostics kept_posts = row_count;
  update public.resources set space_id = null where space_id = any (demo_spaces) and not coalesce(created_by = any (people), false);
  get diagnostics kept_resources = row_count;
  update public.casting_calls set project_id = null
    where project_id = any (demo_projects) and not (id = any (demo_calls));
  get diagnostics kept_calls = row_count;

  -- Moderation reports and real members' notices keep their history, no longer tied to the Space.
  update public.reports set space_id = null where space_id = any (demo_spaces);
  update public.notifications set space_id = null where space_id = any (demo_spaces) and not (profile_id = any (people));

  -- Count the real activity that goes with the demo items, for the result and the audit log.
  select count(*) into gone_chats from public.conversations c
    where exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.profile_id = any (people));
  select count(*) into gone_rsvps from public.event_rsvps r where r.event_id = any (demo_events) and not (r.profile_id = any (people));
  select count(*) into gone_apps from public.applications a where a.casting_call_id = any (demo_calls) and not (a.applicant_id = any (people));

  -- Chats with demo people go first, whole conversations included.
  delete from public.conversations c where exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.profile_id = any (people));
  delete from public.casting_calls where id = any (demo_calls);
  get diagnostics n_calls = row_count;
  if to_regclass('public.challenges') is not null then
    execute 'delete from public.challenges where is_demo';
    get diagnostics n_challenges = row_count;
  end if;
  delete from public.events where id = any (demo_events);
  get diagnostics n_events = row_count;
  delete from public.projects where id = any (demo_projects);
  get diagnostics n_projects = row_count;
  delete from public.spaces where id = any (demo_spaces);
  get diagnostics n_spaces = row_count;
  delete from auth.users where id = any (people);
  update public.community_modules set enabled = false, updated_at = now() where id = 'demo_content';
  perform private.write_audit('module', 'Removed demo content',
    n_people || ' people, ' || n_projects || ' projects, ' || n_spaces || ' Spaces, ' || n_events || ' events, ' || n_calls || ' casting calls, '
    || n_challenges || ' challenges. Kept real members'' ' || kept_posts || ' posts, ' || kept_resources || ' resources, ' || kept_calls
    || ' casting calls. Removed with them: ' || gone_chats || ' chats with demo people, ' || gone_rsvps || ' RSVPs, ' || gone_apps || ' applications.');
  return jsonb_build_object('people', n_people, 'projects', n_projects, 'spaces', n_spaces, 'events', n_events, 'castingCalls', n_calls,
    'challenges', n_challenges, 'keptPosts', kept_posts, 'keptResources', kept_resources, 'keptCastingCalls', kept_calls,
    'removedChats', gone_chats, 'removedRsvps', gone_rsvps, 'removedApplications', gone_apps);
end $$;
revoke execute on function public.remove_demo_content() from public, anon;
grant execute on function public.remove_demo_content() to authenticated;
