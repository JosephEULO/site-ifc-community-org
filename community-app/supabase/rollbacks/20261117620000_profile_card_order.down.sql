-- Undo 20261117620000_profile_card_order: profiles go back to the usual card order on the Overview.
do $$
declare body text := pg_get_functiondef('public.profile_page(text)'::regprocedure);
begin
  if position(' ''card_order'', p.card_order,' in body) > 0 then execute replace(body, ' ''card_order'', p.card_order,', ''); end if;
end $$;
drop function if exists public.save_profile_card_order(uuid, jsonb);
alter table public.profiles drop constraint if exists profiles_card_order_valid;
alter table public.profiles drop column if exists card_order;
drop function if exists private.profile_card_order_ok(jsonb);
select private.grant_profile_columns();
