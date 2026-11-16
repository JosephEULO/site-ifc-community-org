-- Undo 20261117010000_projects_directory. Projects stay (with their old free-text stage); stage keys, genres, formats,
-- places, need tags, Interested follows, saved projects and Featured picks go.
drop function public.project_directory();
drop function private.project_interest_count(uuid);
drop function public.save_featured_projects(uuid[]);
drop function public.toggle_project_bookmark(uuid);
drop function public.toggle_project_interest(uuid);
drop function public.save_project(uuid, jsonb);
drop function public.create_project(jsonb);
drop function public.can_i_create_projects();
drop function private.can_create_project();
drop function private.json_texts(jsonb);
drop function private.check_project_input(jsonb);
drop function private.clean_needs(text[]);
drop function private.stage_label(text);
drop table public.project_features;
drop table public.project_bookmarks;
drop table public.project_follows;
alter table public.projects drop column needs, drop column location, drop column format, drop column genre, drop column stage_key;
