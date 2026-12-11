-- Phase 2, milestone 6: memberships and payments (plan items 6, 2a, 2i and 2l items 8 to 10).
--
--   * A member's tier comes from one of two places only (plan 2a): their Stripe subscription, or a tier the
--     Super Admin set by hand (comped, gifted, corrected), which can carry an end date and wins over Stripe
--     until it ends. private.effective_tier() works it out live, so an end date or a lapsed payment takes
--     effect on time; profiles.tier is kept in step for display.
--   * Failed payments: access stays for a grace period (billing_settings.grace_days, 7 to start), then drops to
--     the free tier. Cancelling keeps the tier to the end of the paid period. Nothing is deleted.
--   * Tier rules hold in the database: private.module_access_for() answers full, view or locked for each module
--     from Admin, Modules ("Who can use it"); events and projects are hidden where a module is locked. A Space
--     can need a minimum tier to join (spaces.min_tier). The Super Admin always has full use.
--   * Stripe is connected from the Super Admin dashboard (Joey, 2026-11-13): the secret key and the webhook
--     signing secret go into Supabase Vault (encrypted) and are never shown again, only their last 4
--     characters. Only the server (service role) can read them. The publishable key and mode are kept plainly.
--   * Stripe events arrive through the stripe-webhook Edge Function, which checks Stripe's signature, then calls
--     apply_stripe_event() (service role only). Each event is applied once.
--   * Free trials (2l item 9): off, 7, 14 or 30 days per paid tier; one trial per person; a discount code skips
--     the trial. A trial member has that tier's normal access. Stripe's "trial ending" event queues a reminder
--     email 3 days before the first charge.
--   * Discount codes (2l item 10): made by the Super Admin only, percent or amount off, optional end date and use
--     limit; a code can add the member to chosen Spaces (private ones too) once Stripe confirms the payment.
--   * Referrals and Ambassadors (2l item 8): a personal referral link counts clicks and sign-ups; when someone
--     referred first pays, the referrer earns a reward (recorded as pending until the server applies it in
--     Stripe). Who gets links and the reward are settings (Joey to decide; placeholders below).
--   * Hard rule: no tier, trial, payment, code, referral or Ambassador status ever grants Indie Film Lab access,
--     a platform role or a tier by itself. Codes refuse the Lab, and the Lab's own guard (milestone 5) still
--     refuses every path but the Super Admin's approval.
-- Undo: supabase/rollbacks/20261113100000_memberships_payments.down.sql

alter type public.audit_area add value if not exists 'billing';

-- Tier ladder -------------------------------------------------------------------------------------------------------

create function private.tier_rank(t public.tier_id) returns int
language sql immutable set search_path = '' as $$
  select array_position(enum_range(null::public.tier_id), t) - 1
$$;

