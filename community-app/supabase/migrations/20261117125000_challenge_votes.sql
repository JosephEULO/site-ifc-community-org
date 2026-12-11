-- Members' vote on challenges (Joey, 2026-11-16: "Add members' vote"), alongside the awards the team picks.
--   * Voting opens at the submission deadline and closes when the team publishes the results (taking the results down
--     reopens it, so the team can correct a mistake).
--   * One vote per member per challenge (they can move it or take it back while voting is open); no voting for your own
--     entry; AI accounts don't vote; hidden entries can't be voted for.
--   * Script to Screen has no members' vote: members can't read the scripts, so they'd be voting on titles.
--   * Vote counts stay private until the results are published (the team sees them all along). Then the entry with the
--     most votes is the "Members' choice" (entries tied at the top share it).
-- Safe to apply twice. Rollback: supabase/rollbacks/20261117125000_challenge_votes.down.sql

-- An entry belongs to exactly one challenge; votes point at both so a vote can't land on another challenge's entry.
create unique index if not exists challenge_entries_id_challenge on public.challenge_entries (id, challenge_id);

create table if not exists public.challenge_votes (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  voter_id uuid not null references public.profiles (id) on delete cascade,
  entry_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (challenge_id, voter_id),
  foreign key (entry_id, challenge_id) references public.challenge_entries (id, challenge_id) on delete cascade
);
create index if not exists challenge_votes_by_entry on public.challenge_votes (entry_id);
alter table public.challenge_votes enable row level security;
-- Read and written only through the functions below.
grant select, insert, update, delete on public.challenge_votes to service_role;

-- Voting is open from the deadline until the results are published, on film challenges only.
create or replace function private.challenge_voting_open(challenge uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.challenges c where c.id = challenge and c.published and c.kind <> 'script_to_screen'
    and now() > c.deadline_at and not c.results_published and private.challenges_on() and (not c.is_demo or private.demo_on()))
$$;

create or replace function public.cast_challenge_vote(entry uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.challenge_entries;
begin
  if auth.uid() is null or not private.is_active_member(auth.uid()) or private.is_ai_account(auth.uid()) then raise exception 'Sign in to vote.'; end if;
  select * into e from public.challenge_entries x where x.id = entry;
  if e.id is null or e.hidden then raise exception 'That entry isn''t here.'; end if;
  if not private.challenge_voting_open(e.challenge_id) then raise exception 'Voting isn''t open for this challenge.'; end if;
  if e.entrant_id = auth.uid() then raise exception 'You can''t vote for your own entry.'; end if;
  insert into public.challenge_votes as v (challenge_id, voter_id, entry_id) values (e.challenge_id, auth.uid(), e.id)
    on conflict (challenge_id, voter_id) do update set entry_id = excluded.entry_id, updated_at = now();
end $$;

create or replace function public.clear_challenge_vote(challenge uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to vote.'; end if;
  if not private.challenge_voting_open(challenge) then raise exception 'Voting isn''t open for this challenge.'; end if;
  delete from public.challenge_votes v where v.challenge_id = clear_challenge_vote.challenge and v.voter_id = auth.uid();
end $$;

-- One challenge's entries as this viewer may see them (the rules of 20261117100000_challenges as re-tidied in paste file 32,
-- with the winners-for-visitors fix and placement sorting only after results), now with the vote: the
-- viewer's own vote, the count (the team always; everyone once results are published) and the Members' choice.
drop function if exists public.challenge_entries_for(uuid);
create function public.challenge_entries_for(challenge uuid)
returns table (id uuid, title text, logline text, credits text, film_url text, script_name text, script_path text, award text, placement int,
  hidden boolean, hidden_reason text, created_at timestamptz, updated_at timestamptz, mine boolean, entrant_id uuid, entrant_handle text,
  entrant_name text, entrant_avatar jsonb, vote_count int, my_vote boolean, members_choice boolean)
language sql stable security definer set search_path = '' as $$
  with counts as (
    select v.entry_id, count(*)::int n from public.challenge_votes v
      join public.challenge_entries x on x.id = v.entry_id and not x.hidden
      where v.challenge_id = challenge_entries_for.challenge group by v.entry_id
  ), top as (select max(n) n from counts)
  select e.id, e.title, e.logline, e.credits, e.film_url, e.script_name,
    case when e.entrant_id = auth.uid() or private.challenges_staff() then e.script_path else '' end,
    case when c.results_published or private.challenges_staff() then e.award else '' end,
    case when c.results_published or private.challenges_staff() then e.placement end,
    e.hidden, case when e.entrant_id = auth.uid() or private.challenges_staff() then e.hidden_reason else '' end,
    e.created_at, e.updated_at, e.entrant_id = auth.uid(), p.id, p.handle, p.display_name, to_jsonb(p.avatar),
    case when c.results_published or private.challenges_staff() then coalesce(k.n, 0) end,
    exists (select 1 from public.challenge_votes mv where mv.challenge_id = c.id and mv.voter_id = auth.uid() and mv.entry_id = e.id),
    c.results_published and c.kind <> 'script_to_screen' and not e.hidden and coalesce(k.n, 0) > 0 and k.n = (select n from top)
  from public.challenge_entries e
  join public.challenges c on c.id = e.challenge_id
  left join public.profiles p on p.id = e.entrant_id
  left join counts k on k.entry_id = e.id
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

revoke execute on function public.cast_challenge_vote(uuid), public.clear_challenge_vote(uuid) from public, anon;
grant execute on function public.cast_challenge_vote(uuid), public.clear_challenge_vote(uuid) to authenticated;
grant execute on function public.challenge_entries_for(uuid) to anon, authenticated;
