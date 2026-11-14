-- Each AI guide's "AI" tag can be turned on or off (Joey, 2026-11-14).
--
-- The tag is the small "AI" mark beside a guide's name in the feed, comments, Messages, Live and its own page. It now
-- has a switch in Admin > Guides, one per guide, on for every guide that exists and every new one. The setting lives on
-- the guide's account (profiles.ai_tag), so every card that already carries is_ai carries it too. It changes nothing
-- else: the guide is still an AI account with no powers, its page still says it is an AI guide, a chat with it still
-- says an AI writes the replies, and its emails still sign off as AI. Only the Super Admin can change it, through
-- save_guide. On member accounts the column means nothing.

alter table public.profiles add column ai_tag boolean not null default true;
comment on column public.profiles.ai_tag is 'AI accounts only: whether the "AI" tag shows beside the name. Set per guide in Admin > Guides.';
grant select (ai_tag) on public.profiles to anon;

-- Members may update their own profile row; this column is not theirs to change (it is ignored on member accounts,
-- but kept read-only all the same).
create function private.keep_ai_tag() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.ai_tag is distinct from old.ai_tag and coalesce(current_setting('ifc.ai_tag_change', true), '') <> 'on' then
    new.ai_tag := old.ai_tag;
  end if;
  return new;
end $$;
create trigger keep_ai_tag before update of ai_tag on public.profiles for each row execute function private.keep_ai_tag();

create function private.apply_ai_tag(which uuid, settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if settings ? 'aiTagOn' and jsonb_typeof(settings->'aiTagOn') = 'boolean' then
    perform set_config('ifc.ai_tag_change', 'on', true);
    update public.profiles p set ai_tag = (settings->>'aiTagOn')::boolean
      from public.guides g where g.id = which and p.id = g.profile_id and p.is_ai;
    perform set_config('ifc.ai_tag_change', '', true);
  end if;
end $$;
revoke all on function private.apply_ai_tag(uuid, jsonb), private.keep_ai_tag() from public, anon, authenticated;

create or replace function private.member_card(p public.profiles) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'handle', p.handle, 'display_name', p.display_name, 'avatar', p.avatar,
      'platform_role', p.platform_role, 'is_ai', p.is_ai, 'ai_tag', p.ai_tag,
      'profile_roles', coalesce((select jsonb_agg(jsonb_build_object('role_id', pr.role_id, 'rank', pr.rank, 'display_label', pr.display_label) order by pr.rank)
        from public.profile_roles pr where pr.profile_id = p.id), '[]'))
    || case when private.sees_full_profile(p.id) then jsonb_build_object('location', p.location, 'pronouns', p.pronouns,
         'open_to_collaborate', p.open_to_collaborate, 'created_at', p.created_at) else '{}'::jsonb end
$$;

create or replace function private.guide_json(g public.guides) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', g.id, 'isDefault', g.is_default, 'guideOn', g.guide_on, 'scope', g.scope, 'instructions', g.instructions,
    'tonePreset', g.tone_preset, 'personality', g.personality, 'provider', g.provider, 'model', g.model,
    'welcomeOn', g.welcome_on, 'introductionsOn', g.introductions_on, 'startersOn', g.starters_on, 'nudgesOn', g.nudges_on,
    'milestonesOn', g.milestones_on, 'repliesOn', g.replies_on, 'quietRepliesOn', g.quiet_replies_on, 'spaceWelcomeOn', g.space_welcome_on,
    'chatOn', g.chat_on, 'welcomeEmailOn', g.welcome_email_on, 'checkinEmailOn', g.checkin_email_on,
    'nudgeAfterHours', g.nudge_after_hours, 'quietAfterHours', g.quiet_after_hours, 'introductionsPerWeek', g.introductions_per_week,
    'startersPerWeek', g.starters_per_week, 'checkinAfterDays', g.checkin_after_days,
    'aiTagOn', p.ai_tag, 'profileId', p.id, 'handle', p.handle, 'name', p.display_name, 'avatar', p.avatar, 'bio', coalesce(p.bio, ''),
    'spaceIds', coalesce((select jsonb_agg(a.space_id order by a.added_at) from public.guide_assignments a where a.guide_id = g.id), '[]'),
    'live', private.guide_is_live(g.id),
    'today', jsonb_build_object(
      'posts', (select count(*) from public.guide_log l where l.guide_id = g.id and l.action in ('post', 'comment') and l.at >= date_trunc('day', now())),
      'messages', (select count(*) from public.guide_log l where l.guide_id = g.id and l.action = 'message' and l.at >= date_trunc('day', now())),
      'chats', (select count(*) from public.guide_log l where l.guide_id = g.id and l.action = 'chat' and l.at >= date_trunc('day', now()))))
  from public.profiles p where p.id = g.profile_id
$$;

