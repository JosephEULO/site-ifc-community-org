-- Undo 20261112100700_hero_slider.sql. Audit rows written about slides are kept.
drop function if exists public.move_hero_slide(uuid, text);
drop table if exists public.hero_slides;
drop table if exists public.hero_sliders;
drop function if exists private.audit_hero_slide();
drop function if exists private.audit_hero_slider();
drop function if exists private.guard_hero_slide();
drop function if exists private.guard_hero_slider();
drop function if exists private.hero_area(uuid);
drop function if exists private.hero_label(uuid);
drop function if exists private.can_see_hero(uuid);
drop function if exists private.can_see_hero_owner(uuid, uuid);
drop function if exists private.can_edit_hero_owner(uuid, uuid, uuid, text);
drop function if exists private.can_edit_hero(uuid);
