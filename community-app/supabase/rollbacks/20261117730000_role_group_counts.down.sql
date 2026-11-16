-- Undo 20261117730000_role_group_counts: the category panels show their parts without member counts.
drop function if exists public.role_group_counts(jsonb);
