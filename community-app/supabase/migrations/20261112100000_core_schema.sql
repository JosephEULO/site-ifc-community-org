-- Phase 2, milestone 1 (Foundations): the core tables.
-- Shared core only: accounts and profiles, the role taxonomy, Spaces and memberships, posts,
-- comments and reactions, Lab applications, module switches and the audit log. Optional modules
-- (events, projects, talent pool, messages and the ten new ones) get their own migrations later.
-- Undo: supabase/rollbacks/20261112100000_core_schema.down.sql

create schema if not exists extensions;
create extension if not exists citext with schema extensions;

-- Internal helpers live outside the API's exposed schema, so they can't be called as RPCs.
create schema if not exists private;

create type public.platform_role as enum ('member', 'moderator', 'super_admin');
create type public.space_visibility as enum ('public', 'members', 'private', 'application');
create type public.space_kind as enum ('group', 'lounge', 'lab');
create type public.post_visibility as enum ('public', 'members', 'space');
create type public.reaction_kind as enum ('applause', 'insight', 'heart');
create type public.application_status as enum ('pending', 'more_information_requested', 'approved', 'declined');
create type public.application_action as enum ('submitted', 'resubmitted', 'approved', 'declined', 'info_requested', 'reopened');
create type public.audit_area as enum ('module', 'space', 'role', 'event', 'member', 'content', 'lab');
create type public.tier_id as enum ('community', 'storyteller', 'talent', 'filmmaker', 'studio');

-- Accounts and profiles ---------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  handle extensions.citext not null unique
    check (char_length(handle) between 3 and 30 and handle::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  pronouns text check (char_length(pronouns) <= 40),
  location text not null default '' check (char_length(location) <= 80),
  bio text not null default '' check (char_length(bio) <= 2000),
  -- Picture plus its framing: { "path": "...", "focusX": 50, "focusY": 50, "zoom": 1 }.
  avatar jsonb,
  banner jsonb,
  platform_role public.platform_role not null default 'member',
  -- Billing (Stripe, milestone 4) or the super-admin sets this; never the member.
  tier public.tier_id not null default 'community',
  open_to_collaborate boolean not null default false,
  handle_changed_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table public.profiles is 'One per account. The Lab is never a tier: Lab access is a Space membership granted only by the super-admin.';

-- Role taxonomy (configuration, editable by the super-admin) ------------------------------------

create table public.role_categories (
  id text primary key,
  label text not null,
  description text not null default '',
  sort_order int not null,
  active boolean not null default true
);

create table public.departments (
  id text primary key,
  label text not null,
  sort_order int not null
);

create table public.roles (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text not null check (char_length(label) between 1 and 60),
  category_id text not null references public.role_categories (id),
  department_id text references public.departments (id),
  aliases text[] not null default '{}',
  display_labels text[] not null default '{}',
  portfolio_sections text[] not null default '{}',
  -- Retired roles stay on profiles that have them; new members can't pick them.
  active boolean not null default true,
  custom boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.profile_roles (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role_id text not null references public.roles (id),
  rank smallint not null check (rank between 1 and 3),
  display_label text,
  primary key (profile_id, rank),
  unique (profile_id, role_id)
);

-- Spaces and memberships ------------------------------------------------------------------------

create table public.spaces (
  id uuid primary key default gen_random_uuid(),
  slug extensions.citext not null unique check (slug::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (char_length(name) between 1 and 80),
  tagline text not null default '' check (char_length(tagline) <= 160),
  description text not null default '' check (char_length(description) <= 4000),
  visibility public.space_visibility not null,
  kind public.space_kind not null default 'group',
  accent text not null default 'tungsten' check (accent in ('tungsten', 'projector')),
  cover jsonb,
  icon jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Application-only is reserved for Indie Film Lab, and the Lab is always application-only.
  constraint lab_is_application_only check ((kind = 'lab') = (visibility = 'application')),
  -- Everyone can see the Lounge.
  constraint lounge_is_public check (kind <> 'lounge' or visibility = 'public')
);
create unique index spaces_one_lounge_one_lab on public.spaces (kind) where kind in ('lounge', 'lab');

create table public.space_members (
  space_id uuid not null references public.spaces (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (space_id, profile_id)
);
create index space_members_profile on public.space_members (profile_id);

create table public.space_moderators (
  space_id uuid not null references public.spaces (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  primary key (space_id, profile_id)
);

-- Posts, comments and reactions -----------------------------------------------------------------

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  space_id uuid references public.spaces (id) on delete cascade,
  visibility public.post_visibility not null,
  -- Rich text in the Markdown subset the app writes; sanitised again on display.
  body text not null default '' check (char_length(body) <= 6000),
  media jsonb,
  pinned boolean not null default false,
  -- Hidden by a moderator: gone for members, kept so it can be restored. Nothing is deleted.
  hidden_at timestamptz,
  edited_at timestamptz,
  created_at timestamptz not null default now(),
  constraint space_posts_name_their_space check (visibility <> 'space' or space_id is not null),
  constraint posts_have_content check (char_length(body) > 0 or media is not null)
);
create index posts_feed on public.posts (created_at desc);
create index posts_space_feed on public.posts (space_id, created_at desc);
create index posts_author on public.posts (author_id);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 3000),
  hidden_at timestamptz,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);
create index comments_post on public.comments (post_id, created_at);

create table public.reactions (
  post_id uuid not null references public.posts (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind public.reaction_kind not null,
  created_at timestamptz not null default now(),
  primary key (post_id, profile_id, kind)
);

-- Indie Film Lab applications -------------------------------------------------------------------

create table public.lab_applications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles (id) on delete cascade,
  status public.application_status not null default 'pending',
  answers jsonb not null,
  reviewer_message text check (char_length(reviewer_message) <= 3000),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.lab_application_events (
  id bigint generated always as identity primary key,
  application_id uuid not null references public.lab_applications (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  action public.application_action not null,
  note text check (char_length(note) <= 3000),
  at timestamptz not null default now()
);
create index lab_application_events_app on public.lab_application_events (application_id, at);

-- Module switches and tier access ---------------------------------------------------------------

create table public.community_modules (
  id text primary key,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.space_modules (
  space_id uuid not null references public.spaces (id) on delete cascade,
  module_id text not null check (module_id in ('activity', 'events', 'members_list')),
  enabled boolean not null default true,
  primary key (space_id, module_id)
);

-- { "kind": "min", "tier": "storyteller", "below": "view" } or { "kind": "tiers", "tiers": [...], "below": "locked" }.
create table public.module_access (
  module_id text primary key references public.community_modules (id) on delete cascade,
  rule jsonb not null check (rule ? 'kind' and rule ? 'below')
);

-- Audit log: append-only, written only by database functions and triggers ----------------------

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid references public.profiles (id) on delete set null,
  area public.audit_area not null,
  summary text not null,
  detail text
);
create index audit_log_at on public.audit_log (at desc);
