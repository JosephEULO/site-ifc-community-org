-- Phase 2, milestone 3: reporting a post or comment, and the moderation queue.
--   * Any signed-in member can report a post or comment they can see (not their own), with a reason from a
--     fixed list and an optional note (needed for "Something else"). One open report per member per item.
--   * The queue: community moderators and Super Admins see every open report; a Space's moderators see the
--     reports in the Spaces they moderate (Joey, option B). Reporters aren't named in the queue.
--   * Resolving: dismiss (no action), or hide the post or comment (the same soft hide as before: nothing is
--     deleted, and it can be restored). One decision closes every open report on that item, each reporter
--     gets a notification with the outcome, and the audit log records the report and the decision.
-- Undo: supabase/rollbacks/20261112101300_reports.down.sql

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  -- The post's Space, so a Space's moderators see its reports.
  space_id uuid references public.spaces (id) on delete cascade,
  reporter_id uuid references public.profiles (id) on delete set null,
  -- REPORT_REASONS in src/core/moderation/reports.ts. Keep the two lists the same.
  reason text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'privacy', 'copyright', 'other')),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  -- The moment of the report itself (not of its transaction), so the queue keeps the order they came in.
  created_at timestamptz not null default clock_timestamp(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  resolution_note text check (char_length(resolution_note) <= 500),
  constraint something_else_needs_a_note check (reason <> 'other' or char_length(btrim(note)) > 0),
  constraint resolved_when_closed check ((status = 'open') = (resolved_at is null))
);
create unique index reports_one_open_per_member on public.reports (reporter_id, post_id, comment_id) nulls not distinct where status = 'open';
create index reports_open on public.reports (created_at) where status = 'open';

create function private.reason_label(reason text) returns text
language sql immutable set search_path = '' as $$
  select case reason
    when 'spam' then 'Spam or scam' when 'harassment' then 'Harassment or bullying' when 'hate' then 'Hate or discrimination'
    when 'sexual' then 'Sexual content' when 'violence' then 'Violence or threats' when 'privacy' then 'Private information'
    when 'copyright' then 'Someone else''s work without permission' else 'Something else' end
$$;

-- Report a post (comment null) or one of its comments. Returns the report's id.
create function public.report_content(post uuid, reason text, note text default '', comment uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.posts;
  c public.comments;
  clean text := btrim(coalesce(note, ''));
  result uuid;
begin
  if me is null then raise exception 'Join the Collective to report something.'; end if;
  if exists (select 1 from public.profiles x where x.id = me and x.deleted_at is not null) then raise exception 'This account was deleted.'; end if;
  select * into p from public.posts x where x.id = report_content.post;
  if p.id is null or not private.can_see_post(p.id) then raise exception 'Post not found.'; end if;
  if comment is not null then
    select * into c from public.comments x where x.id = report_content.comment and x.post_id = p.id;
    if c.id is null or (c.hidden_at is not null and not private.can_moderate_post(p.id)) then raise exception 'Comment not found.'; end if;
    if c.author_id = me then raise exception 'You can''t report your own comment.'; end if;
  elsif p.author_id = me then
    raise exception 'You can''t report your own post.';
  end if;
  if reason is null or reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'privacy', 'copyright', 'other') then
    raise exception 'Pick a reason.';
  end if;
  if char_length(clean) > 500 then raise exception 'Keep the note under 500 characters.'; end if;
  if reason = 'other' and clean = '' then raise exception 'Say what''s wrong, so a moderator knows what to look for.'; end if;
  if exists (select 1 from public.reports r where r.reporter_id = me and r.post_id = p.id and r.comment_id is not distinct from report_content.comment and r.status = 'open') then
    raise exception 'You''ve already reported this. A moderator will look at it.';
  end if;
  insert into public.reports (post_id, comment_id, space_id, reporter_id, reason, note)
    values (p.id, report_content.comment, p.space_id, me, reason, clean) returning id into result;
  perform private.write_audit('content',
    'Reported ' || private.display_name_of(coalesce(c.author_id, p.author_id)) || '''s ' || case when comment is null then 'post' else 'comment' end,
    private.reason_label(reason) || '. "' || private.clip(coalesce(c.body, p.body)) || '"');
  return result;
end $$;

-- Close every open report on one item: 'dismiss' (no action) or 'hide' (hides the post or comment, like
-- the moderator's Hide). Returns how many reports were closed.
create function public.resolve_report(report uuid, action text, note text default '') returns int
language plpgsql security definer set search_path = '' as $$
declare
  r public.reports;
  p public.posts;
  c public.comments;
  clean text := nullif(btrim(coalesce(note, '')), '');
  what text;
  who text;
  n int := 0;
  reporter uuid;
begin
  select * into r from public.reports x where x.id = resolve_report.report for update;
  if r.id is null or not private.can_moderate_space(r.space_id) then raise exception 'Report not found.'; end if;
  if r.status <> 'open' then raise exception 'This report was already handled.'; end if;
  if action is null or action not in ('dismiss', 'hide') then raise exception 'Choose Dismiss or Hide.'; end if;
  if char_length(coalesce(clean, '')) > 500 then raise exception 'Keep the note under 500 characters.'; end if;
  select * into p from public.posts x where x.id = r.post_id for update;
  if r.comment_id is not null then select * into c from public.comments x where x.id = r.comment_id for update; end if;
  what := case when r.comment_id is null then 'post' else 'comment' end;
  who := private.display_name_of(coalesce(c.author_id, p.author_id));

  if action = 'hide' then
    if r.comment_id is null then
      update public.posts set hidden_at = coalesce(hidden_at, now()), pinned = false where id = p.id;
    else
      update public.comments set hidden_at = coalesce(hidden_at, now()) where id = c.id;
    end if;
  end if;

  for reporter in
    update public.reports x set status = case when action = 'hide' then 'actioned' else 'dismissed' end,
        resolved_at = now(), resolved_by = auth.uid(), resolution_note = clean
      where x.post_id = r.post_id and x.comment_id is not distinct from r.comment_id and x.status = 'open'
      returning x.reporter_id
  loop
    n := n + 1;
    perform private.notify(reporter, 'report_outcome', null, r.post_id, r.comment_id, r.space_id, null,
      case when action = 'hide' then 'hidden' else 'dismissed' end);
  end loop;

  perform private.write_audit('content',
    case when action = 'hide' then 'Hid ' || who || '''s ' || what || ' after a report' else 'Dismissed a report on ' || who || '''s ' || what end,
    '"' || private.clip(coalesce(c.body, p.body)) || '"' || coalesce('. Note: "' || clean || '"', ''));
  return n;
