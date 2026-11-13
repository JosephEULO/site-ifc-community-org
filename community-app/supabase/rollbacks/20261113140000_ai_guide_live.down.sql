-- Undo milestone 9b (AI guide and Live). The guide account, its posts, jobs and log, Live sessions, their chat and
-- the camera counters are removed; replays saved to the Resource library are removed with their category.
-- The 'ai' and 'live' audit areas stay (PostgreSQL can't drop an enum value); nothing uses them afterwards.

drop trigger if exists forget_ai_live on public.profiles;
drop function if exists private.forget_ai_live();

drop function if exists public.save_live_settings(jsonb);
drop function if exists public.live_usage();
drop function if exists public.live_pass_role(uuid);
drop function if exists public.live_replay(uuid);
-- Milestone 3's rule for who may play a Stream video, without Live replays.
create or replace function private.can_play_video(video text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin()
    or exists (select 1 from public.posts p where p.media->>'streamUid' = video and private.can_see_post(p.id))
    or exists (select 1 from public.hero_slides s where s.upload_path = 'stream:' || video and private.can_see_hero(s.slider_id))
$$;
drop function if exists public.live_access(uuid);
drop function if exists public.moderate_live_message(uuid, text);
drop function if exists public.post_live_message(uuid, text, text);
drop function if exists public.add_camera_minutes(int);
drop function if exists public.end_live_session(uuid, text);
drop function if exists public.start_live_session(uuid, text, text, text, text, uuid);
drop function if exists private.camera_minutes_this_month();
drop function if exists private.live_link(text);
drop table if exists public.live_messages, public.live_session_links, public.live_camera;
drop table if exists public.live_sessions;
drop function if exists private.can_watch_live(uuid);
drop function if exists private.can_go_live(uuid, text);
drop function if exists private.live_on();
drop table if exists public.camera_minutes, public.live_settings;
drop policy if exists "Space resources follow the Space" on public.resources;
delete from public.resources where category_id = 'live-replays';
delete from public.resource_categories where id = 'live-replays';
alter table public.resources drop column if exists space_id;

drop function if exists public.my_guide_log();
drop function if exists public.guide_request_note(uuid, text);
drop function if exists public.save_guide_settings(jsonb);
drop function if exists public.guide_overview();
drop function if exists public.unsubscribe_guide_emails(text);
drop function if exists public.issue_guide_unsubscribe(uuid);
drop function if exists public.guide_release_job(bigint, text);
drop function if exists public.guide_store_output(bigint, text, int, int);
drop function if exists private.guide_send_dm(uuid, text);
drop function if exists private.guide_text_problems(text, int, text, text, text[]);
drop function if exists public.guide_claim_jobs(int);
drop trigger if exists guide_watch_films on public.films;
drop function if exists private.guide_watch_films();
drop trigger if exists guide_watch_comments on public.comments;
drop function if exists private.guide_watch_comments();
drop trigger if exists guide_watch_posts on public.posts;
drop function if exists private.guide_watch_posts();
drop function if exists private.mentions_guide(text);
drop function if exists public.guide_plan_jobs();
drop function if exists private.guide_home_space(uuid);
drop function if exists private.queue_guide_job(text, text, uuid, uuid, uuid, uuid, uuid, jsonb, uuid);
drop function if exists private.guide_people_like(uuid, int);
drop function if exists private.guide_member_facts(uuid);
drop function if exists private.guide_job_problem(public.guide_jobs);
drop function if exists private.guide_job_category(text);
drop function if exists private.ai_spend_this_month();
drop trigger if exists price_ai_usage on public.ai_usage;
drop function if exists private.price_ai_usage();
drop function if exists private.model_price(text);
delete from public.ai_usage where feature = 'guide';
alter table public.ai_usage drop column if exists cost_usd;
alter table public.ai_usage drop constraint ai_usage_feature_check;
alter table public.ai_usage add constraint ai_usage_feature_check check (feature in ('support'));
drop trigger if exists log_support_reply on public.support_messages;
drop function if exists private.log_support_reply();
drop function if exists private.guide_log_line(text, text, text, bigint, uuid, uuid, uuid, text);
drop table if exists public.guide_unsubscribes, public.guide_jobs, public.guide_log;
drop function if exists private.guide_may_email(uuid);
drop function if exists private.guide_may_message(uuid);
drop function if exists private.guide_may_tag(uuid);
drop function if exists private.guide_can_consider(uuid);
drop function if exists private.is_guide_space(uuid);
drop function if exists private.guide_id();
drop table if exists public.guide_spaces, public.guide_settings;

-- The guide account and everything it wrote (its posts and comments go with the profile; its messages lose their sender).
delete from public.direct_messages where sender_id = 'a1de0000-0000-4000-8000-000000000001';
delete from auth.users where id = 'a1de0000-0000-4000-8000-000000000001';

drop trigger if exists refuse_ai_space_role on public.space_members;
drop trigger if exists refuse_ai_space_role on public.space_moderators;
drop function if exists private.refuse_ai_space_role();

-- Cards and the member directory as milestone 7 left them.
revoke select (is_ai) on public.profiles from anon;
create or replace function private.member_card(p public.profiles) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar', p.avatar,
      'platform_role', p.platform_role,
      'profile_roles', coalesce((select jsonb_agg(jsonb_build_object('role_id', pr.role_id, 'rank', pr.rank, 'display_label', pr.display_label) order by pr.rank)
        from public.profile_roles pr where pr.profile_id = p.id), '[]'))
    || case when private.sees_full_profile(p.id) then jsonb_build_object('location', p.location, 'pronouns', p.pronouns,
         'open_to_collaborate', p.open_to_collaborate, 'created_at', p.created_at) else '{}'::jsonb end
$$;

create or replace function public.find_members(role text default null, category text default null, department text default null,
  query text default null, primary_only boolean default false, space uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  q text := lower(btrim(coalesce(query, '')));
  signed_in boolean := auth.uid() is not null;
begin
  if space is not null then
    if not private.can_see_space(space) or not private.can_see_space_members(space) then return null; end if;
  elsif not coalesce((select m.enabled from public.community_modules m where m.id = 'members'), true) then
    return '[]'::jsonb;
  end if;
  return coalesce((select jsonb_agg(private.member_card(x.prof) order by x.display_name, x.handle) from (
    select p as prof, p.display_name, p.handle from public.profiles p
    where p.deleted_at is null and p.trashed_at is null
      and (space is null or exists (select 1 from public.space_members sm where sm.space_id = space and sm.profile_id = p.id))
      and (role is null and category is null and department is null or exists (
        select 1 from public.profile_roles pr join public.roles r on r.id = pr.role_id
        where pr.profile_id = p.id and (not primary_only or pr.rank = 1)
          and (role is null or r.id = role) and (category is null or r.category_id = category)
          and (department is null or r.department_id = department)))
      and (q = '' or lower(p.display_name) like '%' || q || '%' or lower(p.handle::text) like '%' || q || '%'
        -- Visitors can't search by what their card leaves out, such as a location.
        or (signed_in or private.profile_is_public(p.id)) and lower(p.location) like '%' || q || '%'
        or exists (
          select 1 from public.profile_roles pr join public.roles r on r.id = pr.role_id join public.role_categories c on c.id = r.category_id
          where pr.profile_id = p.id and (not primary_only or pr.rank = 1)
            and (lower(r.label) like '%' || q || '%' or lower(c.label) like '%' || q || '%' or lower(coalesce(pr.display_label, '')) like '%' || q || '%'
              or exists (select 1 from unnest(r.aliases || r.display_labels) a where lower(a) like '%' || q || '%'))))
    order by p.display_name, p.handle
    limit 500) x), '[]'::jsonb);
end $$;

-- Settings, notifications and emails as milestone 9 left them.
create or replace function private.wants_notice(recipient uuid, what text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case what
      when 'mention' then s.notify_mentions
      when 'reply' then s.notify_comments
      when 'answer' then s.notify_comments
      when 'best_answer' then s.notify_comments
      when 'film_feedback' then s.notify_comments
      when 'event_update' then s.notify_events
      when 'waitlist_spot' then s.notify_events
      when 'space_post' then s.notify_space_activity
      when 'message' then s.notify_messages
      else true
    end
    from public.account_settings s where s.profile_id = recipient), true)
$$;
alter table public.account_settings drop column if exists notify_live, drop column if exists guide_mention, drop column if exists guide_introduce,
  drop column if exists guide_message, drop column if exists guide_email;

delete from public.email_outbox where template in ('guide_welcome', 'guide_checkin', 'guide_note');
alter table public.email_outbox drop constraint email_outbox_template_check;
alter table public.email_outbox add constraint email_outbox_template_check check (template in (
  'lab_received', 'lab_approved', 'lab_declined', 'lab_info_requested', 'trial_ending', 'payment_failed',
  'member_invite', 'bug_report', 'support_person', 'health_alert', 'weekly_digest'));

delete from public.notifications where kind = 'live_now';
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'mention', 'reply', 'reaction', 'report_outcome', 'invite_accepted',
  'event_update', 'waitlist_spot', 'answer', 'best_answer', 'listing_contact', 'space_post',
  'message', 'application', 'application_update', 'join_request', 'join_answer', 'film_feedback', 'film_review', 'film_award'));

delete from public.module_access where module_id = 'live';
delete from public.community_modules where id = 'live';
