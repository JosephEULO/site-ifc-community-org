-- Demo challenge for the Demo Content module: one past weekly challenge ("48-Hour Night Shoot") with its kickoff event and
-- two entries by demo people, one of them the winner. Needs migration 20261117100000_challenges and the Demo Content seed
-- (file 12). Safe to run twice: fixed ids, nothing is added a second time. It shows only while Admin > Modules > Demo
-- content is on, and Admin's "Remove demo content" deletes it with the rest.
begin;

insert into public.events (id, title, kind, starts_at, location, summary, is_demo)
  select 'c4a11e00-0000-4000-8000-000000000001', '48-Hour Night Shoot: kickoff', 'meetup', now() - interval '12 days', 'Online',
    'Kickoff for the 48-Hour Night Shoot film challenge. The brief and the rules are on the Challenges page.', true
  where not exists (select 1 from public.events e where e.id = 'c4a11e00-0000-4000-8000-000000000001');

insert into public.challenges (id, slug, title, kind, summary, brief, rules, prize, kickoff_at, production_starts_at, production_ends_at, deadline_at,
    kickoff_event_id, published, results_published, is_demo)
  select 'c4a11e00-0000-4000-8000-000000000002', 'forty-eight-hour-night-shoot', '48-Hour Night Shoot', 'weekly',
    'Shoot and cut a short in one weekend, entirely at night.', 'Everything happens between sunset and sunrise.',
    E'- Under 4 minutes.\n- Shot between sunset and sunrise during the weekend.', 'Bragging rights and the opening slot at the next screening.',
    now() - interval '12 days', now() - interval '12 days', now() - interval '10 days', now() - interval '10 days',
    'c4a11e00-0000-4000-8000-000000000001', true, true, true
  where not exists (select 1 from public.challenges c where c.id = 'c4a11e00-0000-4000-8000-000000000002' or c.slug = 'forty-eight-hour-night-shoot');

insert into public.challenge_entries (id, challenge_id, entrant_id, title, logline, credits, film_url, rights_confirmed, award, placement, created_at)
  select 'c4a11e00-0000-4000-8000-000000000003', 'c4a11e00-0000-4000-8000-000000000002', p.id, 'Last Train Out',
    'A busker and a night guard share the last platform of the night.', 'Mateo Alvarez', 'https://vimeo.com/76979871', true, 'Winner', 1, now() - interval '10 days 12 hours'
  from public.profiles p where p.handle = 'mateo-alvarez' and p.is_demo
    and exists (select 1 from public.challenges c where c.id = 'c4a11e00-0000-4000-8000-000000000002')
  on conflict do nothing;
insert into public.challenge_entries (id, challenge_id, entrant_id, title, logline, credits, film_url, rights_confirmed, created_at)
  select 'c4a11e00-0000-4000-8000-000000000004', 'c4a11e00-0000-4000-8000-000000000002', p.id, 'Neon Laundromat',
    'Three strangers, one broken dryer, 3 a.m.', 'Nia Thompson', 'https://vimeo.com/76979871', true, now() - interval '10 days 10 hours'
  from public.profiles p where p.handle = 'nia-thompson' and p.is_demo
    and exists (select 1 from public.challenges c where c.id = 'c4a11e00-0000-4000-8000-000000000002')
  on conflict do nothing;

commit;
