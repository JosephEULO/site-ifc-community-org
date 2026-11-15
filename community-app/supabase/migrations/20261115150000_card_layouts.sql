-- Card layouts (Joey, 2026-11-15: "I want the user to be able to drag and drop cards to where they want them, and the
-- site remembers that when they log in"). Each member's order of cards, per page, on their account, so it follows them
-- to any device. { "home": { "middle": ["featured-projects", ...], "right": [...] } }. Only the member reads or changes
-- their own (account_settings is private to its owner). The app fills in cards that aren't in a saved order.
-- Rollback: supabase/rollbacks/20261115150000_card_layouts.down.sql

alter table public.account_settings add column card_layouts jsonb not null default '{}'::jsonb
  constraint account_settings_card_layouts_shape check (jsonb_typeof(card_layouts) = 'object' and pg_column_size(card_layouts) <= 16000);

create function private.card_layout_ok(page text, layout jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select page in ('home') and jsonb_typeof(layout) = 'object'
    and not exists (select 1 from jsonb_object_keys(layout) k where k not in ('middle', 'right'))
    and not exists (
      select 1 from jsonb_each(layout) c
       where jsonb_typeof(c.value) <> 'array' or jsonb_array_length(c.value) > 30
          or exists (select 1 from jsonb_array_elements(c.value) e where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z0-9-]{1,40}$'))
$$;

-- Saves the caller's order for one page; null goes back to the page's default order.
create function public.save_card_layout(page text, layout jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Join the Collective to arrange your pages.'; end if;
  if layout is not null and jsonb_typeof(layout) <> 'null' and not private.card_layout_ok(page, layout) then raise exception 'That layout can''t be saved.'; end if;
  if page not in ('home') then raise exception 'That page can''t be arranged.'; end if;
  update public.account_settings
     set card_layouts = case when layout is null or jsonb_typeof(layout) = 'null' then card_layouts - page else card_layouts || jsonb_build_object(page, layout) end,
         updated_at = now()
   where profile_id = auth.uid();
end $$;
revoke execute on function public.save_card_layout(text, jsonb) from public, anon;
grant execute on function public.save_card_layout(text, jsonb) to authenticated;