end $$;

-- The open reports this viewer may handle, one entry per reported post or comment, oldest first.
-- Null for members who moderate nothing. Reporters aren't named.
create function public.moderation_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (private.can_moderate() or exists (select 1 from public.space_moderators m where m.profile_id = auth.uid())) then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(item order by first_at)
    from (
      select min(r.created_at) as first_at,
        jsonb_build_object(
          'reportId', (array_agg(r.id order by r.created_at))[1],
          'postId', r.post_id, 'commentId', r.comment_id, 'spaceId', r.space_id,
          'spaceName', (select s.name from public.spaces s where s.id = r.space_id),
          'spaceSlug', (select s.slug from public.spaces s where s.id = r.space_id),
          'author', private.member_card((select a from public.profiles a where a.id = coalesce(c.author_id, p.author_id))),
          'body', coalesce(c.body, p.body),
          'hasMedia', r.comment_id is null and p.media is not null,
          'hidden', coalesce(c.hidden_at, p.hidden_at) is not null,
          'createdAt', coalesce(c.created_at, p.created_at),
          'firstReportedAt', min(r.created_at),
          'reports', jsonb_agg(jsonb_build_object('id', r.id, 'reason', r.reason, 'note', r.note, 'createdAt', r.created_at) order by r.created_at)
        ) as item
      from public.reports r
      join public.posts p on p.id = r.post_id
      left join public.comments c on c.id = r.comment_id
      where r.status = 'open' and private.can_moderate_space(r.space_id)
      group by r.post_id, r.comment_id, r.space_id, p.id, c.id
    ) x), '[]'::jsonb);
end $$;

alter table public.reports enable row level security;
-- Moderators see the reports they can handle; members see their own (to know it was looked at).
create policy "moderators see reports they handle, members their own" on public.reports for select
  using (reporter_id = auth.uid() or private.can_moderate_space(space_id));

revoke all on public.reports from anon, authenticated;
grant select on public.reports to authenticated;
grant all on public.reports to service_role;

revoke execute on function public.report_content(uuid, text, text, uuid), public.resolve_report(uuid, text, text), public.moderation_queue() from public, anon;
grant execute on function public.report_content(uuid, text, text, uuid), public.resolve_report(uuid, text, text), public.moderation_queue() to authenticated;
