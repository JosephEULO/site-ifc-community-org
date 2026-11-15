-- Undoes 20261115150000_card_layouts.sql. Members' saved card orders are dropped; pages show the default order.
drop function if exists public.save_card_layout(text, jsonb);
drop function if exists private.card_layout_ok(text, jsonb);
alter table public.account_settings drop column if exists card_layouts;
