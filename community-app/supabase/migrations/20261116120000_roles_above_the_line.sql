-- Roles (Joey's Discover mockup, 2026-11-16): Above-the-Line lists Creators (Showrunners) and Development, so both
-- become roles members can choose, in the Producing department. Discover and Members group roles into Actors,
-- Above-the-Line and Below-the-Line in the app; no other database change is needed for that.
-- Undo: supabase/rollbacks/20261116120000_roles_above_the_line.down.sql

insert into public.roles (id, label, category_id, department_id, aliases, display_labels, portfolio_sections, active) values
  ('showrunner', 'Creator / Showrunner', 'filmmaker', 'producing', array['creator', 'showrunner', 'series creator']::text[], array[]::text[],
   array['filmography', 'production-credits']::text[], true),
  ('development', 'Development', 'filmmaker', 'producing',
   array['development producer', 'development executive', 'script development', 'story development', 'packaging']::text[], array[]::text[],
   array['production-credits', 'writing-samples']::text[], true)
on conflict (id) do update set label = excluded.label, category_id = excluded.category_id, department_id = excluded.department_id,
  aliases = excluded.aliases, portfolio_sections = excluded.portfolio_sections, active = true;
