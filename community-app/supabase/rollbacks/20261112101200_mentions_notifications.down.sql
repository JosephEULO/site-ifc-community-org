-- Undo 20261112101200_mentions_notifications.sql. Tags and notifications are removed; the words keep
-- their @handles. "Who can tag me" goes back to the milestone 2 check.
drop function if exists public.mention_suggestions(text, int);
drop function if exists public.mark_notifications_read(bigint[]);
drop function if exists public.remove_my_tag(uuid, uuid);
drop trigger if exists forget_deleted_account on public.profiles;
drop function if exists private.forget_deleted_account();
drop trigger if exists notify_reaction on public.reactions;
drop function if exists private.notify_reaction();
drop trigger if exists notify_reply on public.comments;
drop function if exists private.notify_reply();
drop trigger if exists mentions_sync on public.posts;
drop trigger if exists mentions_sync on public.comments;
drop function if exists private.mentions_from_post();
drop function if exists private.mentions_from_comment();
drop function if exists private.sync_mentions(uuid, uuid, uuid, text);
drop function if exists private.wants(uuid, text);
drop function if exists private.notify(uuid, text, uuid, uuid, uuid, uuid, public.reaction_kind, text);
drop table if exists public.notifications;
drop table if exists public.mentions;
drop function if exists private.mentioned_handles(text);
drop function if exists private.member_can_read_post(uuid, uuid);

create or replace function private.can_tag(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null or target is null or target = auth.uid() then false
    when not exists (select 1 from public.profiles p where p.id = target and p.deleted_at is null) then false
    else case coalesce((select s.who_can_tag from public.account_settings s where s.profile_id = target), 'everyone')
      when 'everyone' then true
      when 'nobody' then false
      else exists (
        select 1 from public.space_members a
        join public.space_members b on b.space_id = a.space_id
        join public.spaces sp on sp.id = a.space_id
        where a.profile_id = auth.uid() and b.profile_id = target and sp.kind <> 'lounge')
    end
  end
$$;
drop function if exists private.can_tag_as(uuid, uuid);