create function private.try_uuid(v text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return nullif(btrim(v), '')::uuid;
exception when invalid_text_representation then
  return null;
end $$;

-- Settings and plans -----------------------------------------------------------------------------------------------

create table public.billing_settings (
  id boolean primary key default true check (id),
  grace_days int not null default 7 check (grace_days between 0 and 30),
  -- Placeholders until Joey decides (plan 2l, decision 5).
  referral_links_for text not null default 'ambassadors' check (referral_links_for in ('everyone', 'ambassadors')),
  referral_reward_kind text not null default 'credit' check (referral_reward_kind in ('credit', 'discount')),
  referral_reward_cents int not null default 999 check (referral_reward_cents between 0 and 10000),
  referral_window_days int not null default 30 check (referral_window_days between 1 and 90),
  -- Stripe connection. The secrets themselves live in Vault; only their ids and last 4 characters are here.
  stripe_mode text check (stripe_mode in ('test', 'live')),
  stripe_publishable_key text check (stripe_publishable_key ~ '^pk_(test|live)_[A-Za-z0-9]{10,200}$'),
  stripe_secret_vault_id uuid,
  stripe_secret_hint text check (char_length(stripe_secret_hint) <= 8),
  stripe_webhook_vault_id uuid,
  stripe_webhook_hint text check (char_length(stripe_webhook_hint) <= 8),
  stripe_connected_at timestamptz,
  stripe_check_at timestamptz,
  stripe_check_ok boolean,
  stripe_check_message text check (char_length(stripe_check_message) <= 300),
  updated_at timestamptz not null default now()
);
insert into public.billing_settings default values;

create table public.tier_plans (
  tier public.tier_id primary key check (tier <> 'community'),
  price_cents int not null check (price_cents between 50 and 100000),
  trial_days int not null default 0 check (trial_days in (0, 7, 14, 30)),
  stripe_price_id text check (stripe_price_id ~ '^price_[A-Za-z0-9]{6,100}$'),
  updated_at timestamptz not null default now()
);
create unique index tier_plans_one_price on public.tier_plans (stripe_price_id) where stripe_price_id is not null;
-- Prices approved by Joey (plan 2a). Trials start off until Joey picks lengths (2l, decision 6).
insert into public.tier_plans (tier, price_cents) values ('storyteller', 999), ('talent', 1999), ('filmmaker', 2999), ('studio', 4999);

-- Who pays, and how -------------------------------------------------------------------------------------------------

create table public.billing_customers (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  stripe_customer_id text not null unique check (stripe_customer_id ~ '^cus_[A-Za-z0-9]{6,100}$'),
  trial_used_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.subscriptions (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  stripe_subscription_id text not null unique check (stripe_subscription_id ~ '^sub_[A-Za-z0-9]{6,100}$'),
  tier public.tier_id not null check (tier <> 'community'),
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused')),
  trial_end timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  grace_until timestamptz,
  updated_at timestamptz not null default now()
);

-- Tiers the Super Admin set by hand. Wins over Stripe until ends_at.
create table public.tier_grants (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  tier public.tier_id not null,
  ends_at timestamptz,
  note text not null default '' check (char_length(note) <= 300),
  granted_by uuid references public.profiles (id) on delete set null,
  granted_at timestamptz not null default now()
);

-- Every Stripe event, applied once.
create table public.stripe_events (
  id text primary key check (id ~ '^evt_[A-Za-z0-9]{6,100}$'),
  type text not null check (char_length(type) <= 100),
  livemode boolean not null,
  outcome text not null check (char_length(outcome) <= 300),
  received_at timestamptz not null default now()
);

-- Discount codes ------------------------------------------------------------------------------------------------------

create table public.discount_codes (
  id uuid primary key default gen_random_uuid(),
  code extensions.citext not null unique check (code::text ~ '^[A-Za-z0-9][A-Za-z0-9-]{2,31}$'),
  percent_off int check (percent_off between 1 and 100),
  amount_off_cents int check (amount_off_cents between 1 and 100000),
  ends_at timestamptz,
  max_uses int check (max_uses between 1 and 100000),
  use_count int not null default 0 check (use_count >= 0),
  space_ids uuid[] not null default '{}' check (cardinality(space_ids) <= 10),
  stripe_promotion_code_id text check (stripe_promotion_code_id ~ '^promo_[A-Za-z0-9]{6,100}$'),
  active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint one_kind_of_discount check ((percent_off is null) <> (amount_off_cents is null))
);

create table public.discount_code_uses (
  id bigint generated always as identity primary key,
  code_id uuid not null references public.discount_codes (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  stripe_session_id text check (char_length(stripe_session_id) <= 200),
  spaces_added uuid[] not null default '{}',
  used_at timestamptz not null default now(),
  unique (code_id, profile_id)
);

-- Ambassadors and referrals ---------------------------------------------------------------------------------------------

create table public.ambassadors (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  space_id uuid references public.spaces (id) on delete set null,
  added_by uuid references public.profiles (id) on delete set null,
  added_at timestamptz not null default now()
);

create table public.referral_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  token_hash bytea not null unique,
  token_hint text not null check (char_length(token_hint) = 4),
  clicks int not null default 0 check (clicks >= 0),
  signups int not null default 0 check (signups >= 0),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index referral_links_one_active on public.referral_links (owner_id) where revoked_at is null;

create table public.referrals (
  referred_id uuid primary key references public.profiles (id) on delete cascade,
  referrer_id uuid not null references public.profiles (id) on delete cascade,
  link_id uuid references public.referral_links (id) on delete set null,
  joined_at timestamptz not null default now(),
  first_paid_at timestamptz,
  constraint not_yourself check (referred_id <> referrer_id)
);
create index referrals_by_referrer on public.referrals (referrer_id, joined_at desc);

create table public.referral_rewards (
  id bigint generated always as identity primary key,
  referral_id uuid not null unique references public.referrals (referred_id) on delete cascade,
  referrer_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('credit', 'discount')),
  amount_cents int not null check (amount_cents between 0 and 10000),
  status text not null default 'pending' check (status in ('pending', 'applied', 'void')),
  created_at timestamptz not null default now(),
  applied_at timestamptz
);

-- Spaces that need a tier to join -----------------------------------------------------------------------------------------

alter table public.spaces add column min_tier public.tier_id;
alter table public.spaces add constraint min_tier_only_on_groups check (min_tier is null or kind = 'group');
comment on column public.spaces.min_tier is 'Lowest tier that may join this Space (plan 2a). Members added by a moderator, an invite link or a discount code keep access. Never applies to the Lounge or the Lab.';

create function private.space_min_tier(space uuid) returns public.tier_id
language sql stable security definer set search_path = '' as $$
  select s.min_tier from public.spaces s where s.id = space
$$;


-- Emails: trial ending and failed payment join the Lab emails in the outbox.
alter table public.email_outbox drop constraint email_outbox_template_check;
alter table public.email_outbox add constraint email_outbox_template_check
  check (template in ('lab_received', 'lab_approved', 'lab_declined', 'lab_info_requested', 'trial_ending', 'payment_failed'));

-- Working out a tier ----------------------------------------------------------------------------------------------------------

create function private.subscription_gives_access(s public.subscriptions) returns boolean
language sql stable set search_path = '' as $$
  select case
    when s.profile_id is null then false
    when s.status in ('trialing', 'active') then true
    when s.status = 'past_due' then coalesce(s.grace_until > now(), false)
    when s.status = 'canceled' then coalesce(s.current_period_end > now(), false)
    else false end
$$;

-- The tier someone has right now: a hand-set tier until it ends, else a paying (or trialing, or in grace)
-- subscription, else free. Accounts with no billing rows at all keep the tier on their profile.
create function private.effective_tier(who uuid) returns public.tier_id
language plpgsql stable security definer set search_path = '' as $$
declare g public.tier_grants; s public.subscriptions; p public.profiles;
begin
  if who is null then return 'community'; end if;
  select * into p from public.profiles x where x.id = who;
  if p.id is null or p.deleted_at is not null then return 'community'; end if;
  select * into g from public.tier_grants x where x.profile_id = who;
  select * into s from public.subscriptions x where x.profile_id = who;
  if g.profile_id is null and s.profile_id is null then return p.tier; end if;
  if g.profile_id is not null and (g.ends_at is null or g.ends_at > now()) then return g.tier; end if;
  if private.subscription_gives_access(s) then return s.tier; end if;
  return 'community';
end $$;

create function private.my_tier() returns public.tier_id
language sql stable security definer set search_path = '' as $$
  select private.effective_tier(auth.uid())
$$;

create function private.meets_tier(needed public.tier_id) returns boolean
language sql stable security definer set search_path = '' as $$
  select needed is null or private.is_super_admin() or private.tier_rank(private.my_tier()) >= private.tier_rank(needed)
$$;

-- Keep profiles.tier in step (for display and older code). Runs as owner, so the profile guard doesn't apply.
create function private.sync_tier(who uuid) returns public.tier_id
language plpgsql security definer set search_path = '' as $$
declare t public.tier_id := private.effective_tier(who); old public.tier_id;
begin
  select p.tier into old from public.profiles p where p.id = who;
  if old is distinct from t then
    update public.profiles set tier = t where id = who;
    perform private.write_audit('billing', 'Tier for ' || private.display_name_of(who) || ' is now ' || t, 'Was ' || old || '.');
  end if;
  return t;
end $$;

-- What a member may do with a module (plan 2i): full, view or locked. Unknown modules are full.
create function private.module_access_for(who uuid, module text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; t public.tier_id; allowed boolean;
begin
  if who is not null and exists (select 1 from public.profiles p where p.id = who and p.platform_role = 'super_admin') then return 'full'; end if;
  select a.rule into r from public.module_access a where a.module_id = module;
  if r is null then return 'full'; end if;
  t := private.effective_tier(who);
  if r->>'kind' = 'min' then
    allowed := private.tier_rank(t) >= private.tier_rank((r->>'tier')::public.tier_id);
  else
    allowed := coalesce(r->'tiers', '[]'::jsonb) ? t::text;
  end if;
  if allowed then return 'full'; end if;
  return case when r->>'below' = 'view' then 'view' else 'locked' end;
end $$;

create function public.my_module_access() returns table (module_id text, access text)
language sql stable security definer set search_path = '' as $$
  select a.module_id, private.module_access_for(auth.uid(), a.module_id) from public.module_access a order by a.module_id
$$;

-- Tier rules where the modules already have tables: a locked module's events and projects stay hidden.
drop policy "see events you may know about" on public.events;
create policy "see events you may know about" on public.events for select
  using (private.module_access_for(auth.uid(), 'events') <> 'locked'
    and (space_id is null or (private.can_see_space(space_id)
      and (private.space_module_on(space_id, 'events') or private.can_moderate_space(space_id) or created_by = auth.uid()))));
drop policy "see projects you may know about" on public.projects;
create policy "see projects you may know about" on public.projects for select
  using (private.module_access_for(auth.uid(), 'projects') <> 'locked' and (space_id is null or private.can_see_space(space_id)));

-- Spaces with a minimum tier: joining them yourself needs the tier; people already inside keep taking part.
create or replace function private.can_participate_in_space(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case private.space_visibility_of(space)
    when 'public' then auth.uid() is not null and (private.is_space_member(space) or private.meets_tier(private.space_min_tier(space)))
    when 'members' then auth.uid() is not null and (private.is_space_member(space) or private.meets_tier(private.space_min_tier(space)))
    when 'private' then private.is_space_member(space)
    when 'application' then private.is_space_member(space)
    else false end
$$;

drop policy "join open Spaces, or add people to non-Lab Spaces you run" on public.space_members;
create policy "join open Spaces, or add people to non-Lab Spaces you run" on public.space_members for insert
  with check (
    (profile_id = auth.uid() and private.space_visibility_of(space_id) in ('public', 'members')
      and private.meets_tier(private.space_min_tier(space_id)))
    or ((private.is_super_admin() or private.is_space_moderator(space_id)) and private.space_kind_of(space_id) <> 'lab')
  );

-- Only the Super Admin sets a Space's minimum tier.
create function private.guard_space_tier() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.from_app_user() then return new; end if;
  if new.min_tier is distinct from old.min_tier then
    if not private.is_super_admin() then raise exception 'Only the Super Admin sets the tier a Space needs.'; end if;
    perform private.write_audit('space', 'Set who can join ' || new.name,
      coalesce(new.min_tier::text || ' and up', 'Every member') || ' (was ' || coalesce(old.min_tier::text || ' and up', 'every member') || ').');
  end if;
  return new;
end $$;
create trigger guard_space_tier before update of min_tier on public.spaces for each row execute function private.guard_space_tier();

-- A Super Admin changing a tier straight on a profile is a hand-set tier (no end date).
create function private.record_hand_tier(who uuid, t public.tier_id) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin sets tiers by hand.'; end if;
  insert into public.tier_grants (profile_id, tier, granted_by) values (who, t, auth.uid())
    on conflict (profile_id) do update set tier = excluded.tier, ends_at = null, granted_by = excluded.granted_by, granted_at = now();
end $$;

create function private.tier_change_is_hand_set() returns trigger
language plpgsql set search_path = '' as $$
begin
  if private.from_app_user() and new.tier <> old.tier and private.is_super_admin() then
    perform private.record_hand_tier(new.id, new.tier);
  end if;
  return null;
end $$;
create trigger tier_change_is_hand_set after update of tier on public.profiles for each row execute function private.tier_change_is_hand_set();

-- Hand-set tiers ------------------------------------------------------------------------------------------------------------

create function public.set_member_tier(member uuid, tier public.tier_id, ends_at timestamptz default null, note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; t public.tier_id;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin sets tiers by hand.'; end if;
  select * into p from public.profiles x where x.id = member;
  if p.id is null or p.deleted_at is not null then raise exception 'Member not found.'; end if;
  if p.is_ai then raise exception 'AI accounts don''t have tiers.'; end if;
  if tier is null then raise exception 'Choose a tier.'; end if;
  if ends_at is not null and ends_at <= now() then raise exception 'Pick an end date in the future, or leave it empty.'; end if;
  if char_length(coalesce(note, '')) > 300 then raise exception 'Keep the note under 300 characters.'; end if;
  insert into public.tier_grants (profile_id, tier, ends_at, note, granted_by) values (member, tier, ends_at, coalesce(note, ''), auth.uid())
    on conflict (profile_id) do update set tier = excluded.tier, ends_at = excluded.ends_at, note = excluded.note, granted_by = excluded.granted_by, granted_at = now();
  perform private.write_audit('billing', 'Set ' || p.display_name || '''s tier by hand to ' || tier,
    coalesce('Until ' || to_char(ends_at at time zone 'UTC', 'YYYY-MM-DD') || '.', 'No end date.') || case when coalesce(note, '') <> '' then ' ' || note else '' end);
  t := private.sync_tier(member);
  return jsonb_build_object('tier', t, 'endsAt', ends_at, 'source', 'hand');
end $$;

create function public.clear_member_tier(member uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g public.tier_grants; t public.tier_id;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin sets tiers by hand.'; end if;
  delete from public.tier_grants x where x.profile_id = member returning * into g;
  if g.profile_id is null then raise exception 'This member has no hand-set tier.'; end if;
  -- With no subscription either, the member goes back to free.
  if not exists (select 1 from public.subscriptions s where s.profile_id = member) then
    update public.profiles set tier = 'community' where id = member;
  end if;
  perform private.write_audit('billing', 'Removed ' || private.display_name_of(member) || '''s hand-set tier', 'Was ' || g.tier || '. Billing decides from now on.');
  t := private.sync_tier(member);
  return jsonb_build_object('tier', t);
end $$;

-- What a member sees about their own membership. The Super Admin can ask about anyone.
create function public.billing_summary(member uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  who uuid := coalesce(member, auth.uid());
  g public.tier_grants; s public.subscriptions; c public.billing_customers; bs public.billing_settings;
  t public.tier_id; source text;
begin
  if auth.uid() is null then raise exception 'Sign in to see your membership.'; end if;
  if who <> auth.uid() and not private.is_super_admin() then raise exception 'Member not found.'; end if;
  select * into g from public.tier_grants x where x.profile_id = who;
  select * into s from public.subscriptions x where x.profile_id = who;
  select * into c from public.billing_customers x where x.profile_id = who;
  select * into bs from public.billing_settings x;
  t := private.effective_tier(who);
  source := case
    when g.profile_id is not null and (g.ends_at is null or g.ends_at > now()) then 'hand'
    when private.subscription_gives_access(s) then 'stripe'
    else 'free' end;
  return jsonb_build_object(
    'tier', t, 'source', source,
    'handTier', case when g.profile_id is null then null else jsonb_build_object('tier', g.tier, 'endsAt', g.ends_at, 'note', case when private.is_super_admin() then g.note else null end) end,
    'subscription', case when s.profile_id is null then null else jsonb_build_object('tier', s.tier, 'status', s.status, 'trialEnd', s.trial_end,
      'currentPeriodEnd', s.current_period_end, 'cancelAtPeriodEnd', s.cancel_at_period_end, 'graceUntil', s.grace_until) end,
    'trialAvailable', c.trial_used_at is null and s.profile_id is null,
    'billingConnected', bs.stripe_secret_vault_id is not null,
    'isAmbassador', exists (select 1 from public.ambassadors a where a.profile_id = who),
    'canHaveReferralLink', not coalesce((select p.is_ai from public.profiles p where p.id = who), false)
      and (bs.referral_links_for = 'everyone' or exists (select 1 from public.ambassadors a where a.profile_id = who)));
end $$;

-- Plans, trials and settings (Super Admin) ----------------------------------------------------------------------------------

create function public.save_tier_plan(tier public.tier_id, trial_days int, stripe_price_id text default null) returns public.tier_plans
language plpgsql security definer set search_path = '' as $$
declare old public.tier_plans; result public.tier_plans;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin changes plans.'; end if;
  select * into old from public.tier_plans x where x.tier = save_tier_plan.tier;
  if old.tier is null then raise exception 'The free tier has no plan.'; end if;
  if trial_days is null or trial_days not in (0, 7, 14, 30) then raise exception 'A trial is off, 7, 14 or 30 days.'; end if;
  if nullif(btrim(stripe_price_id), '') is not null and btrim(stripe_price_id) !~ '^price_[A-Za-z0-9]{6,100}$' then
    raise exception 'A Stripe price ID starts with price_ (copy it from the product in Stripe).';
  end if;
  update public.tier_plans t set trial_days = save_tier_plan.trial_days, stripe_price_id = nullif(btrim(save_tier_plan.stripe_price_id), ''), updated_at = now()
    where t.tier = old.tier returning t.* into result;
  perform private.write_audit('billing', 'Changed the ' || old.tier || ' plan',
    'Trial: ' || case when result.trial_days = 0 then 'off' else result.trial_days || ' days' end || ' (was ' || case when old.trial_days = 0 then 'off' else old.trial_days || ' days' end || ').'
    || case when result.stripe_price_id is distinct from old.stripe_price_id then ' Stripe price ' || coalesce(result.stripe_price_id, 'removed') || '.' else '' end);
  return result;
end $$;

create function public.save_billing_settings(grace_days int, referral_links_for text, referral_reward_kind text, referral_reward_cents int, referral_window_days int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.billing_settings; n public.billing_settings;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin changes billing settings.'; end if;
  if grace_days is null or grace_days not between 0 and 30 then raise exception 'The grace period is 0 to 30 days.'; end if;
  if referral_links_for not in ('everyone', 'ambassadors') then raise exception 'Referral links go to everyone or to Ambassadors.'; end if;
  if referral_reward_kind not in ('credit', 'discount') then raise exception 'The reward is account credit or a discount.'; end if;
  if referral_reward_cents is null or referral_reward_cents not between 0 and 10000 then raise exception 'The reward is $0 to $100.'; end if;
  if referral_window_days is null or referral_window_days not between 1 and 90 then raise exception 'A referral counts for 1 to 90 days after joining.'; end if;
  select * into old from public.billing_settings x;
  update public.billing_settings set grace_days = save_billing_settings.grace_days, referral_links_for = save_billing_settings.referral_links_for,
    referral_reward_kind = save_billing_settings.referral_reward_kind, referral_reward_cents = save_billing_settings.referral_reward_cents,
    referral_window_days = save_billing_settings.referral_window_days, updated_at = now()
    returning * into n;
  perform private.write_audit('billing', 'Changed billing settings',
    'Grace ' || n.grace_days || ' days; referral links for ' || n.referral_links_for || '; reward ' || n.referral_reward_kind || ' ' || n.referral_reward_cents || ' cents; counts for ' || n.referral_window_days || ' days.');
  return to_jsonb(n) - 'stripe_secret_vault_id' - 'stripe_webhook_vault_id';
end $$;

-- Connecting Stripe from the dashboard -----------------------------------------------------------------------------------------

create function private.stripe_status_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('mode', s.stripe_mode, 'publishableKey', s.stripe_publishable_key,
    'secretKeySaved', s.stripe_secret_vault_id is not null, 'secretKeyHint', s.stripe_secret_hint,
    'webhookSecretSaved', s.stripe_webhook_vault_id is not null, 'webhookSecretHint', s.stripe_webhook_hint,
    'connectedAt', s.stripe_connected_at, 'checkedAt', s.stripe_check_at, 'checkOk', s.stripe_check_ok, 'checkMessage', s.stripe_check_message,
    'lastEventAt', (select max(e.received_at) from public.stripe_events e))
  from public.billing_settings s
$$;

create function public.stripe_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can see the Stripe connection.'; end if;
  return private.stripe_status_json();
end $$;

-- Save one secret in Vault (new or replaced). The value never comes back out to the browser.
create function private.put_vault_secret(existing uuid, secret_name text, value text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare id uuid;
begin
  select v.id into id from vault.secrets v where v.id = existing;
  if id is null then select v.id into id from vault.secrets v where v.name = secret_name; end if;
  if id is not null then
    perform vault.update_secret(id, value);
  else
    id := vault.create_secret(value, secret_name, 'Indie Film Collective: Stripe (saved from the Super Admin dashboard)');
  end if;
  return id;
end $$;

-- Each argument left empty keeps what's saved. The secret key and the publishable key must be the same mode.
create function public.save_stripe_keys(publishable_key text default null, secret_key text default null, webhook_secret text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.billing_settings;
  pk text := nullif(btrim(publishable_key), '');
  sk text := nullif(btrim(secret_key), '');
  wh text := nullif(btrim(webhook_secret), '');
  pk_mode text; sk_mode text; changed text[] := '{}';
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin connects Stripe.'; end if;
  if pk is null and sk is null and wh is null then raise exception 'Paste at least one key.'; end if;
  if pk is not null and pk !~ '^pk_(test|live)_[A-Za-z0-9]{10,200}$' then raise exception 'The publishable key starts with pk_test_ or pk_live_.'; end if;
  if sk is not null and sk !~ '^(sk|rk)_(test|live)_[A-Za-z0-9]{10,200}$' then raise exception 'The secret key starts with sk_test_, sk_live_, rk_test_ or rk_live_.'; end if;
  if wh is not null and wh !~ '^whsec_[A-Za-z0-9+/=]{10,200}$' then raise exception 'The webhook signing secret starts with whsec_.'; end if;
  select * into s from public.billing_settings x for update;
  pk_mode := coalesce(substring(pk from '^pk_(test|live)_'), substring(s.stripe_publishable_key from '^pk_(test|live)_'));
  sk_mode := coalesce(substring(sk from '^[sr]k_(test|live)_'), case when sk is null then s.stripe_mode end);
  if pk_mode is not null and sk_mode is not null and pk_mode <> sk_mode then
    raise exception 'The keys don''t match: one is a test key and the other a live key.';
  end if;
  if sk is not null then
    s.stripe_secret_vault_id := private.put_vault_secret(s.stripe_secret_vault_id, 'ifc_stripe_secret_key', sk);
    s.stripe_secret_hint := right(sk, 4);
    changed := changed || ('secret key ending …' || right(sk, 4));
  end if;
  if wh is not null then
    s.stripe_webhook_vault_id := private.put_vault_secret(s.stripe_webhook_vault_id, 'ifc_stripe_webhook_secret', wh);
    s.stripe_webhook_hint := right(wh, 4);
    changed := changed || ('webhook secret ending …' || right(wh, 4));
  end if;
  if pk is not null then changed := changed || ('publishable key ending …' || right(pk, 4)); end if;
  update public.billing_settings set
    stripe_publishable_key = coalesce(pk, stripe_publishable_key),
    stripe_secret_vault_id = s.stripe_secret_vault_id, stripe_secret_hint = s.stripe_secret_hint,
    stripe_webhook_vault_id = s.stripe_webhook_vault_id, stripe_webhook_hint = s.stripe_webhook_hint,
    stripe_mode = coalesce(sk_mode, pk_mode, stripe_mode),
    stripe_connected_at = case when sk is not null then now() else stripe_connected_at end,
    -- A new secret key needs a fresh check.
    stripe_check_at = case when sk is not null then null else stripe_check_at end,
    stripe_check_ok = case when sk is not null then null else stripe_check_ok end,
    stripe_check_message = case when sk is not null then null else stripe_check_message end,
    updated_at = now();
  perform private.write_audit('billing', 'Saved Stripe keys (' || coalesce(sk_mode, pk_mode, 'unknown') || ' mode)', array_to_string(changed, ', ') || '.');
  return private.stripe_status_json();
end $$;

create function public.remove_stripe_keys() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.billing_settings;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin connects Stripe.'; end if;
  select * into s from public.billing_settings x for update;
  begin
    delete from vault.secrets v where v.id in (s.stripe_secret_vault_id, s.stripe_webhook_vault_id)
      or v.name in ('ifc_stripe_secret_key', 'ifc_stripe_webhook_secret');
  exception when insufficient_privilege then
    -- Where Vault doesn't allow deleting, blank the saved values instead.
    perform vault.update_secret(v.id, '') from vault.secrets v where v.name in ('ifc_stripe_secret_key', 'ifc_stripe_webhook_secret');
  end;
  update public.billing_settings set stripe_mode = null, stripe_publishable_key = null, stripe_secret_vault_id = null, stripe_secret_hint = null,
    stripe_webhook_vault_id = null, stripe_webhook_hint = null, stripe_connected_at = null, stripe_check_at = null, stripe_check_ok = null,
    stripe_check_message = null, updated_at = now();
  perform private.write_audit('billing', 'Disconnected Stripe', 'Keys removed from the vault. Checkout and the billing portal are off until new keys are saved.');
  return private.stripe_status_json();
end $$;

-- For the Edge Functions only (service role): the saved keys, read from Vault.
create function public.stripe_server_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('mode', s.stripe_mode,
    'secretKey', (select v.decrypted_secret from vault.decrypted_secrets v where v.id = s.stripe_secret_vault_id),
    'webhookSecret', (select v.decrypted_secret from vault.decrypted_secrets v where v.id = s.stripe_webhook_vault_id))
  from public.billing_settings s
$$;

-- The stripe-status Edge Function records whether Stripe accepted the key (service role only).
create function public.record_stripe_check(ok boolean, message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.billing_settings set stripe_check_at = now(), stripe_check_ok = ok, stripe_check_message = left(coalesce(message, ''), 300);
  return private.stripe_status_json();
end $$;

-- Checkout ---------------------------------------------------------------------------------------------------------------------

-- What a code would do, for the checkout screen. Says nothing about a code that doesn't work.
create function private.code_problem(c public.discount_codes) returns text
language sql stable set search_path = '' as $$
  select case
    when c.id is null or not c.active then 'That code isn''t valid.'
    when c.ends_at is not null and c.ends_at <= now() then 'That code has ended.'
    when c.max_uses is not null and c.use_count >= c.max_uses then 'That code has been used up.'
    else null end
$$;

create function public.check_discount_code(code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.discount_codes; problem text;
begin
  if auth.uid() is null then raise exception 'Sign in to use a code.'; end if;
  select * into c from public.discount_codes x where lower(x.code::text) = lower(btrim(check_discount_code.code));
  problem := private.code_problem(c);
  if problem is null and exists (select 1 from public.discount_code_uses u where u.code_id = c.id and u.profile_id = auth.uid()) then
    problem := 'You''ve already used that code.';
  end if;
  if problem is not null then return jsonb_build_object('valid', false, 'problem', problem); end if;
  return jsonb_build_object('valid', true, 'code', c.code::text, 'percentOff', c.percent_off, 'amountOffCents', c.amount_off_cents,
    'endsAt', c.ends_at, 'addsToSpaces', cardinality(c.space_ids), 'skipsTrial', true);
end $$;

-- What a checkout for this member would be. The create-checkout Edge Function asks this (as the member)
-- before it opens Stripe Checkout, and passes the code and the member's id along so the webhook can match them.
create function public.checkout_plan(tier public.tier_id, code text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.tier_plans; c public.discount_codes; cust public.billing_customers; s public.subscriptions; bs public.billing_settings;
  code_info jsonb := null; trial int;
begin
  if me is null then raise exception 'Join the Collective first. It''s free.'; end if;
  if private.is_ai_account(me) then raise exception 'AI accounts don''t have memberships.'; end if;
  select * into p from public.tier_plans x where x.tier = checkout_plan.tier;
  if p.tier is null then raise exception 'Community Member is free: there''s nothing to pay.'; end if;
  select * into s from public.subscriptions x where x.profile_id = me;
  if private.subscription_gives_access(s) then raise exception 'You already have a membership. Change it from Manage billing.'; end if;
  if nullif(btrim(code), '') is not null then
    code_info := public.check_discount_code(code);
    if not (code_info->>'valid')::boolean then raise exception '%', code_info->>'problem'; end if;
    select * into c from public.discount_codes x where lower(x.code::text) = lower(btrim(checkout_plan.code));
  end if;
  select * into cust from public.billing_customers x where x.profile_id = me;
  select * into bs from public.billing_settings x;
  -- One trial per person; a code skips the trial.
  trial := case when c.id is not null or cust.trial_used_at is not null or s.profile_id is not null then 0 else p.trial_days end;
  return jsonb_build_object('tier', p.tier, 'priceCents', p.price_cents, 'trialDays', trial, 'stripePriceId', p.stripe_price_id,
    'stripeCustomerId', cust.stripe_customer_id, 'profileId', me, 'codeId', c.id, 'promotionCodeId', c.stripe_promotion_code_id, 'code', code_info,
    'ready', bs.stripe_secret_vault_id is not null and p.stripe_price_id is not null);
end $$;

-- Discount codes (Super Admin) ---------------------------------------------------------------------------------------------------

create function private.check_code_spaces(ids uuid[]) returns void
language plpgsql stable security definer set search_path = '' as $$
declare bad text;
begin
  if exists (select 1 from unnest(coalesce(ids, '{}')) x(id) join public.spaces s on s.id = x.id where s.kind = 'lab') then
    raise exception 'A code can never add anyone to Indie Film Lab: every Lab application is reviewed by hand.';
  end if;
  if exists (select 1 from unnest(coalesce(ids, '{}')) x(id) join public.spaces s on s.id = x.id where s.kind = 'lounge') then
    raise exception 'Everyone is in the Lounge already, so a code doesn''t need to add it.';
  end if;
  select string_agg(x.id::text, ', ') into bad from unnest(coalesce(ids, '{}')) x(id) where not exists (select 1 from public.spaces s where s.id = x.id);
  if bad is not null then raise exception 'Space not found.'; end if;
end $$;

create function public.create_discount_code(code text, percent_off int default null, amount_off_cents int default null,
  ends_at timestamptz default null, max_uses int default null, space_ids uuid[] default '{}', stripe_promotion_code_id text default null) returns public.discount_codes
language plpgsql security definer set search_path = '' as $$
declare result public.discount_codes; c text := btrim(code);
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin makes discount codes.'; end if;
  if c is null or c !~ '^[A-Za-z0-9][A-Za-z0-9-]{2,31}$' then raise exception 'A code is 3 to 32 letters, numbers or dashes.'; end if;
  if (percent_off is null) = (amount_off_cents is null) then raise exception 'Choose a percent off or an amount off.'; end if;
  if percent_off is not null and percent_off not between 1 and 100 then raise exception 'Percent off is 1 to 100.'; end if;
  if amount_off_cents is not null and amount_off_cents not between 1 and 100000 then raise exception 'The amount off is $0.01 to $1,000.'; end if;
  if ends_at is not null and ends_at <= now() then raise exception 'Pick an end date in the future, or leave it empty.'; end if;
  if max_uses is not null and max_uses not between 1 and 100000 then raise exception 'A code can be used 1 to 100,000 times.'; end if;
  if cardinality(coalesce(space_ids, '{}')) > 10 then raise exception 'A code can add someone to up to 10 Spaces.'; end if;
  if nullif(btrim(stripe_promotion_code_id), '') is not null and btrim(stripe_promotion_code_id) !~ '^promo_[A-Za-z0-9]{6,100}$' then
    raise exception 'A Stripe promotion code ID starts with promo_.';
  end if;
  perform private.check_code_spaces(space_ids);
  if exists (select 1 from public.discount_codes x where lower(x.code::text) = lower(c)) then raise exception 'That code already exists.'; end if;
  insert into public.discount_codes (code, percent_off, amount_off_cents, ends_at, max_uses, space_ids, stripe_promotion_code_id, created_by)
    values (c, percent_off, amount_off_cents, ends_at, max_uses, (select coalesce(array_agg(distinct x), '{}') from unnest(coalesce(space_ids, '{}')) x),
      nullif(btrim(stripe_promotion_code_id), ''), auth.uid())
    returning * into result;
  perform private.write_audit('billing', 'Made discount code ' || result.code,
    coalesce(result.percent_off || '% off', '$' || to_char(result.amount_off_cents / 100.0, 'FM999990.00') || ' off')
    || coalesce('; ends ' || to_char(result.ends_at at time zone 'UTC', 'YYYY-MM-DD'), '') || coalesce('; up to ' || result.max_uses || ' uses', '')
    || case when cardinality(result.space_ids) > 0 then '; adds to ' || (select string_agg(s.name, ', ' order by s.name) from public.spaces s where s.id = any (result.space_ids)) else '' end || '.');
  return result;
end $$;

create function public.set_discount_code_active(code_id uuid, active boolean) returns public.discount_codes
language plpgsql security definer set search_path = '' as $$
declare result public.discount_codes;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin manages discount codes.'; end if;
  update public.discount_codes set active = set_discount_code_active.active where id = code_id returning * into result;
  if result.id is null then raise exception 'Code not found.'; end if;
  perform private.write_audit('billing', case when active then 'Turned on' else 'Turned off' end || ' discount code ' || result.code, result.use_count || ' used it.');
  return result;
end $$;

-- Ambassadors and referral links ---------------------------------------------------------------------------------------------------

create function public.set_ambassador(member uuid, on_program boolean, space uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; s public.spaces;
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin invites Ambassadors.'; end if;
  select * into p from public.profiles x where x.id = member;
  if p.id is null or p.deleted_at is not null then raise exception 'Member not found.'; end if;
  if p.is_ai then raise exception 'AI accounts can''t be Ambassadors.'; end if;
  if not on_program then
    delete from public.ambassadors a where a.profile_id = member;
    update public.referral_links set revoked_at = now() where owner_id = member and revoked_at is null
      and (select x.referral_links_for from public.billing_settings x) = 'ambassadors';
    perform private.write_audit('billing', 'Removed ' || p.display_name || ' from the Ambassador program');
    return jsonb_build_object('ambassador', false);
  end if;
  if space is not null then
    select * into s from public.spaces x where x.id = space;
    if s.id is null then raise exception 'Space not found.'; end if;
    if s.kind <> 'group' then raise exception 'An Ambassador hosts a group Space, never the Lounge or Indie Film Lab.'; end if;
    -- Host = that Space's moderator, and nothing more.
    insert into public.space_moderators (space_id, profile_id) values (s.id, member) on conflict do nothing;
    insert into public.space_members (space_id, profile_id) values (s.id, member) on conflict do nothing;
  end if;
  insert into public.ambassadors (profile_id, space_id, added_by) values (member, space, auth.uid())
    on conflict (profile_id) do update set space_id = coalesce(excluded.space_id, public.ambassadors.space_id);
  perform private.write_audit('billing', 'Made ' || p.display_name || ' an Ambassador', coalesce('Hosts ' || s.name || '.', null));
  return jsonb_build_object('ambassador', true, 'spaceId', coalesce(space, (select a.space_id from public.ambassadors a where a.profile_id = member)));
end $$;

create function private.may_have_referral_link(who uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = who and p.deleted_at is null and not p.is_ai)
    and ((select s.referral_links_for from public.billing_settings s) = 'everyone' or exists (select 1 from public.ambassadors a where a.profile_id = who))
$$;

-- Make (or replace) your referral link. The full code comes back only here.
create function public.create_referral_link() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); token text; result public.referral_links;
begin
  if me is null then raise exception 'Sign in to get a referral link.'; end if;
  if not private.may_have_referral_link(me) then raise exception 'Referral links are for Ambassadors right now.'; end if;
  update public.referral_links set revoked_at = now() where owner_id = me and revoked_at is null;
  token := translate(rtrim(encode(decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'), 'base64'), '='), '+/', '-_');
  insert into public.referral_links (owner_id, token_hash, token_hint) values (me, private.invite_hash(token), right(token, 4)) returning * into result;
  return jsonb_build_object('id', result.id, 'token', token, 'tokenHint', result.token_hint, 'createdAt', result.created_at, 'clicks', 0, 'signups', 0);
end $$;

create function public.my_referral_link() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when l.id is null then null else jsonb_build_object('id', l.id, 'tokenHint', l.token_hint, 'createdAt', l.created_at, 'clicks', l.clicks, 'signups', l.signups) end
  from (select 1) x left join public.referral_links l on l.owner_id = auth.uid() and l.revoked_at is null
$$;

create function public.revoke_referral_link() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  update public.referral_links set revoked_at = now() where owner_id = auth.uid() and revoked_at is null;
  if not found then raise exception 'You have no referral link to turn off.'; end if;
end $$;

-- Someone opened a referral link (signed in or not). Counts the click and names who shared it.
create function public.referral_click(token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.referral_links;
begin
  update public.referral_links set clicks = clicks + 1 where token_hash = private.invite_hash(token) and revoked_at is null returning * into l;
  if l.id is null then return jsonb_build_object('valid', false); end if;
  return jsonb_build_object('valid', true, 'referrer', private.display_name_of(l.owner_id));
end $$;

-- A new member says who referred them, within the window after joining. Grants nothing.
create function public.claim_referral(token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); l public.referral_links; p public.profiles; window_days int;
begin
  if me is null then raise exception 'Join the Collective first.'; end if;
  select * into p from public.profiles x where x.id = me;
  select * into l from public.referral_links x where x.token_hash = private.invite_hash(token) and x.revoked_at is null;
  if l.id is null then raise exception 'That referral link isn''t working any more.'; end if;
  if l.owner_id = me then raise exception 'You can''t refer yourself.'; end if;
  if p.is_ai then raise exception 'AI accounts can''t be referred.'; end if;
  if exists (select 1 from public.referrals r where r.referred_id = me) then raise exception 'You''ve already said who referred you.'; end if;
  select s.referral_window_days into window_days from public.billing_settings s;
  if p.created_at < now() - make_interval(days => window_days) then raise exception 'Referral links count for new members only.'; end if;
  insert into public.referrals (referred_id, referrer_id, link_id) values (me, l.owner_id, l.id);
  update public.referral_links set signups = signups + 1 where id = l.id;
  return jsonb_build_object('referrer', private.display_name_of(l.owner_id));
end $$;

-- An Ambassador's dashboard: who joined through them, who has gone quiet, and their rewards.
create function public.ambassador_dashboard(member uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare who uuid := coalesce(member, auth.uid()); a public.ambassadors;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if who <> auth.uid() and not private.is_super_admin() then raise exception 'Member not found.'; end if;
  select * into a from public.ambassadors x where x.profile_id = who;
  if a.profile_id is null and not private.may_have_referral_link(who) then raise exception 'This is for Ambassadors.'; end if;
  return jsonb_build_object(
    'ambassador', a.profile_id is not null,
    'spaceId', a.space_id,
    'link', (select jsonb_build_object('tokenHint', l.token_hint, 'clicks', l.clicks, 'signups', l.signups, 'createdAt', l.created_at)
             from public.referral_links l where l.owner_id = who and l.revoked_at is null),
    'referrals', coalesce((select jsonb_agg(jsonb_build_object('name', p.display_name, 'handle', p.handle, 'joinedAt', r.joined_at,
        'paid', r.first_paid_at is not null, 'lastPostAt', lp.at,
        'quiet', coalesce(lp.at, r.joined_at) < now() - interval '30 days') order by r.joined_at desc)
      from public.referrals r join public.profiles p on p.id = r.referred_id and p.deleted_at is null
      left join lateral (select max(x.created_at) at from public.posts x where x.author_id = r.referred_id) lp on true
      where r.referrer_id = who), '[]'::jsonb),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('kind', w.kind, 'amountCents', w.amount_cents, 'status', w.status, 'createdAt', w.created_at,
        'for', private.display_name_of(w.referral_id)) order by w.created_at desc)
      from public.referral_rewards w where w.referrer_id = who), '[]'::jsonb));
end $$;

-- Stripe events (service role only) ---------------------------------------------------------------------------------------------------

create function private.ts(epoch jsonb) returns timestamptz
language sql immutable set search_path = '' as $$
  select case when epoch is null or jsonb_typeof(epoch) <> 'number' then null else to_timestamp((epoch #>> '{}')::double precision) end
$$;

-- Adds a member to the code's Spaces once Stripe confirms the payment. Never the Lab (the Lab's guard refuses it too).
create function private.use_discount_code(code_id uuid, who uuid, session_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare c public.discount_codes; added uuid[] := '{}'; sid uuid;
begin
  select * into c from public.discount_codes x where x.id = code_id for update;
  if c.id is null then return 'code not found'; end if;
  if exists (select 1 from public.discount_code_uses u where u.code_id = c.id and u.profile_id = who) then return 'code already used by this member'; end if;
  foreach sid in array c.space_ids loop
    if private.space_kind_of(sid) = 'group' and not exists (select 1 from public.space_members m where m.space_id = sid and m.profile_id = who) then
      insert into public.space_members (space_id, profile_id) values (sid, who);
      added := added || sid;
    end if;
  end loop;
  insert into public.discount_code_uses (code_id, profile_id, stripe_session_id, spaces_added) values (c.id, who, session_id, added);
  update public.discount_codes set use_count = use_count + 1 where id = c.id;
  perform private.write_audit('billing', private.display_name_of(who) || ' used discount code ' || c.code,
    case when cardinality(added) > 0 then 'Added to ' || (select string_agg(s.name, ', ' order by s.name) from public.spaces s where s.id = any (added)) || '.' else 'No Spaces added.' end);
  return 'code used';
end $$;

create function public.apply_stripe_event(event jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  evt_id text := event->>'id';
  evt_type text := event->>'type';
  obj jsonb := event #> '{data,object}';
  bs public.billing_settings;
  who uuid; plan_tier public.tier_id; price text; outcome text := 'ignored'; new_status text; ends timestamptz;
  r public.referrals;
begin
  if evt_id is null or evt_id !~ '^evt_[A-Za-z0-9]{6,100}$' or evt_type is null or obj is null then raise exception 'Not a Stripe event.'; end if;
  if exists (select 1 from public.stripe_events e where e.id = evt_id) then return 'already applied'; end if;
  select * into bs from public.billing_settings x;
  if bs.stripe_mode is not null and coalesce((event->>'livemode')::boolean, false) <> (bs.stripe_mode = 'live') then
    outcome := 'ignored: ' || case when (event->>'livemode')::boolean then 'live' else 'test' end || ' event while connected in ' || bs.stripe_mode || ' mode';
    insert into public.stripe_events (id, type, livemode, outcome) values (evt_id, evt_type, coalesce((event->>'livemode')::boolean, false), outcome);
    return outcome;
  end if;

  -- Who it's about: our id in metadata or client_reference_id, else the Stripe customer we know.
  who := coalesce(
    private.try_uuid(obj #>> '{metadata,profile_id}'),
    private.try_uuid(obj->>'client_reference_id'),
    (select c.profile_id from public.billing_customers c where c.stripe_customer_id = obj->>'customer'),
    (select s.profile_id from public.subscriptions s where s.stripe_subscription_id = obj->>'subscription'));
  if who is not null and not exists (select 1 from public.profiles p where p.id = who and p.deleted_at is null) then who := null; end if;

  if who is null then
    outcome := 'ignored: no member for this event';
  elsif evt_type = 'checkout.session.completed' then
    if obj->>'customer' ~ '^cus_' then
      insert into public.billing_customers (profile_id, stripe_customer_id) values (who, obj->>'customer')
        on conflict (profile_id) do update set stripe_customer_id = excluded.stripe_customer_id;
    end if;
    outcome := 'checkout recorded';
    if private.try_uuid(obj #>> '{metadata,code_id}') is not null and obj->>'payment_status' in ('paid', 'no_payment_required') then
      outcome := outcome || '; ' || private.use_discount_code(private.try_uuid(obj #>> '{metadata,code_id}'), who, obj->>'id');
    end if;
  elsif evt_type in ('customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted') then
    price := coalesce(obj #>> '{items,data,0,price,id}', obj #>> '{plan,id}');
    select p.tier into plan_tier from public.tier_plans p where p.stripe_price_id = price;
    if plan_tier is null then
      outcome := 'ignored: price ' || coalesce(price, 'missing') || ' isn''t one of our plans';
    else
      new_status := case when evt_type = 'customer.subscription.deleted' then 'canceled' else obj->>'status' end;
      if obj->>'customer' ~ '^cus_' then
        insert into public.billing_customers (profile_id, stripe_customer_id) values (who, obj->>'customer')
          on conflict (profile_id) do update set stripe_customer_id = excluded.stripe_customer_id;
      end if;
      if new_status = 'trialing' then update public.billing_customers set trial_used_at = coalesce(trial_used_at, now()) where profile_id = who; end if;
      ends := coalesce(private.ts(obj->'current_period_end'), private.ts(obj #> '{items,data,0,current_period_end}'));
      -- Cancelled straight away (not at the period's end): access ends when Stripe ended it.
      if evt_type = 'customer.subscription.deleted' and private.ts(obj->'ended_at') is not null then ends := private.ts(obj->'ended_at'); end if;
      insert into public.subscriptions (profile_id, stripe_subscription_id, tier, status, trial_end, current_period_end, cancel_at_period_end, grace_until)
        values (who, obj->>'id', plan_tier, new_status, private.ts(obj->'trial_end'), ends, coalesce((obj->>'cancel_at_period_end')::boolean, false), null)
        on conflict (profile_id) do update set stripe_subscription_id = excluded.stripe_subscription_id, tier = excluded.tier, status = excluded.status,
          trial_end = excluded.trial_end, current_period_end = coalesce(excluded.current_period_end, public.subscriptions.current_period_end),
          cancel_at_period_end = excluded.cancel_at_period_end,
          grace_until = case when excluded.status = 'past_due' then public.subscriptions.grace_until else null end,
          updated_at = now();
      outcome := 'subscription ' || new_status || ' (' || plan_tier || ')';
    end if;
  elsif evt_type = 'customer.subscription.trial_will_end' then
    perform private.queue_email('trial_ending', who, null, jsonb_build_object('trialEnd', private.ts(obj->'trial_end'),
      'tier', (select s.tier from public.subscriptions s where s.profile_id = who)));
    outcome := 'trial reminder queued';
  elsif evt_type = 'invoice.payment_failed' then
    update public.subscriptions s set status = 'past_due', grace_until = coalesce(s.grace_until, now() + make_interval(days => bs.grace_days)), updated_at = now()
      where s.profile_id = who returning s.grace_until into ends;
    perform private.queue_email('payment_failed', who, null, jsonb_build_object('graceUntil', ends));
    outcome := 'payment failed; access kept until ' || coalesce(to_char(ends at time zone 'UTC', 'YYYY-MM-DD'), 'unknown');
  elsif evt_type = 'invoice.paid' then
    update public.subscriptions s set grace_until = null, status = case when s.status = 'past_due' then 'active' else s.status end, updated_at = now() where s.profile_id = who;
    outcome := 'invoice paid';
    -- The first real payment from someone referred earns the referrer a reward.
    if coalesce((obj->>'amount_paid')::int, 0) > 0 then
      update public.referrals set first_paid_at = now() where referred_id = who and first_paid_at is null returning * into r;
      if r.referred_id is not null and exists (select 1 from public.profiles p where p.id = r.referrer_id and p.deleted_at is null) then
        insert into public.referral_rewards (referral_id, referrer_id, kind, amount_cents) values (r.referred_id, r.referrer_id, bs.referral_reward_kind, bs.referral_reward_cents)
          on conflict (referral_id) do nothing;
        perform private.write_audit('billing', 'Referral reward for ' || private.display_name_of(r.referrer_id),
          private.display_name_of(who) || ' made a first payment. ' || bs.referral_reward_kind || ' of ' || bs.referral_reward_cents || ' cents, pending.');
        outcome := outcome || '; referral reward pending';
      end if;
    end if;
  else
    outcome := 'ignored: ' || evt_type;
  end if;

  if who is not null then perform private.sync_tier(who); end if;
  insert into public.stripe_events (id, type, livemode, outcome) values (evt_id, evt_type, coalesce((event->>'livemode')::boolean, false), left(outcome, 300));
  return outcome;
end $$;

-- Keeps profiles.tier in step once hand-set tiers end and paid periods or grace periods run out. Run on a
-- schedule (service role).
create function public.refresh_tiers() returns int
language plpgsql security definer set search_path = '' as $$
declare who uuid; n int := 0;
begin
  for who in
    select p.id from public.profiles p
    where p.deleted_at is null and (exists (select 1 from public.tier_grants g where g.profile_id = p.id) or exists (select 1 from public.subscriptions s where s.profile_id = p.id))
      and p.tier <> private.effective_tier(p.id)
  loop
    perform private.sync_tier(who);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Row-level security ---------------------------------------------------------------------------------------------------------------

alter table public.billing_settings enable row level security;
alter table public.tier_plans enable row level security;
alter table public.billing_customers enable row level security;
alter table public.subscriptions enable row level security;
alter table public.tier_grants enable row level security;
alter table public.stripe_events enable row level security;
alter table public.discount_codes enable row level security;
alter table public.discount_code_uses enable row level security;
alter table public.ambassadors enable row level security;
alter table public.referral_links enable row level security;
alter table public.referrals enable row level security;
alter table public.referral_rewards enable row level security;

create policy "the Super Admin sees billing settings" on public.billing_settings for select using (private.is_super_admin());
create policy "plans are public" on public.tier_plans for select using (true);
create policy "your own billing, or the Super Admin" on public.billing_customers for select using (profile_id = auth.uid() or private.is_super_admin());
create policy "your own subscription, or the Super Admin" on public.subscriptions for select using (profile_id = auth.uid() or private.is_super_admin());
create policy "your own hand-set tier, or the Super Admin" on public.tier_grants for select using (profile_id = auth.uid() or private.is_super_admin());
create policy "the Super Admin sees Stripe events" on public.stripe_events for select using (private.is_super_admin());
create policy "the Super Admin sees discount codes" on public.discount_codes for select using (private.is_super_admin());
create policy "the Super Admin sees code uses" on public.discount_code_uses for select using (private.is_super_admin());
create policy "Ambassadors are public" on public.ambassadors for select using (true);
create policy "your own referral links, or the Super Admin" on public.referral_links for select using (owner_id = auth.uid() or private.is_super_admin());
create policy "your referrals, or the Super Admin" on public.referrals for select using (referrer_id = auth.uid() or referred_id = auth.uid() or private.is_super_admin());
create policy "your rewards, or the Super Admin" on public.referral_rewards for select using (referrer_id = auth.uid() or private.is_super_admin());

-- Grants: read through the policies above; every write goes through the functions.
revoke all on public.billing_settings, public.tier_plans, public.billing_customers, public.subscriptions, public.tier_grants, public.stripe_events,
  public.discount_codes, public.discount_code_uses, public.ambassadors, public.referral_links, public.referrals, public.referral_rewards from anon, authenticated;
grant select on public.tier_plans, public.ambassadors to anon, authenticated;
grant select on public.billing_settings, public.billing_customers, public.subscriptions, public.tier_grants, public.stripe_events,
  public.discount_codes, public.discount_code_uses, public.referral_links, public.referrals, public.referral_rewards to authenticated;
grant all on public.billing_settings, public.tier_plans, public.billing_customers, public.subscriptions, public.tier_grants, public.stripe_events,
  public.discount_codes, public.discount_code_uses, public.ambassadors, public.referral_links, public.referrals, public.referral_rewards to service_role;

grant execute on function private.tier_rank(public.tier_id), private.subscription_gives_access(public.subscriptions), private.effective_tier(uuid),
  private.my_tier(), private.meets_tier(public.tier_id), private.module_access_for(uuid, text), private.code_problem(public.discount_codes),
  private.may_have_referral_link(uuid), private.ts(jsonb), private.try_uuid(text), private.space_min_tier(uuid) to anon, authenticated, service_role;
revoke execute on function private.sync_tier(uuid), private.record_hand_tier(uuid, public.tier_id), private.put_vault_secret(uuid, text, text),
  private.stripe_status_json(), private.check_code_spaces(uuid[]), private.use_discount_code(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.sync_tier(uuid), private.use_discount_code(uuid, uuid, text) to service_role;
-- The profile trigger and the Super Admin functions call record_hand_tier as the signed-in user.
grant execute on function private.record_hand_tier(uuid, public.tier_id) to authenticated;

revoke execute on function public.my_module_access(), public.set_member_tier(uuid, public.tier_id, timestamptz, text), public.clear_member_tier(uuid),
  public.billing_summary(uuid), public.save_tier_plan(public.tier_id, int, text), public.save_billing_settings(int, text, text, int, int),
  public.stripe_status(), public.save_stripe_keys(text, text, text), public.remove_stripe_keys(), public.stripe_server_config(),
  public.record_stripe_check(boolean, text), public.check_discount_code(text), public.checkout_plan(public.tier_id, text),
  public.create_discount_code(text, int, int, timestamptz, int, uuid[], text), public.set_discount_code_active(uuid, boolean),
  public.set_ambassador(uuid, boolean, uuid), public.create_referral_link(), public.my_referral_link(), public.revoke_referral_link(),
  public.referral_click(text), public.claim_referral(text), public.ambassador_dashboard(uuid), public.apply_stripe_event(jsonb), public.refresh_tiers()
  from public, anon, authenticated;
grant execute on function public.my_module_access(), public.referral_click(text) to anon, authenticated;
grant execute on function public.set_member_tier(uuid, public.tier_id, timestamptz, text), public.clear_member_tier(uuid), public.billing_summary(uuid),
  public.save_tier_plan(public.tier_id, int, text), public.save_billing_settings(int, text, text, int, int), public.stripe_status(),
  public.save_stripe_keys(text, text, text), public.remove_stripe_keys(), public.check_discount_code(text), public.checkout_plan(public.tier_id, text),
  public.create_discount_code(text, int, int, timestamptz, int, uuid[], text), public.set_discount_code_active(uuid, boolean),
  public.set_ambassador(uuid, boolean, uuid), public.create_referral_link(), public.my_referral_link(), public.revoke_referral_link(),
  public.claim_referral(text), public.ambassador_dashboard(uuid) to authenticated;
-- Server only: the keys, the check result, Stripe events and the scheduled tier refresh.
grant execute on function public.stripe_server_config(), public.record_stripe_check(boolean, text), public.apply_stripe_event(jsonb), public.refresh_tiers()
  to service_role;
