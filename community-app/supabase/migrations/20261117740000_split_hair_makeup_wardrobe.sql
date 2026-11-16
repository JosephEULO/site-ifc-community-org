-- Departments (Joey, Nov 16): "Hair and Makeup Department and Wardrobe are seperate departments". The one
-- "Art, costume and makeup" department becomes three: Art Department, Hair & Makeup, and Wardrobe.
-- Members keep every role they hold (the role ids don't change); their Costume Designer, Wardrobe, Hair & Makeup and
-- SFX Makeup roles now sit under the new departments. A department or role a super admin already renamed or moved is
-- left as they set it. Safe to run more than once.
-- Undo: supabase/rollbacks/20261117740000_split_hair_makeup_wardrobe.down.sql

update public.departments set label = 'Art Department' where id = 'art' and label = 'Art, costume and makeup';

insert into public.departments (id, label, sort_order) values
  ('hair-makeup', 'Hair & Makeup', 9),
  ('wardrobe', 'Wardrobe', 10)
on conflict (id) do nothing;

update public.roles set department_id = 'wardrobe' where id in ('costume-designer', 'wardrobe') and department_id = 'art';
update public.roles set department_id = 'hair-makeup' where id in ('makeup-artist', 'sfx-makeup') and department_id = 'art';
