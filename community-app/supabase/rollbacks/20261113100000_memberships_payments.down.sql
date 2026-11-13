-- Undo 20261113100000_memberships_payments.sql. Removes billing, trials, discount codes, referrals and Ambassadors,
-- the Stripe keys saved in Vault, and the tier rules on events, projects and Spaces. Profiles keep the tier they
-- have now. The 'billing' audit area stays (Postgres can't drop an enum value); old audit rows keep it.

do $$
begin
  begin
    delete from vault.secrets where name in ('ifc_stripe_secret_key', 'ifc_stripe_webhook_secret');
  exception when insufficient_privilege then
    perform vault.update_secret(v.id, '') from vault.secrets v where v.name in ('ifc_stripe_secret_key', 'ifc_stripe_webhook_secret');
  end;
end $$;

drop function if exists public.refresh_tiers();
drop function if exists public.apply_stripe_event(jsonb);
drop function if exists private.use_discount_code(uuid, uuid, text);
drop function if exists private.ts(jsonb);
drop function if exists public.ambassador_dashboard(uuid);
drop function if exists public.claim_referral(text);
drop function if exists public.referral_click(text);
drop function if exists public.revoke_referral_link();
drop function if exists public.my_referral_link();
drop function if exists public.create_referral_link();
drop function if exists private.may_have_referral_link(uuid);
drop function if exists public.set_ambassador(uuid, boolean, uuid);
drop function if exists public.set_discount_code_active(uuid, boolean);
drop function if exists public.create_discount_code(text, int, int, timestamptz, int, uuid[], text);
drop function if exists private.check_code_spaces(uuid[]);
drop function if exists public.checkout_plan(public.tier_id, text);
drop function if exists public.check_discount_code(text);
drop function if exists private.code_problem(public.discount_codes);
drop function if exists public.record_stripe_check(boolean, text);
drop function if exists public.stripe_server_config();
drop function if exists public.remove_stripe_keys();
drop function if exists public.save_stripe_keys(text, text, text);
drop function if exists private.put_vault_secret(uuid, text, text);
drop function if exists public.stripe_status();
drop function if exists private.stripe_status_json();
drop function if exists public.save_billing_settings(int, text, text, int, int);
drop function if exists public.save_tier_plan(public.tier_id, int, text);
drop function if exists public.billing_summary(uuid);
drop function if exists public.clear_member_tier(uuid);
drop function if exists public.set_member_tier(uuid, public.tier_id, timestamptz, text);

drop trigger if exists tier_change_is_hand_set on public.profiles;
drop function if exists private.tier_change_is_hand_set();
drop function if exists private.record_hand_tier(uuid, public.tier_id);
drop trigger if exists guard_space_tier on public.spaces;
drop function if exists private.guard_space_tier();

-- Back to the milestone 1 join rule and Space participation, and the milestone 3 event and project rules.
drop policy "join open Spaces, or add people to non-Lab Spaces you run" on public.space_members;
create policy "join open Spaces, or add people to non-Lab Spaces you run" on public.space_members for insert
  with check (
    (profile_id = auth.uid() and private.space_visibility_of(space_id) in ('public', 'members'))
    or ((private.is_super_admin() or private.is_space_moderator(space_id)) and private.space_kind_of(space_id) <> 'lab')
  );
create or replace function private.can_participate_in_space(space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case private.space_visibility_of(space)
    when 'public' then auth.uid() is not null
    when 'members' then auth.uid() is not null
    when 'private' then private.is_space_member(space)
    when 'application' then private.is_space_member(space)
    else false end
$$;
drop policy "see events you may know about" on public.events;
create policy "see events you may know about" on public.events for select
  using (space_id is null or (private.can_see_space(space_id)
    and (private.space_module_on(space_id, 'events') or private.can_moderate_space(space_id) or created_by = auth.uid())));
drop policy "see projects you may know about" on public.projects;
create policy "see projects you may know about" on public.projects for select using (space_id is null or private.can_see_space(space_id));

drop function if exists public.my_module_access();
drop function if exists private.module_access_for(uuid, text);
drop function if exists private.sync_tier(uuid);
drop function if exists private.meets_tier(public.tier_id);
drop function if exists private.my_tier();
drop function if exists private.effective_tier(uuid);
drop function if exists private.subscription_gives_access(public.subscriptions);

delete from public.email_outbox where template in ('trial_ending', 'payment_failed');
alter table public.email_outbox drop constraint email_outbox_template_check;
alter table public.email_outbox add constraint email_outbox_template_check
  check (template in ('lab_received', 'lab_approved', 'lab_declined', 'lab_info_requested'));

alter table public.spaces drop constraint if exists min_tier_only_on_groups;
alter table public.spaces drop column if exists min_tier;
drop function if exists private.space_min_tier(uuid);
drop function if exists private.try_uuid(text);

drop table if exists public.referral_rewards;
drop table if exists public.referrals;
drop table if exists public.referral_links;
drop table if exists public.ambassadors;
drop table if exists public.discount_code_uses;
drop table if exists public.discount_codes;
drop table if exists public.stripe_events;
drop table if exists public.tier_grants;
drop table if exists public.subscriptions;
drop table if exists public.billing_customers;
drop table if exists public.tier_plans;
drop table if exists public.billing_settings;
drop function if exists private.tier_rank(public.tier_id);