create or replace function public.guide_profile(handle text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); g public.guides; p public.profiles;
begin
  if me is null or not private.is_active_member(me) then return null; end if;
  select * into p from public.profiles x where x.handle = lower(regexp_replace(coalesce(guide_profile.handle, ''), '^@', '')) and x.is_ai;
  select * into g from public.guides x where x.profile_id = p.id;
  if g.id is null then return null; end if;
  return jsonb_build_object(
    'profileId', p.id, 'guideId', g.id, 'handle', p.handle, 'displayName', p.display_name, 'avatar', p.avatar, 'bio', coalesce(p.bio, ''), 'aiTagOn', p.ai_tag,
    'tonePreset', g.tone_preset, 'live', private.guide_is_live(g.id), 'chatOpen', private.guide_chat_open(p.id),
    'spaces', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug) order by s.kind desc, s.name)
      from public.spaces s where private.guide_acts_in(g.id, s.id) and private.can_see_space(s.id)), '[]'),
    'recentPosts', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'body', left(x.body, 400), 'createdAt', x.created_at,
        'space', jsonb_build_object('name', s.name, 'slug', s.slug)) order by x.created_at desc)
      from (select * from public.posts q where q.author_id = p.id and q.hidden_at is null and q.trashed_at is null
              and q.space_id is not null and private.can_see_space(q.space_id) order by q.created_at desc limit 5) x
      join public.spaces s on s.id = x.space_id), '[]'));
end $$;

create or replace function public.save_guide(guide uuid, settings jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare which uuid := guide; before_row jsonb; account uuid; nm text := nullif(btrim(settings->>'name'), '');
begin
  if not private.is_super_admin() or private.is_ai_account(auth.uid()) then raise exception 'Only the Super Admin makes and changes guides.'; end if;
  if which is null then
    if nm is null or char_length(nm) not between 2 and 40 then raise exception 'Give the guide a name of 2 to 40 characters.'; end if;
    if (select count(*) from public.guides) >= 50 then raise exception 'That''s 50 guides, the most there can be.'; end if;
    account := gen_random_uuid();
    perform private.create_guide_account(account, nm,
      'guide-' || coalesce(nullif(left(regexp_replace(regexp_replace(lower(nm), '[^a-z0-9]+', '-', 'g'), '(^-+|-+$)', '', 'g'), 20), ''), 'ai'));
    insert into public.guides (profile_id, scope) values (account, 'draft') returning id into which;
    perform private.apply_guide_patch(which, settings);
    perform private.apply_ai_tag(which, settings);
    perform private.write_audit_about('ai', 'Made an AI guide', null, null, null, (select private.guide_json(g) - 'today' - 'live' from public.guides g where g.id = which));
  else
    select private.guide_json(g) - 'today' - 'live' into before_row from public.guides g where g.id = which;
    if before_row is null then raise exception 'That guide isn''t here.'; end if;
    perform private.apply_guide_patch(which, settings);
    perform private.apply_ai_tag(which, settings);
    perform private.write_audit_about('ai', 'Changed an AI guide''s settings', null, null, before_row,
      (select private.guide_json(g) - 'today' - 'live' from public.guides g where g.id = which));
  end if;
  return which;
end $$;

create or replace function public.my_conversations(include_archived boolean default false) returns table (
  conversation_id uuid, member jsonb, last_body text, last_sender uuid, last_message_at timestamptz, unread int, archived boolean, can_reply boolean)
language sql stable security definer set search_path = '' as $$
  select c.id,
    jsonb_build_object('id', p.id, 'handle', p.handle, 'displayName', p.display_name, 'avatar', p.avatar, 'isAi', p.is_ai, 'aiTag', p.ai_tag),
    (select d.body from public.direct_messages d where d.conversation_id = c.id and d.hidden_at is null order by d.created_at desc limit 1),
    (select d.sender_id from public.direct_messages d where d.conversation_id = c.id and d.hidden_at is null order by d.created_at desc limit 1),
    c.last_message_at,
    (select count(*)::int from public.direct_messages d where d.conversation_id = c.id and d.hidden_at is null and d.sender_id is distinct from auth.uid()
       and (mine.last_read_at is null or d.created_at > mine.last_read_at)),
    mine.hidden_at is not null,
    case when p.is_ai then private.guide_chat_open(p.id) and not private.blocked_between(auth.uid(), p.id) else private.can_message(auth.uid(), p.id) end
  from public.conversation_members mine
  join public.conversations c on c.id = mine.conversation_id
  join public.conversation_members other on other.conversation_id = c.id and other.profile_id <> mine.profile_id
  join public.profiles p on p.id = other.profile_id
  where mine.profile_id = auth.uid() and (include_archived or mine.hidden_at is null)
    and p.trashed_at is null and not private.blocked_between(auth.uid(), p.id)
  order by c.last_message_at desc
  limit 200
$$;
