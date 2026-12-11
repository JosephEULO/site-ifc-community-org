-- A member's own activity score (Joey, Nov 17: "Make the buzz score viewable just for that member to see no one else").
-- Modeled on Stage 32's Buzz Score, but private: nothing is stored, and the one function below answers only for the
-- signed-in member who asks. It takes no member id, so no one can ask about anyone else, and there is no ranking,
-- leaderboard or sort by score anywhere. Its own Admin switch (member_score) starts off.
--
-- What counts, weighted toward contributing over volume, each with a cap so posting more past it adds nothing:
--   profile: a photo 3, a bio 3, a role 2, a place 2                                          (10)
--   posts in the last 90 days, 2 each, up to 5                                                  (10)
--   posts in the last 90 days that someone else answered or reacted to, 3 more each, up to 5    (15)
--   comments on other members' posts in the last 90 days, 1 each, up to 10                      (10)
--   connections, 1 each, up to 10                                                               (10)
--   projects started, 5 each, up to 2                                                           (10)
--   projects joined on someone else's team, 5 each, up to 2                                     (10)
--   Challenge entries, 5 each, up to 2                                                          (10)
--   Challenge votes, 1 each, up to 5                                                            (5)
--   events said "going" to in the last 90 days, 2 each, up to 5                                 (10)
-- The score is the sum, out of 100. A part whose feature is switched off in Admin (Challenges, Events, Connections,
-- Projects, Member projects) is left out, and the score is the points out of what's left, scaled to 100. Demo people and AI accounts never have a score, and nothing they do counts
-- toward anyone's (their replies, reactions and connections, their projects and events). Hidden or trashed posts,
-- comments, projects and Challenge entries don't count.
-- Undo: supabase/rollbacks/20261117800000_member_score.down.sql

insert into public.community_modules (id, enabled) values ('member_score', false) on conflict (id) do nothing;

create or replace function private.counts_as_person(id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = $1 and p.deleted_at is null and p.trashed_at is null
    and not coalesce(p.is_ai, false) and not coalesce(p.is_demo, false))
$$;
revoke execute on function private.counts_as_person(uuid) from public, anon, authenticated;

create or replace function public.my_member_score() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  since timestamptz := now() - interval '90 days';
  p public.profiles;
  parts jsonb := '[]'::jsonb;
  total int := 0;
  available int := 0;
  pts int;
  -- [key, shown (its feature is on), count, points each, most that count]
  part record;
begin
  if me is null then raise exception 'permission denied for function my_member_score'; end if;
  if not private.module_on('member_score') then return null; end if;
  select * into p from public.profiles x where x.id = me;
  if not found or p.deleted_at is not null or p.trashed_at is not null or coalesce(p.is_ai, false) or coalesce(p.is_demo, false) then
    return null;
  end if;

  for part in
    select * from (values
      ('photo', true, (case when p.avatar is not null and jsonb_typeof(p.avatar) <> 'null' then 1 else 0 end), 3, 1),
      ('bio', true, (case when btrim(coalesce(p.bio, '')) <> '' then 1 else 0 end), 3, 1),
      ('role', true, (case when exists (select 1 from public.profile_roles r where r.profile_id = me) then 1 else 0 end), 2, 1),
      ('place', true, (case when btrim(coalesce(p.location, '')) <> '' or exists (select 1 from public.member_places m where m.profile_id = me) then 1 else 0 end), 2, 1),
      ('posts', true, (select count(*)::int from public.posts x
        where x.author_id = me and x.hidden_at is null and x.trashed_at is null and x.created_at >= since), 2, 5),
      ('answered', true, (select count(*)::int from public.posts x
        where x.author_id = me and x.hidden_at is null and x.trashed_at is null and x.created_at >= since
          and (exists (select 1 from public.comments c where c.post_id = x.id and c.author_id <> me and c.hidden_at is null
                 and c.trashed_at is null and private.counts_as_person(c.author_id))
            or exists (select 1 from public.reactions r where r.post_id = x.id and r.profile_id <> me and private.counts_as_person(r.profile_id)))), 3, 5),
      ('comments', true, (select count(*)::int from public.comments c join public.posts x on x.id = c.post_id
        where c.author_id = me and x.author_id <> me and c.hidden_at is null and c.trashed_at is null and c.created_at >= since
          and x.hidden_at is null and x.trashed_at is null and private.counts_as_person(x.author_id)), 1, 10),
      ('connections', private.module_on('connections'), (select count(*)::int from public.connections c
        where c.status = 'accepted' and me in (c.requester_id, c.addressee_id)
          and private.counts_as_person(case when c.requester_id = me then c.addressee_id else c.requester_id end)), 1, 10),
      ('projects_started', private.module_on('projects') and private.module_on('member_projects'), (select count(*)::int from public.projects x
        where x.owner_id = me and x.kind = 'project' and x.hidden_at is null and x.trashed_at is null and not coalesce(x.is_demo, false)), 5, 2),
      ('projects_joined', private.module_on('projects'), (select count(*)::int from public.project_members m join public.projects x on x.id = m.project_id
        where m.profile_id = me and x.owner_id is distinct from me and x.hidden_at is null and x.trashed_at is null
          and not coalesce(x.is_demo, false)), 5, 2),
      ('challenge_entries', private.module_on('challenges'), (select count(*)::int from public.challenge_entries e where e.entrant_id = me and not e.hidden), 5, 2),
      ('challenge_votes', private.module_on('challenges'), (select count(*)::int from public.challenge_votes v
        join public.challenge_entries e on e.id = v.entry_id
        where v.voter_id = me and not e.hidden and private.counts_as_person(e.entrant_id)), 1, 5),
      ('events', private.module_on('events'), (select count(*)::int from public.event_rsvps r join public.events e on e.id = r.event_id
        where r.profile_id = me and r.status = 'going' and r.created_at >= since and e.trashed_at is null
          and not coalesce(e.is_demo, false)), 2, 5)
    ) as t(key, shown, n, each_pts, cap)
  loop
    continue when not part.shown;
    pts := least(part.n, part.cap) * part.each_pts;
    total := total + pts;
    available := available + part.cap * part.each_pts;
    parts := parts || jsonb_build_object('key', part.key, 'count', part.n, 'points', pts, 'max', part.cap * part.each_pts);
  end loop;

  return jsonb_build_object('score', case when available = 0 then 0 else round(total * 100.0 / available)::int end, 'parts', parts, 'since', since);
end $$;
revoke execute on function public.my_member_score() from public, anon;
grant execute on function public.my_member_score() to authenticated;
