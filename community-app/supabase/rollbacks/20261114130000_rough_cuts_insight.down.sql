-- Undo 20261114130000_rough_cuts_insight. Private notes, versions and question sets go; Insight films stay as ordinary
-- Rough Cuts (their public notes open again).
drop trigger if exists forget_insight_notes on public.profiles;
drop trigger if exists no_public_notes_on_insight on public.film_feedback;
drop function if exists private.forget_insight_notes();
drop function if exists public.hide_insight_note(uuid, boolean);
drop function if exists public.moderate_insight_notes(uuid);
drop function if exists public.delete_insight_note(uuid);
drop function if exists public.save_insight_note(uuid, jsonb);
drop function if exists public.add_film_version(uuid, text, text, int);
drop function if exists public.set_insight_config(uuid, jsonb, jsonb);
drop function if exists public.submit_insight_film(jsonb);
drop function if exists public.insight_film_open(uuid);
drop function if exists private.insight_open(uuid);
drop function if exists private.clean_insight_config(jsonb, jsonb);
drop function if exists private.insight_category_keys();
drop function if exists private.no_public_notes_on_insight();
drop table if exists public.insight_notes;
drop table if exists public.insight_configs;
drop table if exists public.film_versions;
drop function if exists private.owns_film(uuid);
alter table public.films
  drop constraint if exists insight_is_rough_cut,
  drop constraint if exists feedback_window,
  drop column if exists feedback_closes_at,
  drop column if exists feedback_opens_at,
  drop column if exists statement,
  drop column if exists director,
  drop column if exists stage,
  drop column if exists film_format,
  drop column if exists genre,
  drop column if exists insight;

-- Audit lines about films stay, without their film link.
update public.audit_log set target_kind = null, target_id = null where target_kind = 'film';
alter table public.audit_log drop constraint audit_log_target_kind_check;
alter table public.audit_log add constraint audit_log_target_kind_check
  check (target_kind in ('space', 'event', 'project', 'post', 'comment', 'member', 'support', 'bug_report'));
