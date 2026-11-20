-- Undo 20261120090000_legal_policies.sql. This removes the record of every policy acceptance, so only run it if you mean to.
drop function if exists public.record_policy_acceptance(text, text, timestamptz, text);
drop table if exists public.policy_acceptances;
delete from public.community_modules where id = 'legal_policies';
