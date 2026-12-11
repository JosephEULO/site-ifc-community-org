-- Undo 20261117125000_challenge_votes.sql: removes the members' vote and every vote cast. Challenges, entries and awards stay.
drop function if exists public.clear_challenge_vote(uuid);
drop function if exists public.cast_challenge_vote(uuid);
drop table if exists public.challenge_votes;
drop function if exists private.challenge_voting_open(uuid);
drop index if exists public.challenge_entries_id_challenge;
-- challenge_entries_for as 20261117100000_challenges made it.
drop function if exists public.challenge_entries_for(uuid);
create function public.challenge_entries_for(challenge uuid)
returns table (id uuid, title text, logline text, credits text, film_url text, script_name text, script_path text, award text, placement int,
  hidden boolean, hidden_reason text, created_at timestamptz, updated_at timestamptz, mine boolean, entrant_id uuid, entrant_handle text,
  entrant_name text, entrant_avatar jsonb)
language sql stable security definer set search_path = '' as $$
  select e.id, e.title, e.logline, e.credits, e.film_url, e.script_name,
    case when e.entrant_id = auth.uid() or private.challenges_staff() then e.script_path else '' end,
    case when c.results_published or private.challenges_staff() then e.award else '' end,
    case when c.results_published or private.challenges_staff() then e.placement end,
    e.hidden, case when e.entrant_id = auth.uid() or private.challenges_staff() then e.hidden_reason else '' end,
    e.created_at, e.updated_at, e.entrant_id = auth.uid(), p.id, p.handle, p.display_name, to_jsonb(p.avatar)
  from public.challenge_entries e
  join public.challenges c on c.id = e.challenge_id
  left join public.profiles p on p.id = e.entrant_id
  where e.challenge_id = challenge_entries_for.challenge
    -- The challenge itself must be one this viewer may see (the same rule as the challenges table).
    and (private.is_super_admin() or (private.challenges_on() and (c.published or private.challenges_staff())))
    and (not c.is_demo or private.demo_on())
    and (e.entrant_id = auth.uid() or private.challenges_staff()
      or (auth.uid() is not null and private.is_active_member(auth.uid()) and now() > c.deadline_at and not e.hidden)
      -- Winners show to everyone, visitors included, once results are published.
      or (c.results_published and e.award <> '' and not e.hidden))
  -- Sorted by placement only once results are published (or for the team), so the order can't give the winners away.
  order by case when c.results_published or private.challenges_staff() then e.placement end nulls last, e.created_at
$$;
grant execute on function public.challenge_entries_for(uuid) to anon, authenticated;
