-- Demo events: Events page details and the Featured pick (built by scripts/demo/build_events_dir_sql.py from seed.json).
update public.events set kind = 'rough_cuts', ends_at = null, online = false, space_id = space_id where id = '6e1b9dd8-3120-5e45-9002-78c53a4d4c78' and is_demo;
update public.events set kind = 'meetup', ends_at = null, online = false, space_id = space_id where id = '60c7af5e-849a-5760-8480-20e1a29bd1ca' and is_demo;
update public.events set kind = 'workshop', ends_at = null, online = false, space_id = space_id where id = 'decd88d9-f04c-5d3c-9cac-e675b0525259' and is_demo;
update public.events set kind = 'screening', ends_at = null, online = false, space_id = space_id where id = 'edac00c8-67af-5d05-87f2-adbc4adfbfa4' and is_demo;
update public.events set kind = 'challenge', ends_at = '2027-01-31T23:00:00Z', online = true, space_id = space_id where id = 'ad7c30eb-4b70-5cd7-b7c2-3d6c318f1793' and is_demo;
update public.events set kind = 'workshop', ends_at = null, online = true, space_id = (select s.id from public.spaces s where s.kind = 'lab' order by s.created_at limit 1) where id = '6e667616-02ff-5a46-8697-9d9d1c3defd5' and is_demo;
update public.events set kind = 'panel', ends_at = null, online = true, space_id = space_id where id = '8b183cbb-6df6-57c9-9625-dab79178b554' and is_demo;
insert into public.event_features (event_id, rank)
  select v.id, v.rank from (values ('6e1b9dd8-3120-5e45-9002-78c53a4d4c78'::uuid, 1)) v(id, rank)
  where exists (select 1 from public.events e where e.id = v.id)
    and not exists (select 1 from public.event_features);
