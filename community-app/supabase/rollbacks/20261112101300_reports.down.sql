-- Undo 20261112101300_reports.sql. Reports are removed; anything hidden after a report stays hidden
-- (a moderator can restore it), and the audit log keeps its rows.
drop function if exists public.moderation_queue();
drop function if exists public.resolve_report(uuid, text, text);
drop function if exists public.report_content(uuid, text, text, uuid);
drop function if exists private.reason_label(text);
drop table if exists public.reports;
