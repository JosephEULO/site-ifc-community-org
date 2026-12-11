-- Demo Spaces: topics and Featured picks (built by scripts/demo/build_spaces_dir_sql.py from seed.json).
update public.spaces set topics = array['Community', 'Indie']::text[] where id = '95e538cb-6358-5327-b2e9-d03fa0a1301b' and topics = '{}';
update public.spaces set topics = array['Acting', 'Casting']::text[] where id = '838d0394-9d8d-59f0-afb1-97c269e0f905' and topics = '{}';
update public.spaces set topics = array['Screenwriting', 'Feedback']::text[] where id = '65cd1779-9762-55a9-8808-539778e2bc9a' and topics = '{}';
update public.spaces set topics = array['Editing', 'Color', 'Sound']::text[] where id = 'f36ceac6-7cf1-5e93-94a1-f9d523f9f899' and topics = '{}';
update public.spaces set topics = array['Directing', 'Craft']::text[] where id = '09b63480-2bf2-5ad8-87ac-03dec3bd3165' and topics = '{}';
update public.spaces set topics = array['Camera', 'Lighting']::text[] where id = '90f2d8f1-2474-555c-b691-10060b694acf' and topics = '{}';
update public.spaces set topics = array['Producing', 'Financing']::text[] where id = '37da087f-7b20-5fc8-8c38-4f8d10f8086e' and topics = '{}';
update public.spaces set topics = array['Sound', 'Music']::text[] where id = '28825255-458d-5bf5-90b7-72b5b3da7228' and topics = '{}';
update public.spaces set topics = array['Editing', 'Workflow']::text[] where id = '928099c6-b4e3-52d0-8893-087cd08ec2ac' and topics = '{}';
update public.spaces set topics = array['VFX', 'Motion']::text[] where id = '11843f73-e86f-5a44-926b-67f1b12cd42f' and topics = '{}';
update public.spaces set topics = array['Art Department', 'Locations']::text[] where id = '136208ac-e72d-52e2-9c8b-1e1a681d283a' and topics = '{}';
update public.spaces set topics = array['Challenges', 'Collaboration']::text[] where id = '9c6bba6c-757f-55d6-9847-d5d4d0294500' and topics = '{}';
insert into public.space_features (space_id, rank)
  select v.id, v.rank from (values ('95e538cb-6358-5327-b2e9-d03fa0a1301b'::uuid, 1), ('838d0394-9d8d-59f0-afb1-97c269e0f905'::uuid, 2), ('65cd1779-9762-55a9-8808-539778e2bc9a'::uuid, 3), ('f36ceac6-7cf1-5e93-94a1-f9d523f9f899'::uuid, 4)) v(id, rank)
  where exists (select 1 from public.spaces s where s.id = v.id)
    and not exists (select 1 from public.space_features);
