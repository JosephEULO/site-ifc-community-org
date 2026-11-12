-- TEST ONLY. Stands in for the pieces of a Supabase project that our migrations rely on, so the
-- migrations and access-rule tests can run on plain PostgreSQL (locally and in CI). On a real
-- Supabase project (or `supabase start`) all of this already exists, and every statement here
-- is skipped. Never apply this to a hosted project.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
end $$;

create schema if not exists auth;
create schema if not exists extensions;
grant usage on schema auth, extensions, public to anon, authenticated, service_role;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

do $do$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'auth' and p.proname = 'uid') then
    -- Same source as Supabase: the signed-in user's id from the request's JWT claims.
    execute $f$create function auth.uid() returns uuid language sql stable as
      $b$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'sub', '')::uuid $b$ $f$;
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'auth' and p.proname = 'role') then
    execute $f$create function auth.role() returns text language sql stable as
      $b$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'role', '')::text $b$ $f$;
  end if;
end $do$;
grant execute on all functions in schema auth to anon, authenticated, service_role;

-- Supabase grants table access to these roles by default; row-level security does the limiting.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
