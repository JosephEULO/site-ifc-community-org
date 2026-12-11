-- Legal policies (Joey, 2026-11-20): the Terms of Service, Privacy Policy and Account Deactivation & Deletion pages, the
-- Terms box at sign-up and on the Indie Film Lab application, and a record of each acceptance.
--   * The module starts OFF: nothing is published and nobody is asked to accept anything until the Super Admin switches
--     it on in Admin, Modules.
--   * Each acceptance keeps which policy, which version (the "Version:" line of docs/legal/IFC_*.md), when, and where
--     (join by email, Google or Facebook, or the Lab application). New accounts also carry terms_version,
--     privacy_version and terms_accepted_at in their sign-up metadata.
--   * A member sees their own acceptances; the Super Admin sees everyone's. Nobody edits or deletes them (they are the
--     record of what was agreed); an account deletion leaves them, tied to the "Deleted member" profile.
-- Nothing here uses a paid service.
-- Rollback: supabase/rollbacks/20261120090000_legal_policies.down.sql

insert into public.community_modules (id, enabled) values ('legal_policies', false) on conflict (id) do nothing;

create table public.policy_acceptances (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id),
  policy text not null check (policy in ('terms', 'privacy', 'deletion')),
  policy_version text not null check (char_length(policy_version) between 1 and 40),
  accepted_at timestamptz not null default now(),
  source text not null check (source in ('join', 'join_google', 'join_facebook', 'lab_application')),
  recorded_at timestamptz not null default now()
);
create index policy_acceptances_by_member on public.policy_acceptances (profile_id, policy, accepted_at desc);
alter table public.policy_acceptances enable row level security;
create policy "members see their own acceptances; the Super Admin sees all" on public.policy_acceptances for select
  using (profile_id = auth.uid() or private.is_super_admin());
grant select on public.policy_acceptances to authenticated;
-- The server role may read and add acceptances but never change or remove one: the table is an append-only record.
grant select, insert on public.policy_acceptances to service_role;
grant usage on sequence public.policy_acceptances_id_seq to service_role;

-- Records one acceptance for the signed-in member. The time it was ticked (kept in the browser until the account
-- existed) is accepted only from the last 30 days and never from the future; anything else becomes now().
create function public.record_policy_acceptance(policy text, policy_version text, accepted_at timestamptz default null, source text default 'join')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  when_at timestamptz := case when accepted_at between now() - interval '30 days' and now() + interval '5 minutes' then least(accepted_at, now()) else now() end;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not coalesce((select m.enabled from public.community_modules m where m.id = 'legal_policies'), false) then
    raise exception 'The policies aren''t published yet.';
  end if;
  insert into public.policy_acceptances (profile_id, policy, policy_version, accepted_at, source)
    values (me, policy, btrim(policy_version), when_at, source);
end $$;
revoke all on function public.record_policy_acceptance(text, text, timestamptz, text) from public, anon;
grant execute on function public.record_policy_acceptance(text, text, timestamptz, text) to authenticated;
