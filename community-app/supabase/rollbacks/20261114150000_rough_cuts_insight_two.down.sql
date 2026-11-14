-- Undo 20261114150000_rough_cuts_insight_two: forget who opened each version. Notes are untouched.
drop trigger if exists forget_insight_views on public.profiles;
drop function if exists private.forget_insight_views();
drop function if exists public.insight_view_counts(uuid);
drop function if exists public.mark_insight_viewed(uuid, uuid);
drop table if exists public.insight_views;
