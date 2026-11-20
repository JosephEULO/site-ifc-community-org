-- Undo 20261120100000_policy_acceptances_keep_on_delete (file 74). The acceptance again blocks deleting a sign-in.
-- Records whose person was already deleted (empty profile_id) are kept, so profile_id is made required again only
-- when there are none. The privileges file 74 removed are given back.
alter table public.policy_acceptances drop constraint if exists policy_acceptances_profile_id_fkey;
alter table public.policy_acceptances add constraint policy_acceptances_profile_id_fkey
  foreign key (profile_id) references public.profiles (id);
do $$ begin
  if not exists (select 1 from public.policy_acceptances where profile_id is null) then
    alter table public.policy_acceptances alter column profile_id set not null;
  else
    raise notice 'Some acceptances belong to deleted accounts, so profile_id stays optional.';
  end if;
end $$;
grant all on public.policy_acceptances to anon;
grant insert, update, delete, truncate, references, trigger on public.policy_acceptances to authenticated;
grant update, delete, truncate, references, trigger on public.policy_acceptances to service_role;
