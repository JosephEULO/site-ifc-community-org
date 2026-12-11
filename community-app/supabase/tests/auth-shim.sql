-- TEST ONLY. Stands in for the pieces of a Supabase project that our migrations rely on (sign-in and
-- storage), so the migrations and access-rule tests can run on plain PostgreSQL (locally and in CI). On a real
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
-- Two more columns Supabase Auth keeps, read by the AI guide's email rules (milestone 9b): when the address was verified
-- and the last sign-in.
alter table auth.users add column if not exists email_confirmed_at timestamptz;
alter table auth.users add column if not exists last_sign_in_at timestamptz;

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

-- Storage: the two tables and columns of Supabase Storage that our storage rules use (bucket settings,
-- and each file's bucket, name and reported metadata). On Supabase the storage server checks a bucket's
-- size limit and file types itself and then writes the row as the signed-in user, so the rules on
-- storage.objects decide; the tests do the same by writing rows directly as that user.
create schema if not exists storage;
grant usage on schema storage to anon, authenticated, service_role;
create table if not exists storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  owner_id text,
  public boolean default false,
  avif_autodetection boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  owner_id text,
  metadata jsonb,
  user_metadata jsonb,
  version text,
  path_tokens text[] generated always as (string_to_array(name, '/')) stored,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_accessed_at timestamptz default now(),
  unique (bucket_id, name)
);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated;
grant all on storage.buckets to service_role;

-- No default table grants here, on purpose: the hosted project has "auto-expose new tables" off,
-- so our migrations grant access explicitly (20261112100400_api_grants.sql) and the tests check that.

-- Vault: where the Stripe keys saved from the Super Admin dashboard are kept (milestone 6). On Supabase this is
-- the supabase_vault extension, which encrypts each secret; here it is a plain table with the same shape, for
-- tests only.
do $do$ begin
  if not exists (select 1 from pg_namespace where nspname = 'vault') then
    create schema vault;
    create table vault.secrets (
      id uuid primary key default gen_random_uuid(),
      name text unique,
      description text not null default '',
      secret text not null,
      key_id uuid,
      nonce bytea,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create view vault.decrypted_secrets as select s.*, s.secret as decrypted_secret from vault.secrets s;
    execute $f$create function vault.create_secret(new_secret text, new_name text default null, new_description text default '', new_key_id uuid default null)
      returns uuid language sql as $b$ insert into vault.secrets (secret, name, description) values (new_secret, new_name, coalesce(new_description, '')) returning id $b$ $f$;
    execute $f$create function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null, new_description text default null, new_key_id uuid default null)
      returns void language sql as $b$ update vault.secrets set secret = coalesce(new_secret, secret), name = coalesce(new_name, name),
        description = coalesce(new_description, description), updated_at = now() where id = secret_id $b$ $f$;
  end if;
end $do$;
