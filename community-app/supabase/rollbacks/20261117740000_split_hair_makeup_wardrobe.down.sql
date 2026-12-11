-- Undo 20261117740000_split_hair_makeup_wardrobe: costume, wardrobe and makeup roles go back under one
-- "Art, costume and makeup" department. Members keep every role they hold.
update public.roles set department_id = 'art' where department_id in ('hair-makeup', 'wardrobe');
update public.departments set label = 'Art, costume and makeup' where id = 'art' and label = 'Art Department';
delete from public.departments where id in ('hair-makeup', 'wardrobe');
