-- Roles (Joey, 2026-11-14): "Cinematographer / DP" is now "Cinematographer", and DoP is its own role in Camera.
-- Members who already have the cinematographer role keep it under the new name (same id).
-- The starting list in 20261112100300_reference_data.sql stays as it was applied; this change updates it.
-- Undo: supabase/rollbacks/20261114110000_roles_cinematographer_dop.down.sql

update public.roles
set label = 'Cinematographer', aliases = array['cinematography']::text[]
where id = 'cinematographer';

insert into public.roles (id, label, category_id, department_id, aliases, display_labels, portfolio_sections, active)
values ('dop', 'DoP', 'filmmaker', 'camera', array['dp', 'director of photography']::text[], array[]::text[],
        array['demo-reel', 'production-credits', 'equipment']::text[], true)
on conflict (id) do update set label = excluded.label, category_id = excluded.category_id, department_id = excluded.department_id,
  aliases = excluded.aliases, portfolio_sections = excluded.portfolio_sections, active = true;
