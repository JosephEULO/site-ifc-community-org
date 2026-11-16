-- Joey, Nov 16 ("Build it, required"; "we have members all over the world"; country, not county): each member's country,
-- state or region, and city. Members pick their city from a worldwide list (GeoNames' cities over 1,000 people with their
-- first-level divisions, CC BY 4.0, shipped as static files with the site) or choose "My town isn't listed" and type it.
-- Required: new members give it while setting up, and members who haven't are asked each time they come back until
-- they do (never locked out). Admin > Modules > Member location switches the asking off.
-- Privacy, as files 44 and 46: the place lives in its own table that only the member, moderators and the Super Admin can
-- read. Profiles keep showing only the display line (city and state or region), and only where the member shows their
-- location. Moderators and the Super Admin can correct a member's place; that goes in the Audit log. Admin's
-- "Where members are" counts people only (no demo or AI accounts) by country, then region, then city.
-- Safe to run more than once.

insert into public.community_modules (id, enabled) values ('member_location', true) on conflict (id) do nothing;

create table if not exists public.member_places (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  region text not null default '' check (char_length(region) <= 80),
  city text not null check (char_length(btrim(city)) between 1 and 80),
  from_list boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
create index if not exists member_places_by_country on public.member_places (country_code, region, city);
alter table public.member_places enable row level security;
revoke all on public.member_places from public, anon, authenticated;
grant select on public.member_places to authenticated;
grant select, insert, update, delete on public.member_places to service_role;
drop policy if exists "a member's place: themselves and the team" on public.member_places;
create policy "a member's place: themselves and the team" on public.member_places for select to authenticated
  using (profile_id = auth.uid() or private.can_moderate());

/** The countries in the city list, by ISO code (generated from the list itself). */
create or replace function private.country_name(code text) returns text
language sql immutable set search_path = '' as $$
  select n from (values
    ('AD', 'Andorra'),
    ('AE', 'United Arab Emirates'),
    ('AF', 'Afghanistan'),
    ('AG', 'Antigua & Barbuda'),
    ('AI', 'Anguilla'),
    ('AL', 'Albania'),
    ('AM', 'Armenia'),
    ('AO', 'Angola'),
    ('AR', 'Argentina'),
    ('AS', 'American Samoa'),
    ('AT', 'Austria'),
    ('AU', 'Australia'),
    ('AW', 'Aruba'),
    ('AX', 'Åland Islands'),
    ('AZ', 'Azerbaijan'),
    ('BA', 'Bosnia & Herzegovina'),
    ('BB', 'Barbados'),
    ('BD', 'Bangladesh'),
    ('BE', 'Belgium'),
    ('BF', 'Burkina Faso'),
    ('BG', 'Bulgaria'),
    ('BH', 'Bahrain'),
    ('BI', 'Burundi'),
    ('BJ', 'Benin'),
    ('BL', 'St. Barthélemy'),
    ('BM', 'Bermuda'),
    ('BN', 'Brunei'),
    ('BO', 'Bolivia'),
    ('BQ', 'Caribbean Netherlands'),
    ('BR', 'Brazil'),
    ('BS', 'Bahamas'),
    ('BT', 'Bhutan'),
    ('BW', 'Botswana'),
    ('BY', 'Belarus'),
    ('BZ', 'Belize'),
    ('CA', 'Canada'),
    ('CC', 'Cocos (Keeling) Islands'),
    ('CD', 'Congo - Kinshasa'),
    ('CF', 'Central African Republic'),
    ('CG', 'Congo - Brazzaville'),
    ('CH', 'Switzerland'),
    ('CI', 'Côte d’Ivoire'),
    ('CK', 'Cook Islands'),
    ('CL', 'Chile'),
    ('CM', 'Cameroon'),
    ('CN', 'China'),
    ('CO', 'Colombia'),
    ('CR', 'Costa Rica'),
    ('CU', 'Cuba'),
    ('CV', 'Cape Verde'),
    ('CW', 'Curaçao'),
    ('CX', 'Christmas Island'),
    ('CY', 'Cyprus'),
    ('CZ', 'Czechia'),
    ('DE', 'Germany'),
    ('DJ', 'Djibouti'),
    ('DK', 'Denmark'),
    ('DM', 'Dominica'),
    ('DO', 'Dominican Republic'),
    ('DZ', 'Algeria'),
    ('EC', 'Ecuador'),
    ('EE', 'Estonia'),
    ('EG', 'Egypt'),
    ('EH', 'Western Sahara'),
    ('ER', 'Eritrea'),
    ('ES', 'Spain'),
    ('ET', 'Ethiopia'),
    ('FI', 'Finland'),
    ('FJ', 'Fiji'),
    ('FK', 'Falkland Islands'),
    ('FM', 'Micronesia'),
    ('FO', 'Faroe Islands'),
    ('FR', 'France'),
    ('GA', 'Gabon'),
    ('GB', 'United Kingdom'),
    ('GD', 'Grenada'),
    ('GE', 'Georgia'),
    ('GF', 'French Guiana'),
    ('GG', 'Guernsey'),
    ('GH', 'Ghana'),
    ('GI', 'Gibraltar'),
    ('GL', 'Greenland'),
    ('GM', 'Gambia'),
    ('GN', 'Guinea'),
    ('GP', 'Guadeloupe'),
    ('GQ', 'Equatorial Guinea'),
    ('GR', 'Greece'),
    ('GS', 'South Georgia & South Sandwich Islands'),
    ('GT', 'Guatemala'),
    ('GU', 'Guam'),
    ('GW', 'Guinea-Bissau'),
    ('GY', 'Guyana'),
    ('HK', 'Hong Kong SAR China'),
    ('HN', 'Honduras'),
    ('HR', 'Croatia'),
    ('HT', 'Haiti'),
    ('HU', 'Hungary'),
    ('ID', 'Indonesia'),
    ('IE', 'Ireland'),
    ('IL', 'Israel'),
    ('IM', 'Isle of Man'),
    ('IN', 'India'),
    ('IO', 'British Indian Ocean Territory'),
    ('IQ', 'Iraq'),
    ('IR', 'Iran'),
    ('IS', 'Iceland'),
    ('IT', 'Italy'),
    ('JE', 'Jersey'),
    ('JM', 'Jamaica'),
    ('JO', 'Jordan'),
    ('JP', 'Japan'),
    ('KE', 'Kenya'),
    ('KG', 'Kyrgyzstan'),
    ('KH', 'Cambodia'),
    ('KI', 'Kiribati'),
    ('KM', 'Comoros'),
    ('KN', 'St. Kitts & Nevis'),
    ('KP', 'North Korea'),
    ('KR', 'South Korea'),
    ('KW', 'Kuwait'),
    ('KY', 'Cayman Islands'),
    ('KZ', 'Kazakhstan'),
    ('LA', 'Laos'),
    ('LB', 'Lebanon'),
    ('LC', 'St. Lucia'),
    ('LI', 'Liechtenstein'),
    ('LK', 'Sri Lanka'),
    ('LR', 'Liberia'),
    ('LS', 'Lesotho'),
    ('LT', 'Lithuania'),
    ('LU', 'Luxembourg'),
    ('LV', 'Latvia'),
    ('LY', 'Libya'),
    ('MA', 'Morocco'),
    ('MC', 'Monaco'),
    ('MD', 'Moldova'),
    ('ME', 'Montenegro'),
    ('MF', 'St. Martin'),
    ('MG', 'Madagascar'),
    ('MH', 'Marshall Islands'),
    ('MK', 'North Macedonia'),
    ('ML', 'Mali'),
    ('MM', 'Myanmar (Burma)'),
    ('MN', 'Mongolia'),
    ('MO', 'Macao SAR China'),
    ('MP', 'Northern Mariana Islands'),
    ('MQ', 'Martinique'),
    ('MR', 'Mauritania'),
    ('MS', 'Montserrat'),
    ('MT', 'Malta'),
    ('MU', 'Mauritius'),
    ('MV', 'Maldives'),
    ('MW', 'Malawi'),
    ('MX', 'Mexico'),
    ('MY', 'Malaysia'),
    ('MZ', 'Mozambique'),
    ('NA', 'Namibia'),
    ('NC', 'New Caledonia'),
    ('NE', 'Niger'),
    ('NF', 'Norfolk Island'),
    ('NG', 'Nigeria'),
    ('NI', 'Nicaragua'),
    ('NL', 'Netherlands'),
    ('NO', 'Norway'),
    ('NP', 'Nepal'),
    ('NR', 'Nauru'),
    ('NU', 'Niue'),
    ('NZ', 'New Zealand'),
    ('OM', 'Oman'),
    ('PA', 'Panama'),
    ('PE', 'Peru'),
    ('PF', 'French Polynesia'),
    ('PG', 'Papua New Guinea'),
    ('PH', 'Philippines'),
    ('PK', 'Pakistan'),
    ('PL', 'Poland'),
    ('PM', 'St. Pierre & Miquelon'),
    ('PN', 'Pitcairn Islands'),
    ('PR', 'Puerto Rico'),
    ('PS', 'Palestinian Territories'),
    ('PT', 'Portugal'),
    ('PW', 'Palau'),
    ('PY', 'Paraguay'),
    ('QA', 'Qatar'),
    ('RE', 'Réunion'),
    ('RO', 'Romania'),
    ('RS', 'Serbia'),
    ('RU', 'Russia'),
    ('RW', 'Rwanda'),
    ('SA', 'Saudi Arabia'),
    ('SB', 'Solomon Islands'),
    ('SC', 'Seychelles'),
    ('SD', 'Sudan'),
    ('SE', 'Sweden'),
    ('SG', 'Singapore'),
    ('SH', 'St. Helena'),
    ('SI', 'Slovenia'),
    ('SJ', 'Svalbard & Jan Mayen'),
    ('SK', 'Slovakia'),
    ('SL', 'Sierra Leone'),
    ('SM', 'San Marino'),
    ('SN', 'Senegal'),
    ('SO', 'Somalia'),
    ('SR', 'Suriname'),
    ('SS', 'South Sudan'),
    ('ST', 'São Tomé & Príncipe'),
    ('SV', 'El Salvador'),
    ('SX', 'Sint Maarten'),
    ('SY', 'Syria'),
    ('SZ', 'Eswatini'),
    ('TC', 'Turks & Caicos Islands'),
    ('TD', 'Chad'),
    ('TF', 'French Southern Territories'),
    ('TG', 'Togo'),
    ('TH', 'Thailand'),
    ('TJ', 'Tajikistan'),
    ('TK', 'Tokelau'),
    ('TL', 'Timor-Leste'),
    ('TM', 'Turkmenistan'),
    ('TN', 'Tunisia'),
    ('TO', 'Tonga'),
    ('TR', 'Türkiye'),
    ('TT', 'Trinidad & Tobago'),
    ('TV', 'Tuvalu'),
    ('TW', 'Taiwan'),
    ('TZ', 'Tanzania'),
    ('UA', 'Ukraine'),
    ('UG', 'Uganda'),
    ('US', 'United States'),
    ('UY', 'Uruguay'),
    ('UZ', 'Uzbekistan'),
    ('VA', 'Vatican City'),
    ('VC', 'St. Vincent & Grenadines'),
    ('VE', 'Venezuela'),
    ('VG', 'British Virgin Islands'),
    ('VI', 'U.S. Virgin Islands'),
    ('VN', 'Vietnam'),
    ('VU', 'Vanuatu'),
    ('WF', 'Wallis & Futuna'),
    ('WS', 'Samoa'),
    ('XK', 'Kosovo'),
    ('YE', 'Yemen'),
    ('YT', 'Mayotte'),
    ('ZA', 'South Africa'),
    ('ZM', 'Zambia'),
    ('ZW', 'Zimbabwe')
  ) as c (k, n) where c.k = code
$$;

/** The profile's display line: "City, Region", or "City, Country" where there's no region or it repeats the city. */
create or replace function private.place_display(country text, region text, city text) returns text
language sql immutable set search_path = '' as $$
  select case when btrim(coalesce(region, '')) <> '' and lower(btrim(region)) <> lower(btrim(city))
    then btrim(city) || ', ' || btrim(region) else btrim(city) || ', ' || coalesce(private.country_name(country), country) end
$$;

/** Save where a member is based: their own, or (for moderators and the Super Admin) a correction, which is logged. */
create or replace function public.save_member_place(member uuid, country text, region text, city text, from_list boolean default true) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  who public.profiles;
  old public.member_places;
  c text := upper(btrim(coalesce(country, '')));
  r text := btrim(coalesce(region, ''));
  t text := btrim(coalesce(city, ''));
  line text;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  select * into who from public.profiles p where p.id = member and p.deleted_at is null;
  if who.id is null then raise exception 'Profile not found.'; end if;
  if member <> me and not private.can_edit_profile(member) then raise exception 'You can only change your own location.'; end if;
  if who.is_ai then raise exception 'AI guides don''t have a location.'; end if;
  if private.country_name(c) is null then raise exception 'Choose a country.'; end if;
  if t = '' then raise exception 'Add your city or town.'; end if;
  if char_length(t) > 80 then raise exception 'Keep the city to 80 characters.'; end if;
  if char_length(r) > 80 then raise exception 'Keep the state or region to 80 characters.'; end if;
  line := left(private.place_display(c, r, t), 60);
  select * into old from public.member_places x where x.profile_id = member;
  insert into public.member_places (profile_id, country_code, region, city, from_list, updated_at, updated_by)
    values (member, c, r, t, coalesce(from_list, true), now(), me)
    on conflict (profile_id) do update set country_code = excluded.country_code, region = excluded.region, city = excluded.city,
      from_list = excluded.from_list, updated_at = now(), updated_by = me;
  update public.profiles p set location = line where p.id = member and p.location is distinct from line;
  if member <> me and (old.profile_id is null or (old.country_code, old.region, old.city) is distinct from (c, r, t)) then
    perform private.write_audit_about('member', 'Edited ' || who.display_name || '''s profile', 'member', member::text,
      case when old.profile_id is null then null else jsonb_build_object('country', old.country_code, 'region', old.region, 'city', old.city) end,
      jsonb_build_object('country', c, 'region', r, 'city', t), 'Corrected the location');
  end if;
  return line;
end $$;
revoke execute on function public.save_member_place(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.save_member_place(uuid, text, text, text, boolean) to authenticated;

/** A member's place, for themselves and the team; null for anyone else or when it isn't set. */
create or replace function public.member_place(member uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('countryCode', x.country_code, 'region', x.region, 'city', x.city, 'fromList', x.from_list)
    from public.member_places x
   where x.profile_id = member and (member = auth.uid() or private.can_moderate())
$$;
revoke execute on function public.member_place(uuid) from public, anon;
grant execute on function public.member_place(uuid) to authenticated;

/** Whether to ask the signed-in member where they're based: the switch is on and they haven't said. */
create or replace function public.my_place_needed() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and private.module_on('member_location')
     and exists (select 1 from public.profiles p where p.id = auth.uid() and p.deleted_at is null and not p.is_ai)
     and not exists (select 1 from public.member_places x where x.profile_id = auth.uid())
$$;
revoke execute on function public.my_place_needed() from public, anon;
grant execute on function public.my_place_needed() to authenticated;

/** Where members are, for the team: people only (no demo or AI accounts), by country, region and city. */
create or replace function public.location_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_moderate() then return null; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('countryCode', s.country_code, 'region', s.region, 'city', s.city, 'members', s.n)
           order by s.country_code, s.region, s.city)
      from (select x.country_code, x.region, x.city, count(*) as n
              from public.member_places x
              join public.profiles p on p.id = x.profile_id
             where p.deleted_at is null and p.trashed_at is null and not p.is_ai and not p.is_demo
             group by x.country_code, x.region, x.city) s), '[]'::jsonb);
end $$;
revoke execute on function public.location_stats() from public, anon;
grant execute on function public.location_stats() to authenticated;

-- "Download my data" includes the member's place.
do $$
declare
  body text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  anchor text := '    ''profile'', to_jsonb(p),';
  added text := '    ''profile'', to_jsonb(p),' || chr(10) || '    ''place'', (select to_jsonb(x) - ''profile_id'' - ''updated_by'' from public.member_places x where x.profile_id = me),';
begin
  if position('''place'', (select to_jsonb(x)' in body) > 0 then return; end if;
  if position(anchor in body) = 0 then raise exception 'File 62: export_my_data has changed; ask the builder before running this file.'; end if;
  execute replace(body, anchor, added);
end $$;

-- Deleting an account forgets the member's place, as every module with personal data does (Code Checker M1).
create or replace function private.forget_member_place() returns trigger
language plpgsql security definer set search_path = '' as $$
begin delete from public.member_places where profile_id = new.id; return new; end $$;
drop trigger if exists forget_member_place on public.profiles;
create trigger forget_member_place after update of deleted_at on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.forget_member_place();
revoke execute on function private.forget_member_place() from public, anon, authenticated;
