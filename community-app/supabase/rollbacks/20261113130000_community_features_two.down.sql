-- Undo milestone 9 (community features II). Messages, Lounge chat, join requests, casting calls, jobs,
-- applications and films are removed; projects themselves stay.

drop trigger if exists forget_community_two on public.profiles;
drop function if exists private.forget_community_two();

drop function if exists public.film_vote_counts(uuid[]);
drop function if exists public.remove_film_award(uuid);
drop function if exists public.give_film_award(uuid, text);
drop function if exists public.vote_for_film(uuid, boolean);
drop function if exists public.hide_film_feedback(uuid, boolean);
drop function if exists public.add_film_feedback(uuid, text, int);
drop function if exists public.withdraw_film(uuid);
drop function if exists public.review_film(uuid, text, text);
drop function if exists public.submit_film(jsonb);
drop function if exists public.set_application_status(uuid, text);
drop function if exists public.apply(uuid, uuid, text, text);
drop function if exists public.save_job(uuid, jsonb);
drop function if exists public.save_casting_call(uuid, jsonb);
drop function if exists private.posting_problems(text, jsonb);
drop function if exists public.leave_project(uuid, uuid);
drop function if exists public.withdraw_join_request(uuid);
drop function if exists public.answer_join_request(uuid, boolean);
drop function if exists public.request_to_join(uuid, text, text);
drop function if exists public.resolve_chat_report(uuid, uuid, text);
drop function if exists public.chat_report_queue();
drop function if exists public.report_message(uuid, uuid, text, text);
drop function if exists public.hide_lounge_message(uuid, boolean);
drop function if exists public.post_lounge_message(text);
drop function if exists public.block_member(uuid, boolean);
drop function if exists public.my_conversations(boolean);
drop function if exists public.archive_conversation(uuid, boolean);
drop function if exists public.mark_conversation_read(uuid);
drop function if exists public.send_direct_message(uuid, text);
drop function if exists public.can_message_member(uuid);

drop table if exists public.film_awards, public.film_votes, public.film_feedback;
drop table if exists public.films;
drop function if exists private.can_watch_film(uuid);
drop table if exists public.applications;
drop function if exists private.posted_by_me(uuid, uuid);
drop table if exists public.jobs, public.casting_calls;
drop table if exists public.project_requests, public.project_members;
drop function if exists private.owns_project(uuid);
drop table if exists public.message_reports, public.lounge_messages;
drop table if exists public.direct_messages, public.conversation_members, public.conversations;
drop function if exists private.can_message(uuid, uuid);
drop function if exists private.in_conversation(uuid);
drop function if exists private.blocked_between(uuid, uuid);
drop table if exists public.member_blocks;
drop function if exists private.is_active_member(uuid);
drop function if exists private.notify_link(uuid, text, uuid, text, text);

-- Notification settings and kinds as milestone 8 left them.
create or replace function private.wants_notice(recipient uuid, what text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case what
      when 'mention' then s.notify_mentions
      when 'reply' then s.notify_comments
      when 'answer' then s.notify_comments
      when 'best_answer' then s.notify_comments
      when 'event_update' then s.notify_events
      when 'waitlist_spot' then s.notify_events
      when 'space_post' then s.notify_space_activity
      else true
    end
    from public.account_settings s where s.profile_id = recipient), true)
$$;
alter table public.account_settings drop column if exists notify_messages;
delete from public.notifications where kind in ('message', 'application', 'application_update', 'join_request', 'join_answer', 'film_feedback', 'film_review', 'film_award');
alter table public.notifications drop column if exists link;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'mention', 'reply', 'reaction', 'report_outcome', 'invite_accepted',
  'event_update', 'waitlist_spot', 'answer', 'best_answer', 'listing_contact', 'space_post'));

delete from public.module_access where module_id in ('jobs', 'rough_cuts', 'screening');
delete from public.community_modules where id in ('lounge_chat', 'casting', 'jobs', 'rough_cuts', 'screening');
