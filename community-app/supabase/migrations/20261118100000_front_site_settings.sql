-- File 70: Front site sections (Joey, Nov 18: "an admin control panel for this, add toggles for each section", for the
-- public front site, www.theindiefilmcollective.org). One on/off switch per front-site section, set in Admin, Front site.
-- The front site reads them without signing in; only the Super Admin can change them.
-- The shape is the one the front site already reads (its own channel's spec):
--   public.front_site_settings, one row key 'front-site', sections jsonb of section key -> true/false.
--   Keys: about (Our purpose), how (How it works), lab (Indie Film Lab), events (Events), community (A Space for Every One),
--   preview (A look inside), join (Join). A key that's missing counts as on. The hero and the footer have no switch.
-- A module ('front_site'), on to start: switching it off only hides the panel in Admin; the front site keeps the last
-- saved choices.
-- Undo: supabase/rollbacks/20261118100000_front_site_settings.down.sql

insert into public.community_modules (id, enabled) values ('front_site', true) on conflict (id) do nothing;

create table if not exists public.front_site_settings (
  key text primary key,
  sections jsonb not null default '{}' check (jsonb_typeof(sections) = 'object'),
  updated_at timestamptz default now(),
  updated_by uuid references auth.users (id) on delete set null
);
insert into public.front_site_settings (key, sections) values
  ('front-site', '{"about": true, "how": true, "lab": true, "events": true, "community": true, "preview": true, "join": true}')
on conflict (key) do nothing;

alter table public.front_site_settings enable row level security;
revoke all on public.front_site_settings from public, anon, authenticated;
-- Visitors read the sections, not who last changed them (Code check L1).
grant select (key, sections, updated_at) on public.front_site_settings to anon;
grant select on public.front_site_settings to authenticated;
grant update (sections, updated_at, updated_by) on public.front_site_settings to authenticated;
grant all on public.front_site_settings to service_role;

-- Only the two rules below apply, even if the table was made before this file with others (Code check M1).
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'front_site_settings' loop
    execute format('drop policy %I on public.front_site_settings', p.policyname);
  end loop;
end $$;
create policy "anyone reads the front site sections" on public.front_site_settings for select to anon, authenticated using (true);
create policy "the Super Admin changes the front site sections" on public.front_site_settings for update to authenticated
  using (private.is_super_admin()) with check (private.is_super_admin());

-- Keeps the sections to the seven known keys, each true or false, and stamps who changed them and when (whatever the
-- page sent for those two). A change from the app is written to the audit log.
create or replace function private.guard_front_site_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; turned text[] := '{}';
begin
  for k, v in select * from jsonb_each(new.sections) loop
    if k not in ('about', 'how', 'lab', 'events', 'community', 'preview', 'join') then
      raise exception 'Unknown front site section: %', k;
    end if;
    if jsonb_typeof(v) <> 'boolean' then raise exception 'Each front site section is on or off (true or false).'; end if;
  end loop;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  if new.sections is distinct from old.sections then
    select coalesce(array_agg(x.k || case when coalesce((new.sections ->> x.k)::boolean, true) then ' on' else ' off' end order by x.n), '{}')
      into turned
      from unnest(array['about', 'how', 'lab', 'events', 'community', 'preview', 'join']) with ordinality as x(k, n)
      where coalesce((new.sections ->> x.k)::boolean, true) is distinct from coalesce((old.sections ->> x.k)::boolean, true);
    if auth.uid() is not null and cardinality(turned) > 0 then
      perform private.write_audit('site', 'Changed the front site sections', array_to_string(turned, ', '));
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.guard_front_site_settings() from public, anon, authenticated;
drop trigger if exists guard_front_site_settings on public.front_site_settings;
create trigger guard_front_site_settings before update on public.front_site_settings
  for each row execute function private.guard_front_site_settings();
