-- Undo 20261113120000_community_features.sql. Removes saved posts, tags, search, RSVPs and the waitlist, Actors &
-- Crew listings and contacts, polls and question votes, the resource library (its bucket goes only when empty),
-- discussions, Discovery settings and the weekly digest. Notifications of the new kinds are deleted, and
-- notify() goes back to checking settings only where each caller did.

drop function if exists public.queue_weekly_digest();
drop table if exists public.digest_runs;
drop function if exists public.members_near(text, int);
drop function if exists public.save_discovery_settings(jsonb);
drop table if exists public.discovery_settings;

drop function if exists public.search(text, text[], int);
drop index if exists public.posts_search;
drop index if exists public.events_search;
drop index if exists public.projects_search;

drop function if exists public.space_discussions(uuid, uuid, int);
drop trigger if exists check_discussion on public.posts;
drop function if exists private.check_discussion();

drop policy if exists "the team uploads resource files" on storage.objects;
drop policy if exists "members download resources they can open" on storage.objects;
do $$
begin
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.buckets b where b.id = 'resources' and not exists (select 1 from storage.objects o where o.bucket_id = b.id);
end $$;
drop table if exists public.resource_versions;
drop function if exists private.bump_resource_version();
drop table if exists public.resources;
drop function if exists private.can_read_resource(uuid);
drop table if exists public.resource_categories;

drop trigger if exists skip_reply_on_questions on public.notifications;
drop function if exists private.skip_reply_on_questions();
drop trigger if exists notify_question_answer on public.comments;
drop function if exists private.notify_question_answer();
drop function if exists public.choose_best_answer(uuid, uuid);
drop function if exists public.ask_question(uuid);
drop table if exists public.answer_votes;
drop function if exists public.poll_results(uuid);
drop function if exists public.vote_in_poll(uuid, int);
drop function if exists public.create_poll(uuid, text[], timestamptz);
drop table if exists public.poll_votes;
drop table if exists public.poll_options;

drop function if exists public.contact_listing(uuid, text, text);
drop table if exists public.talent_contacts;
drop function if exists public.my_talent_access();
drop function if exists public.find_talent(text, text, text, text, boolean, int);
drop table if exists public.talent_listings;
drop function if exists private.touch_listing();
drop function if exists private.can_search_talent();
drop function if exists private.can_be_listed(uuid);

drop function if exists public.event_attendance(uuid);
drop function if exists private.rsvp_counts(uuid);
drop trigger if exists after_event_change on public.events;
drop function if exists private.after_event_change();
drop table if exists public.event_rsvps;
drop function if exists private.after_rsvp_change();
drop function if exists private.promote_waitlist(uuid);
drop function if exists private.check_rsvp();
drop function if exists private.can_manage_event(uuid);
alter table public.events drop column if exists capacity, drop column if exists registration_required, drop column if exists registration_closes_at;

drop function if exists public.popular_tags(int);
drop trigger if exists sync_post_tags on public.posts;
drop function if exists private.sync_post_tags();
drop function if exists private.tags_in(text);
drop table if exists public.post_tags;

drop table if exists public.saved_posts;

alter table public.posts drop column if exists category_id;
drop table if exists public.discussion_categories;
alter table public.posts drop column if exists kind, drop column if exists title, drop column if exists closes_at, drop column if exists best_answer_id;

drop function if exists private.notify_event(uuid, text, uuid, uuid, text);
create or replace function private.notify(recipient uuid, what text, actor uuid, post uuid default null, comment uuid default null,
  space uuid default null, reaction public.reaction_kind default null, detail text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (profile_id, kind, actor_id, post_id, comment_id, space_id, reaction, detail)
  select recipient, what, actor, post, comment, space, reaction, detail
  where recipient is not null and recipient is distinct from actor
    and exists (select 1 from public.profiles p where p.id = recipient and p.deleted_at is null)
$$;
drop function if exists private.wants_notice(uuid, text);

delete from public.email_outbox where template = 'weekly_digest';
alter table public.email_outbox drop constraint email_outbox_template_check;
alter table public.email_outbox add constraint email_outbox_template_check
  check (template in ('lab_received', 'lab_approved', 'lab_declined', 'lab_info_requested', 'trial_ending', 'payment_failed',
    'member_invite', 'bug_report', 'support_person', 'health_alert'));

alter table public.account_settings drop column if exists show_online;

delete from public.notifications where kind not in ('mention', 'reply', 'reaction', 'report_outcome', 'invite_accepted');
alter table public.notifications drop column if exists event_id;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('mention', 'reply', 'reaction', 'report_outcome', 'invite_accepted'));

delete from public.space_modules where module_id = 'discussions';
alter table public.space_modules drop constraint space_modules_module_id_check;
alter table public.space_modules add constraint space_modules_module_id_check check (module_id in ('activity', 'events', 'members_list'));

delete from public.module_access where module_id = 'resources';
delete from public.community_modules where id in ('discovery', 'polls', 'resources');
