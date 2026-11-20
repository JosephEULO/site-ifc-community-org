-- Legal policies, follow-up to file 73 (Code check, Nov 20, Medium 2 and Low 1).
--   * An acceptance no longer blocks deleting the person's sign-in. Before, profile_id had no "on delete" rule, so once
--     someone accepted the Terms, deleting their sign-in (and with it their profile) failed. Now the record stays and
--     its profile_id becomes empty, which is what the Account Deactivation and Deletion policy promises.
--   * The record is append-only on the hosted projects too: Supabase's default grants gave every role every privilege
--     on new tables. Visitors get nothing; members keep read (row rules still show only their own); the server role
--     keeps read and add, never change or remove.
-- Nothing here uses a paid service.
-- Rollback: supabase/rollbacks/20261120100000_policy_acceptances_keep_on_delete.down.sql

alter table public.policy_acceptances alter column profile_id drop not null;
alter table public.policy_acceptances drop constraint policy_acceptances_profile_id_fkey;
alter table public.policy_acceptances add constraint policy_acceptances_profile_id_fkey
  foreign key (profile_id) references public.profiles (id) on delete set null;

revoke all on public.policy_acceptances from anon;
revoke insert, update, delete, truncate, references, trigger on public.policy_acceptances from authenticated;
revoke update, delete, truncate, references, trigger on public.policy_acceptances from service_role;
